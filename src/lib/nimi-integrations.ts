import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { countFlowSteps } from '@/flow/engine';
import { loadStoredFlows, loadStoredRuns } from '@/flow/storage';
import type { AutomationFlow, FlowRunRecord, FlowRunStatus } from '@/flow/types';

export const ACTIVEPIECES_INTEGRATION_ID = 'io.github.nimiplatform.activepieces.flows.v1';
export const ACTIVEPIECES_INTEGRATION_DISPLAY_NAME = 'Activepieces · Local Flows & Runs';
export const FLOWS_LIST_OP = 'flows.list';
export const FLOWS_GET_RUNS_OP = 'flows.get_runs';

export interface FlowsListInput {
  readonly enabled?: boolean;
  readonly search?: string;
  readonly limit?: number;
}

export interface FlowsListOutput {
  readonly totalCount: number;
  readonly returnedCount: number;
  readonly flows: readonly {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly category: string;
    readonly enabled: boolean;
    readonly triggerKind: string;
    readonly stepCount: number;
    readonly updatedAt: string;
    readonly lastRunStatus: FlowRunStatus | null;
    readonly lastRunAt: string | null;
  }[];
}

export interface FlowsGetRunsInput {
  readonly flowId?: string;
  readonly status?: FlowRunStatus;
  readonly limit?: number;
}

export interface FlowsGetRunsOutput {
  readonly totalCount: number;
  readonly returnedCount: number;
  readonly runs: readonly {
    readonly id: string;
    readonly flowId: string;
    readonly flowName: string;
    readonly status: FlowRunStatus;
    readonly startedAt: string;
    readonly finishedAt: string;
    readonly durationMs: number;
    readonly stepsExecuted: number;
    readonly stepsPassed: number;
    readonly stepsFailed: number;
    readonly stepsSkipped: number;
    readonly errorSummary: string | null;
  }[];
}

const FLOWS_LIST_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    enabled: { type: 'boolean' },
    search: { type: 'string', maxLength: 128 },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
});

const FLOWS_LIST_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalCount: { type: 'integer' },
    returnedCount: { type: 'integer' },
    flows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          category: { type: 'string' },
          enabled: { type: 'boolean' },
          triggerKind: { type: 'string' },
          stepCount: { type: 'integer' },
          updatedAt: { type: 'string' },
          lastRunStatus: { type: ['string', 'null'] },
          lastRunAt: { type: ['string', 'null'] },
        },
        required: [
          'id',
          'name',
          'description',
          'category',
          'enabled',
          'triggerKind',
          'stepCount',
          'updatedAt',
          'lastRunStatus',
          'lastRunAt',
        ],
      },
    },
  },
  required: ['totalCount', 'returnedCount', 'flows'],
});

const FLOWS_GET_RUNS_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    flowId: { type: 'string', maxLength: 128 },
    status: { type: 'string', enum: ['succeeded', 'failed', 'filtered'] },
    limit: { type: 'integer', minimum: 1, maximum: 200 },
  },
});

const FLOWS_GET_RUNS_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalCount: { type: 'integer' },
    returnedCount: { type: 'integer' },
    runs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          flowId: { type: 'string' },
          flowName: { type: 'string' },
          status: { type: 'string' },
          startedAt: { type: 'string' },
          finishedAt: { type: 'string' },
          durationMs: { type: 'number' },
          stepsExecuted: { type: 'integer' },
          stepsPassed: { type: 'integer' },
          stepsFailed: { type: 'integer' },
          stepsSkipped: { type: 'integer' },
          errorSummary: { type: ['string', 'null'] },
        },
        required: [
          'id',
          'flowId',
          'flowName',
          'status',
          'startedAt',
          'finishedAt',
          'durationMs',
          'stepsExecuted',
          'stepsPassed',
          'stepsFailed',
          'stepsSkipped',
          'errorSummary',
        ],
      },
    },
  },
  required: ['totalCount', 'returnedCount', 'runs'],
});

export const ACTIVEPIECES_INTEGRATION_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: FLOWS_LIST_OP,
      displayName: 'List local Activepieces automation flows',
      description:
        'Return local automation flows with active/paused state, trigger kind, step count, and latest simulation run status.',
      inputSchemaJson: FLOWS_LIST_INPUT_SCHEMA,
      outputSchemaJson: FLOWS_LIST_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: FLOWS_GET_RUNS_OP,
      displayName: 'Get local Activepieces flow simulation runs',
      description:
        'Return recorded local simulation runs with pass/fail/filtered status, duration ms, step execution counts, and optional flowId/status filtering.',
      inputSchemaJson: FLOWS_GET_RUNS_INPUT_SCHEMA,
      outputSchemaJson: FLOWS_GET_RUNS_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

export interface ActivepiecesWorkspaceReader {
  readonly readFlows: () => readonly AutomationFlow[];
  readonly readRuns: () => readonly FlowRunRecord[];
}

export function selectFlowsListSnapshot(
  flows: readonly AutomationFlow[],
  runs: readonly FlowRunRecord[],
  filter: FlowsListInput = {},
): FlowsListOutput {
  const searchNeedle = filter.search?.trim().toLowerCase() ?? '';
  const limit =
    typeof filter.limit === 'number' && Number.isFinite(filter.limit) && filter.limit > 0
      ? Math.min(200, Math.floor(filter.limit))
      : 100;

  const latestByFlow = new Map<string, FlowRunRecord>();
  for (const run of runs) {
    const existing = latestByFlow.get(run.flowId);
    if (!existing || run.startedAt.localeCompare(existing.startedAt) > 0) {
      latestByFlow.set(run.flowId, run);
    }
  }

  const matched = flows.filter((flow) => {
    if (typeof filter.enabled === 'boolean' && flow.enabled !== filter.enabled) {
      return false;
    }
    if (searchNeedle) {
      const hay = `${flow.name} ${flow.description} ${flow.category} ${flow.trigger.kind}`.toLowerCase();
      if (!hay.includes(searchNeedle)) return false;
    }
    return true;
  });

  const sliced = matched.slice(0, limit);

  return {
    totalCount: matched.length,
    returnedCount: sliced.length,
    flows: sliced.map((flow) => {
      const latest = latestByFlow.get(flow.id);
      return {
        id: flow.id,
        name: flow.name,
        description: flow.description,
        category: flow.category,
        enabled: flow.enabled,
        triggerKind: flow.trigger.kind,
        stepCount: countFlowSteps(flow.steps),
        updatedAt: flow.updatedAt,
        lastRunStatus: latest?.status ?? null,
        lastRunAt: latest?.startedAt ?? null,
      };
    }),
  };
}

export function selectFlowsRunsSnapshot(
  runs: readonly FlowRunRecord[],
  filter: FlowsGetRunsInput = {},
): FlowsGetRunsOutput {
  const flowIdNeedle = filter.flowId?.trim() ?? '';
  const limit =
    typeof filter.limit === 'number' && Number.isFinite(filter.limit) && filter.limit > 0
      ? Math.min(200, Math.floor(filter.limit))
      : 100;

  const sorted = [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const matched = sorted.filter((run) => {
    if (flowIdNeedle && run.flowId !== flowIdNeedle) return false;
    if (filter.status && run.status !== filter.status) return false;
    return true;
  });

  const sliced = matched.slice(0, limit);

  return {
    totalCount: matched.length,
    returnedCount: sliced.length,
    runs: sliced.map((run) => ({
      id: run.id,
      flowId: run.flowId,
      flowName: run.flowName,
      status: run.status,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
      durationMs: run.durationMs,
      stepsExecuted: run.stepsExecuted,
      stepsPassed: run.stepsPassed,
      stepsFailed: run.stepsFailed,
      stepsSkipped: run.stepsSkipped,
      errorSummary: run.errorSummary,
    })),
  };
}

export function dispatchActivepiecesOperation(
  reader: ActivepiecesWorkspaceReader,
  operation: string,
  inputJson: string,
): unknown {
  let parsed: unknown = {};
  if (inputJson && inputJson.trim()) {
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('ACTIVEPIECES_INVALID_INPUT');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('ACTIVEPIECES_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === FLOWS_LIST_OP) {
    return selectFlowsListSnapshot(reader.readFlows(), reader.readRuns(), {
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : undefined,
      search: typeof obj.search === 'string' ? obj.search : undefined,
      limit: typeof obj.limit === 'number' ? obj.limit : undefined,
    });
  }

  if (operation === FLOWS_GET_RUNS_OP) {
    const validStatuses = new Set(['succeeded', 'failed', 'filtered']);
    const status =
      typeof obj.status === 'string' && validStatuses.has(obj.status)
        ? (obj.status as FlowRunStatus)
        : undefined;
    return selectFlowsRunsSnapshot(reader.readRuns(), {
      flowId: typeof obj.flowId === 'string' ? obj.flowId : undefined,
      status,
      limit: typeof obj.limit === 'number' ? obj.limit : undefined,
    });
  }

  throw new Error('ACTIVEPIECES_UNSUPPORTED_OPERATION');
}

export async function serveActivepiecesIntegrationScope(
  provider: NimiAppIntegrationProvider,
  reader: ActivepiecesWorkspaceReader,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: ACTIVEPIECES_INTEGRATION_ID,
    displayName: ACTIVEPIECES_INTEGRATION_DISPLAY_NAME,
    skill:
      'List local Activepieces visual automation flows and retrieve deterministic step-by-step flow simulation run history.',
    operations: [...ACTIVEPIECES_INTEGRATION_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('ACTIVEPIECES_TARGET_MISMATCH');
          }
          const payload = dispatchActivepiecesOperation(
            reader,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^ACTIVEPIECES_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'ACTIVEPIECES_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk`.
 */
export function resolveIntegrationProviderFromScope(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * Passively attaches to `<nimi-shell>` and serves `io.github.nimiplatform.activepieces.flows.v1`
 * whenever a connected Runtime scope provides `scope.client.integration`.
 */
export function attachActivepiecesIntegrationProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly reader?: ActivepiecesWorkspaceReader;
  } = {},
): () => void {
  const reader: ActivepiecesWorkspaceReader = options.reader ?? {
    readFlows: () => loadStoredFlows(),
    readRuns: () => loadStoredRuns(),
  };

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveIntegrationProviderFromScope(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveActivepiecesIntegrationScope(provider, reader, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not active on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
