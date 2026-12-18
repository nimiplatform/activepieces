import { describe, expect, it, vi } from 'vitest';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createInitialSeedFlows, createInitialSeedRuns } from '@/flow/templates';
import {
  ACTIVEPIECES_INTEGRATION_ID,
  ACTIVEPIECES_INTEGRATION_OPERATIONS,
  FLOWS_GET_RUNS_OP,
  FLOWS_LIST_OP,
  dispatchActivepiecesOperation,
  serveActivepiecesIntegrationScope,
} from './nimi-integrations';

describe('Activepieces cross-app integration provider', () => {
  const flows = createInitialSeedFlows();
  const runs = createInitialSeedRuns(flows);
  const reader = {
    readFlows: () => flows,
    readRuns: () => runs,
  };

  it('declares flows.list and flows.get_runs with strict read-only non-retrying contracts', () => {
    expect(ACTIVEPIECES_INTEGRATION_ID).toBe('io.github.nimiplatform.activepieces.flows.v1');
    expect(ACTIVEPIECES_INTEGRATION_OPERATIONS.map((o) => o.name)).toEqual([
      FLOWS_LIST_OP,
      FLOWS_GET_RUNS_OP,
    ]);
    for (const op of ACTIVEPIECES_INTEGRATION_OPERATIONS) {
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
      expect(op.effect).toBe('read');
    }
  });

  it('serves flows.list with enabled/search filtering and lastRunStatus', () => {
    const all = dispatchActivepiecesOperation(reader, FLOWS_LIST_OP, '{}') as {
      totalCount: number;
      flows: { id: string; enabled: boolean; lastRunStatus: string | null }[];
    };
    expect(all.totalCount).toBe(4);
    expect(all.flows[0].lastRunStatus).toBe('succeeded');

    const pausedOnly = dispatchActivepiecesOperation(
      reader,
      FLOWS_LIST_OP,
      JSON.stringify({ enabled: false }),
    ) as { totalCount: number; flows: { name: string }[] };
    expect(pausedOnly.totalCount).toBe(1);
    expect(pausedOnly.flows[0].name).toContain('Expense');
  });

  it('serves flows.get_runs with flowId and status filters', () => {
    const res = dispatchActivepiecesOperation(
      reader,
      FLOWS_GET_RUNS_OP,
      JSON.stringify({ flowId: flows[0].id, status: 'succeeded' }),
    ) as { totalCount: number; runs: { flowId: string; status: string }[] };

    expect(res.totalCount).toBe(1);
    expect(res.runs[0].flowId).toBe(flows[0].id);
    expect(res.runs[0].status).toBe('succeeded');
  });

  it('rejects invalid JSON and unsupported operations with coded errors', () => {
    expect(() => dispatchActivepiecesOperation(reader, FLOWS_LIST_OP, '{bad')).toThrow(
      'ACTIVEPIECES_INVALID_INPUT',
    );
    expect(() => dispatchActivepiecesOperation(reader, 'flows.delete', '{}')).toThrow(
      'ACTIVEPIECES_UNSUPPORTED_OPERATION',
    );
  });

  it('registers provider, dispatches polled calls, and unregisters on abort', async () => {
    const controller = new AbortController();
    const completed: { callId: string; resultJson: string; errorCode: string }[] = [];
    let pollCount = 0;

    const provider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn().mockResolvedValue({ targetRef: 'target_ap_1' }),
      unregisterProvider: vi.fn().mockResolvedValue(undefined),
      pollProvider: vi.fn().mockImplementation(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call_1',
                targetRef: 'target_ap_1',
                operation: FLOWS_LIST_OP,
                inputJson: '{"limit":2}',
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }),
      completeProvider: vi.fn().mockImplementation(async (payload) => {
        completed.push(payload);
      }),
    };

    await serveActivepiecesIntegrationScope(provider, reader, controller.signal);

    expect(provider.registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: ACTIVEPIECES_INTEGRATION_ID,
      }),
    );
    expect(completed).toHaveLength(1);
    expect(completed[0].errorCode).toBe('');
    const parsedResult = JSON.parse(completed[0].resultJson) as { returnedCount: number };
    expect(parsedResult.returnedCount).toBe(2);
    expect(provider.unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'target_ap_1',
    });
  });
});
