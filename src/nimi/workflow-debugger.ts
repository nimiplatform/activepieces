import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
  NimiLocalAppTextTurnInput,
} from '@nimiplatform/sdk/app';
import { flattenFlowSteps } from '../activepieces/api';
import type {
  ActivepiecesFlow,
  ActivepiecesFlowRun,
  ActivepiecesLiveSnapshot,
} from '../activepieces/types';
import {
  ACTIVEPIECES_AI_MAX_TOKENS,
  getAccountEpoch,
  getRequireRuntimeFn,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  SLOT_FLOW_ARCHITECT,
  type RequireRuntimeFn,
} from './runtime';

export const WORKFLOW_DEBUGGER_SAFETY_NOTICE =
  'Advisory only — AI Workflow Debugger analyzes live Activepieces flows and run logs without enabling, disabling, deleting, or triggering any workflow.';

export const DEBUGGER_QUICK_PROMPTS = [
  {
    id: 'diagnose-failure',
    label: 'Diagnose failed run',
    prompt:
      'Analyze the selected failed flow run, identify the root cause at the failing step, and recommend exact input validation or retry fixes.',
  },
  {
    id: 'audit-flow',
    label: 'Audit flow resilience',
    prompt:
      'Audit the selected Activepieces flow step chain for missing error branches, rate-limit hazards, and credential hygiene.',
  },
  {
    id: 'workspace-triage',
    label: 'Triage workspace runs',
    prompt:
      'Summarize recent Activepieces flow runs, highlight failing flows or stale app connections, and prioritize remediation.',
  },
] as const;

export type DebuggerStreamResult =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'canceled'; readonly text: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'failed'; readonly message: string; readonly text: string };

export interface StreamWorkflowDebugOptions {
  readonly prompt: string;
  readonly snapshot: ActivepiecesLiveSnapshot | null;
  readonly selectedFlow?: ActivepiecesFlow | null;
  readonly selectedRun?: ActivepiecesFlowRun | null;
  readonly serverOrigin?: string | null;
  readonly signal?: AbortSignal;
  readonly onDelta?: (chunk: string, fullText: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export function buildWorkflowDebugMessages(
  options: Pick<
    StreamWorkflowDebugOptions,
    'prompt' | 'snapshot' | 'selectedFlow' | 'selectedRun' | 'serverOrigin'
  >,
): readonly NimiLocalAppTextMessage[] {
  const context = {
    connected: Boolean(options.snapshot),
    serverOrigin: options.serverOrigin ?? null,
    selectedFlow: options.selectedFlow
      ? {
          id: options.selectedFlow.id,
          displayName: options.selectedFlow.version.displayName,
          status: options.selectedFlow.status,
          valid: options.selectedFlow.version.valid ?? null,
          steps: flattenFlowSteps(options.selectedFlow.version.trigger).map((s) => ({
            name: s.name,
            displayName: s.displayName,
            type: s.type,
            valid: s.valid ?? null,
          })),
        }
      : null,
    selectedRun: options.selectedRun
      ? {
          id: options.selectedRun.id,
          flowId: options.selectedRun.flowId,
          flowDisplayName: options.selectedRun.flowDisplayName ?? null,
          status: options.selectedRun.status,
          failedStepName: options.selectedRun.failedStepName ?? null,
          duration: options.selectedRun.duration ?? null,
          startTime: options.selectedRun.startTime ?? null,
          finishTime: options.selectedRun.finishTime ?? null,
          error: options.selectedRun.error ?? null,
          stepKeys: options.selectedRun.steps ? Object.keys(options.selectedRun.steps) : [],
        }
      : null,
    workspaceOverview: options.snapshot
      ? {
          flowCount: options.snapshot.flows.length,
          enabledFlows: options.snapshot.flows.filter((f) => f.status === 'ENABLED').length,
          recentRuns: options.snapshot.flowRuns.slice(0, 15).map((r) => ({
            id: r.id,
            flowDisplayName: r.flowDisplayName ?? r.flowId,
            status: r.status,
            failedStepName: r.failedStepName ?? null,
          })),
          connectionCount: options.snapshot.appConnections.length,
        }
      : null,
  };

  return [
    {
      role: 'system',
      text: [
        'You are the Activepieces AI Workflow Debugger & Failure Analyst.',
        'STRICT BOUNDARY: Analyze flow step graphs and real flow-run diagnostics ONLY.',
        'NEVER claim to have triggered a webhook, retried a run, or modified an Activepieces flow.',
      ].join('\n'),
    },
    {
      role: 'user',
      text: [
        `Request: ${options.prompt.trim() || 'Diagnose the selected Activepieces flow and run log.'}`,
        '',
        'Live Activepieces Context (API keys & connection secrets redacted):',
        JSON.stringify(context, null, 2),
      ].join('\n'),
    },
  ];
}

export async function streamWorkflowDebug(
  options: StreamWorkflowDebugOptions,
): Promise<DebuggerStreamResult> {
  const startEpoch = getAccountEpoch();
  const requireFn = getRequireRuntimeFn(options.requireRuntimeFn);
  const runtime = await requireFn({
    feature: 'AI Workflow Debugger & Failure Analyst',
    action: 'ai',
    slotId: SLOT_FLOW_ARCHITECT,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (startEpoch !== getAccountEpoch()) return { status: 'canceled', text: '' };
  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required' };
  }

  const { scope } = runtime;
  if (options.signal?.aborted || scope.signal.aborted) return { status: 'canceled', text: '' };

  const turnInput: NimiLocalAppTextTurnInput = {
    selection: { slotId: SLOT_FLOW_ARCHITECT },
    messages: buildWorkflowDebugMessages(options),
    maxTokens: ACTIVEPIECES_AI_MAX_TOKENS,
    temperature: 0.25,
  };

  let fullText = '';
  let aborted = false;
  let cancelStreamFn: (() => Promise<void>) | null = null;

  const cancelStream = () => {
    if (aborted) return;
    aborted = true;
    void cancelStreamFn?.().catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(cancelStream);
  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    const stream = await scope.client.ai.text.streamTurn(turnInput);
    cancelStreamFn = () => Promise.resolve(stream.cancel());

    if (aborted || startEpoch !== getAccountEpoch() || options.signal?.aborted || scope.signal.aborted) {
      await Promise.resolve(stream.cancel()).catch(() => undefined);
      return { status: 'canceled', text: fullText };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (aborted || startEpoch !== getAccountEpoch() || options.signal?.aborted || scope.signal.aborted) {
        await Promise.resolve(stream.cancel()).catch(() => undefined);
        return { status: 'canceled', text: fullText };
      }
      if (event.type === 'delta' && event.text) {
        fullText += event.text;
        options.onDelta?.(event.text, fullText);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI Workflow Debugger failed'}${hint}`,
          text: fullText,
        };
      } else if (event.type === 'completed') {
        return startEpoch !== getAccountEpoch()
          ? { status: 'canceled', text: '' }
          : { status: 'completed', text: fullText };
      }
    }
    return aborted || startEpoch !== getAccountEpoch()
      ? { status: 'canceled', text: '' }
      : { status: 'completed', text: fullText };
  } catch (error) {
    if (aborted || startEpoch !== getAccountEpoch() || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: fullText };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      text: fullText,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}
