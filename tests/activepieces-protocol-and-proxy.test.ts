import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ActivepiecesConnectionStore,
  ActivepiecesOriginAllowlist,
  encodeActivepiecesProxyBaseUrl,
  handleActivepiecesProxyRequest,
  testActivepiecesConnection,
  type ActivepiecesSecretCipher,
} from '../src-electron/activepieces-proxy';
import { createActivepiecesSessionLifecycleHandlers } from '../src-electron/activepieces-session-lifecycle';
import {
  deleteFlow,
  fetchActivepiecesSnapshot,
  retryFlowRun,
  setFlowStatus,
  triggerFlowWebhook,
} from '../src/activepieces/api';
import {
  startActivepiecesTestServer,
  type ActivepiecesTestServerHandle,
} from './activepieces-test-server';

const fakeCipher: ActivepiecesSecretCipher = {
  isAvailable: () => true,
  encrypt: (plain) => Buffer.from(`enc:${plain}`, 'utf8').toString('base64'),
  decrypt: (cipher) => {
    const raw = Buffer.from(cipher, 'base64').toString('utf8');
    if (!raw.startsWith('enc:')) throw new Error('Bad ciphertext');
    return raw.slice(4);
  },
};

describe('Activepieces Native Proxy, safeStorage & Fail-Closed Safety Guard', () => {
  let srv: ActivepiecesTestServerHandle;
  let tmpDir: string;

  beforeAll(async () => {
    srv = await startActivepiecesTestServer();
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'ap-companion-test-'));
  });

  afterAll(async () => {
    await srv.close();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it('encrypts Bearer API key via safeStorage, never writes plaintext, and purges legacy plaintext', async () => {
    const connFile = path.join(tmpDir, 'connection.json');
    const allowFile = path.join(tmpDir, 'allowlist.json');
    const allowlist = new ActivepiecesOriginAllowlist(allowFile);
    const store = new ActivepiecesConnectionStore(connFile, allowlist, fakeCipher);

    const saved = await store.save({
      serverUrl: srv.baseUrl,
      apiKey: srv.apiKey,
      projectId: 'proj_main',
      label: 'Test AP',
    });
    expect(saved.sessionOnly).toBe(false);

    const rawDisk = await readFile(connFile, 'utf8');
    expect(rawDisk).not.toContain(srv.apiKey);
    expect(rawDisk).toContain('apiKeyEncrypted');

    const reloaded = new ActivepiecesConnectionStore(connFile, allowlist, fakeCipher);
    const loaded = await reloaded.load();
    expect(loaded?.apiKey).toBe(srv.apiKey);

    // Legacy plaintext purge check
    await writeFile(
      connFile,
      JSON.stringify({ serverUrl: srv.baseUrl, apiKey: srv.apiKey, label: 'Legacy' }),
      'utf8',
    );
    const purged = new ActivepiecesConnectionStore(connFile, allowlist, fakeCipher);
    expect(await purged.load()).toBeNull();
    expect(purged.getReconnectHint()?.reason).toBe('legacy-plaintext-purged');
    expect(await readFile(connFile, 'utf8')).not.toContain(srv.apiKey);
  });

  it('blocks SSRF metadata hosts and tests real Activepieces Bearer auth', async () => {
    const blocked = await testActivepiecesConnection({
      serverUrl: 'http://169.254.169.254',
      apiKey: srv.apiKey,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.statusCode).toBe(403);

    const badKey = await testActivepiecesConnection({
      serverUrl: srv.baseUrl,
      apiKey: 'wrong-key',
    });
    expect(badKey.ok).toBe(false);
    expect(badKey.statusCode).toBe(401);

    const good = await testActivepiecesConnection({
      serverUrl: srv.baseUrl,
      apiKey: srv.apiKey,
    });
    expect(good.ok).toBe(true);
    expect(good.projectCount).toBe(1);
    expect(good.detectedProjectId).toBe('proj_main');
  });

  it('reads live projects/flows/runs/connections and blocks flow toggle/delete/webhook/retry fail-closed when locked', async () => {
    const allowlist = new ActivepiecesOriginAllowlist(null);
    const store = new ActivepiecesConnectionStore(null, allowlist, fakeCipher);
    await store.save({ serverUrl: srv.baseUrl, apiKey: srv.apiKey, projectId: 'proj_main' });

    const rendererOrigin = 'https://activepieces.invalid';
    const proxyBaseUrl = encodeActivepiecesProxyBaseUrl(srv.baseUrl, rendererOrigin);
    let mutationsUnlocked = false;

    const proxyFetch: typeof fetch = async (input, init) => {
      const req = new Request(String(input), init);
      return handleActivepiecesProxyRequest(req, {
        allowlist,
        activeServerUrl: store.get()?.serverUrl ?? null,
        getActiveAuthHeaders: (origin) => store.getAuthHeadersForOrigin(origin),
        getActiveServerBasePath: (origin) => store.getBasePathnameForOrigin(origin),
        isMutationsUnlocked: () => mutationsUnlocked,
        rendererOrigin,
      });
    };

    const snapshot = await fetchActivepiecesSnapshot(proxyBaseUrl, 'proj_main', proxyFetch);
    expect(snapshot.projects).toHaveLength(1);
    expect(snapshot.flows).toHaveLength(2);
    expect(snapshot.flowRuns).toHaveLength(1);
    expect(snapshot.appConnections).toHaveLength(1);

    // Fail-closed blocks when locked
    await expect(setFlowStatus(proxyBaseUrl, 'flow_invoice_sync', 'ENABLED', proxyFetch)).rejects.toThrow(
      /fail-closed/i,
    );
    await expect(
      triggerFlowWebhook(proxyBaseUrl, 'flow_invoice_sync', { ping: 1 }, false, proxyFetch),
    ).rejects.toThrow(/fail-closed/i);
    await expect(
      retryFlowRun(proxyBaseUrl, 'run_fail_01', 'proj_main', 'FROM_FAILED_STEP', proxyFetch),
    ).rejects.toThrow(/fail-closed/i);
    await expect(deleteFlow(proxyBaseUrl, 'flow_invoice_sync', proxyFetch)).rejects.toThrow(
      /fail-closed/i,
    );

    // Unlocking without confirmation headers STILL blocks
    mutationsUnlocked = true;
    const rawUnconfirmed = await proxyFetch(`${proxyBaseUrl}/api/v1/webhooks/flow_invoice_sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ping: 1 }),
    });
    expect(rawUnconfirmed.status).toBe(403);

    // Activepieces domain error envelope { code, params: { message } } surfaces exact upstream reason
    await expect(
      setFlowStatus(proxyBaseUrl, 'flow_draft_unpublished', 'ENABLED', proxyFetch),
    ).rejects.toThrow('Publish the flow before turning it on');

    // Unlocked + explicit confirmation succeeds
    const toggled = await setFlowStatus(proxyBaseUrl, 'flow_invoice_sync', 'ENABLED', proxyFetch);
    expect(toggled.status).toBe('ENABLED');

    await triggerFlowWebhook(proxyBaseUrl, 'flow_invoice_sync', { hello: 'world' }, false, proxyFetch);
    expect(srv.state.webhookTriggers).toHaveLength(1);

    await retryFlowRun(proxyBaseUrl, 'run_fail_01', 'proj_main', 'FROM_FAILED_STEP', proxyFetch);
    expect(srv.state.retriedRuns).toContain('run_fail_01');

    await deleteFlow(proxyBaseUrl, 'flow_invoice_sync', proxyFetch);
    expect(srv.state.flows.some((f) => f.id === 'flow_invoice_sync')).toBe(false);
  });

  it('relocks safety, clears credentials, and resets renderer on session invalidation', async () => {
    let unlocked = true;
    const onClearCredentials = vi.fn();
    const resetRenderer = vi.fn();
    const handlers = createActivepiecesSessionLifecycleHandlers({
      onRelockSafety: () => {
        unlocked = false;
      },
      onClearCredentials,
      resetRenderer,
    });
    handlers.onSessionInvalidated();
    await Promise.resolve();
    expect(unlocked).toBe(false);
    expect(onClearCredentials).toHaveBeenCalledTimes(1);
    expect(resetRenderer).toHaveBeenCalledTimes(1);
  });
});
