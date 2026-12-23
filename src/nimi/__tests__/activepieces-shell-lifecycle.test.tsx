import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NimiAppSessionSnapshot, NimiShellElement } from '@nimiplatform/app-shell';
import { App } from '../../App';
import {
  advanceAccountEpoch,
  createPassiveNimiLifecycleController,
  getAccountEpoch,
} from '../runtime';
import { streamWorkflowDebug } from '../workflow-debugger';

function createFakeShell(initial: NimiAppSessionSnapshot): {
  shell: NimiShellElement;
  emit: (next: NimiAppSessionSnapshot) => void;
} {
  const target = new EventTarget();
  let current = initial;
  const shell = {
    get snapshot() {
      return current;
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  } as unknown as NimiShellElement;
  return {
    shell,
    emit: (next) => {
      current = next;
      target.dispatchEvent(new Event('nimi:state-change'));
    },
  };
}

function makeSnapshot(overrides: Partial<NimiAppSessionSnapshot> = {}): NimiAppSessionSnapshot {
  return {
    identity: { status: 'signed-in', viewKey: 'view-ap-a' },
    revoked: false,
    view: { viewKey: 'view-ap-a', scope: { signal: new AbortController().signal } as never },
    ...overrides,
  } as unknown as NimiAppSessionSnapshot;
}

describe('Activepieces App Shell 0.28.0 lifecycle & honest disconnected startup', () => {
  it('preserves state on transient disconnect (view === null) and clears + advances epoch on revocation/account switch', () => {
    const { shell, emit } = createFakeShell(makeSnapshot());
    const onTransientDisconnect = vi.fn();
    const onAccountSessionCleared = vi.fn();
    const before = getAccountEpoch();

    const ctrl = createPassiveNimiLifecycleController({
      shell,
      onTransientDisconnect,
      onAccountSessionCleared,
    });

    emit(makeSnapshot({ view: null, revoked: false }));
    expect(onTransientDisconnect).toHaveBeenCalledTimes(1);
    expect(onAccountSessionCleared).not.toHaveBeenCalled();
    expect(getAccountEpoch()).toBe(before);

    emit(
      makeSnapshot({
        identity: { status: 'signed-in', viewKey: 'view-ap-b' } as never,
        view: { viewKey: 'view-ap-b', scope: { signal: new AbortController().signal } as never },
      }),
    );
    expect(onAccountSessionCleared).toHaveBeenCalledWith('account-switch');
    expect(getAccountEpoch()).toBe(before + 1);

    emit(makeSnapshot({ revoked: true, view: null }));
    expect(onAccountSessionCleared).toHaveBeenCalledWith('revoked');
    expect(ctrl.isRevocationLatched()).toBe(true);
    expect(getAccountEpoch()).toBe(before + 2);
    ctrl.dispose();
  });

  it('guards AI Workflow Debugger async write-backs with monotonic accountEpoch', async () => {
    const res = await streamWorkflowDebug({
      prompt: 'Diagnose failed run',
      snapshot: null,
      requireRuntimeFn: async () => {
        advanceAccountEpoch();
        return {
          ok: true,
          scope: {
            signal: new AbortController().signal,
            client: { ai: { text: { streamTurn: vi.fn() } } },
          },
        } as never;
      },
    });
    expect(res.status).toBe('canceled');
  });

  it('boots into an honest disconnected state with ZERO simulated flows or fake HTTP runs', async () => {
    window.activepiecesNimiHost = {
      getConnection: vi.fn().mockResolvedValue(null),
      getReconnectHint: vi.fn().mockResolvedValue(null),
      getSafetyState: vi.fn().mockResolvedValue({ mutationsUnlocked: false }),
      setMutationsUnlocked: vi.fn(),
      testConnection: vi.fn(),
      saveConnection: vi.fn(),
      disconnect: vi.fn(),
    };
    render(<App />);
    expect(await screen.findByText(/Connect Activepieces Server/i)).toBeInTheDocument();
    expect(screen.queryByText(/simulated/i)).not.toBeInTheDocument();
  });
});
