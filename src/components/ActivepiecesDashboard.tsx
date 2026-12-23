import { useState } from 'react';
import {
  Activity,
  Lock,
  LogOut,
  Play,
  Plug,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Unlock,
  Workflow,
} from 'lucide-react';
import {
  deleteFlow,
  flattenFlowSteps,
  getFlow,
  getFlowRun,
  retryFlowRun,
  setFlowStatus,
  triggerFlowWebhook,
} from '../activepieces/api';
import type {
  ActivepiecesConnectionInfo,
  ActivepiecesFlow,
  ActivepiecesFlowRun,
  ActivepiecesLiveSnapshot,
} from '../activepieces/types';

interface ActivepiecesDashboardProps {
  readonly connection: ActivepiecesConnectionInfo;
  readonly snapshot: ActivepiecesLiveSnapshot | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly mutationsUnlocked: boolean;
  readonly onRefresh: (projectId?: string | null) => Promise<void>;
  readonly onToggleSafetyUnlock: (next: boolean) => Promise<void>;
  readonly onDisconnect: () => Promise<void>;
  readonly onOpenAiDebugger: (flow: ActivepiecesFlow | null, run: ActivepiecesFlowRun | null) => void;
}

type ActiveTab = 'flows' | 'runs' | 'connections';

export function ActivepiecesDashboard({
  connection,
  snapshot,
  loading,
  error,
  mutationsUnlocked,
  onRefresh,
  onToggleSafetyUnlock,
  onDisconnect,
  onOpenAiDebugger,
}: ActivepiecesDashboardProps) {
  const [activeTab, setActiveTab] = useState<ActiveTab>('flows');
  const [selectedFlow, setSelectedFlow] = useState<ActivepiecesFlow | null>(null);
  const [selectedRun, setSelectedRun] = useState<ActivepiecesFlowRun | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [webhookBody, setWebhookBody] = useState('{"source":"nimi-companion"}');
  const [busyAction, setBusyAction] = useState(false);

  const handleSelectFlow = async (flow: ActivepiecesFlow) => {
    setSelectedFlow(flow);
    try {
      const detailed = await getFlow(connection.proxyBaseUrl, flow.id);
      setSelectedFlow(detailed);
    } catch {
      // Keep summary flow if detail fetch fails.
    }
  };

  const handleSelectRun = async (run: ActivepiecesFlowRun) => {
    setSelectedRun(run);
    try {
      const detailed = await getFlowRun(connection.proxyBaseUrl, run.id);
      setSelectedRun(detailed);
    } catch {
      // Keep summary run if detail fetch fails.
    }
  };

  const runGuardedAction = async (confirmMessage: string, fn: () => Promise<string>) => {
    if (!mutationsUnlocked) {
      setActionError('Blocked: unlock guarded mutations in the safety bar first.');
      return;
    }
    if (!window.confirm(confirmMessage)) return;
    setBusyAction(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const msg = await fn();
      setActionNotice(msg);
      await onRefresh(snapshot?.activeProjectId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Guarded Activepieces action failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const currentFlow = selectedFlow ?? snapshot?.flows[0] ?? null;
  const currentRun = selectedRun ?? snapshot?.flowRuns[0] ?? null;

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-4 text-slate-900 dark:bg-[#090d16] dark:text-slate-100 sm:px-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-600/15 text-violet-600 dark:text-violet-400">
              <Workflow className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold">Activepieces · {connection.label}</h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {connection.serverOrigin}
                {snapshot ? ` · Synced ${snapshot.syncedAtIso}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {snapshot && snapshot.projects.length > 1 && (
              <select
                aria-label="Activepieces Project"
                value={snapshot.activeProjectId ?? ''}
                onChange={(e) => void onRefresh(e.target.value)}
                className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                {snapshot.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.displayName}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => void onRefresh(snapshot?.activeProjectId)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenAiDebugger(currentFlow, currentRun)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>AI Debugger</span>
            </button>

            <button
              type="button"
              onClick={() => void onDisconnect()}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-rose-500/10 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Disconnect</span>
            </button>
          </div>
        </header>

        {/* Fail-Closed Safety Guard Banner */}
        <section
          aria-label="Mutation Safety Guard"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-2.5 text-xs ${
            mutationsUnlocked
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {mutationsUnlocked ? (
              <ShieldAlert className="h-4 w-4 shrink-0" />
            ) : (
              <Lock className="h-4 w-4 shrink-0" />
            )}
            <span>
              {mutationsUnlocked
                ? 'Guarded Mutations UNLOCKED — flow enable/disable, delete, webhook triggers, and run retries still require per-action confirmation.'
                : 'Read-Only Mode (Fail-Closed) — flow toggles, deletions, webhook triggers, and run retries are blocked in the Electron proxy.'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onToggleSafetyUnlock(!mutationsUnlocked)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-current/25 px-3 py-1 font-semibold hover:bg-black/5 dark:hover:bg-white/5"
          >
            {mutationsUnlocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            <span>{mutationsUnlocked ? 'Relock Read-Only' : 'Unlock Guarded Mutations'}</span>
          </button>
        </section>

        {error && (
          <div role="alert" className="rounded-2xl bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {actionError && (
          <div role="alert" className="rounded-2xl bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            {actionError}
          </div>
        )}
        {actionNotice && (
          <div role="status" className="rounded-2xl bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
            {actionNotice}
          </div>
        )}

        {/* Navigation Tabs */}
        <nav className="flex gap-2">
          {[
            { id: 'flows' as const, label: `Flows (${snapshot?.flows.length ?? 0})`, icon: Workflow },
            { id: 'runs' as const, label: `Flow Runs (${snapshot?.flowRuns.length ?? 0})`, icon: Activity },
            { id: 'connections' as const, label: `App Connections (${snapshot?.appConnections.length ?? 0})`, icon: Plug },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-violet-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Flows View */}
        {activeTab === 'flows' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.35fr]">
            <section className="space-y-2 rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Flows</h2>
              {(snapshot?.flows ?? []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">No flows returned by Activepieces server.</p>
              ) : (
                snapshot!.flows.map((flow) => (
                  <button
                    key={flow.id}
                    type="button"
                    onClick={() => void handleSelectFlow(flow)}
                    className={`flex w-full items-center justify-between rounded-2xl border p-3 text-left text-xs transition ${
                      currentFlow?.id === flow.id
                        ? 'border-violet-500 bg-violet-500/10'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div>
                      <div className="font-bold">{flow.version.displayName}</div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-500">{flow.id}</div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        flow.status === 'ENABLED'
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-500/20 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {flow.status}
                    </span>
                  </button>
                ))
              )}
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              {currentFlow ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold">{currentFlow.version.displayName}</h2>
                      <p className="font-mono text-[11px] text-slate-500">
                        ID: {currentFlow.id} · Status: {currentFlow.status}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={!mutationsUnlocked || busyAction}
                        onClick={() => {
                          const nextStatus = currentFlow.status === 'ENABLED' ? 'DISABLED' : 'ENABLED';
                          void runGuardedAction(
                            `Confirm changing "${currentFlow.version.displayName}" to ${nextStatus}?`,
                            async () => {
                              await setFlowStatus(connection.proxyBaseUrl, currentFlow.id, nextStatus);
                              return `Flow "${currentFlow.version.displayName}" set to ${nextStatus}.`;
                            },
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>{currentFlow.status === 'ENABLED' ? 'Disable' : 'Enable'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={!mutationsUnlocked || busyAction}
                        onClick={() =>
                          void runGuardedAction(
                            `Permanently delete flow "${currentFlow.version.displayName}" on Activepieces?`,
                            async () => {
                              await deleteFlow(connection.proxyBaseUrl, currentFlow.id);
                              setSelectedFlow(null);
                              return `Deleted flow "${currentFlow.version.displayName}".`;
                            },
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-600 disabled:opacity-40 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Step Chain
                    </h3>
                    <ol className="mt-2 space-y-2">
                      {flattenFlowSteps(currentFlow.version.trigger).map((step, idx) => (
                        <li
                          key={step.name}
                          className="rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {idx + 1}. {step.displayName || step.name}
                            </span>
                            <span className="rounded-lg bg-slate-200 px-2 py-0.5 font-mono text-[10px] dark:bg-slate-800">
                              {step.type}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-slate-800">
                    <h3 className="text-xs font-bold">Trigger Webhook (Guarded)</h3>
                    <textarea
                      rows={2}
                      value={webhookBody}
                      onChange={(e) => setWebhookBody(e.target.value)}
                      className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 p-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      disabled={!mutationsUnlocked || busyAction}
                      onClick={() =>
                        void runGuardedAction(
                          `Trigger live webhook for "${currentFlow.version.displayName}"?`,
                          async () => {
                            const parsed = JSON.parse(webhookBody || '{}') as Record<string, unknown>;
                            await triggerFlowWebhook(connection.proxyBaseUrl, currentFlow.id, parsed);
                            return `Webhook dispatched to flow ${currentFlow.id}.`;
                          },
                        )
                      }
                      className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Dispatch Webhook</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="py-10 text-center text-xs text-slate-500">
                  Select a flow to inspect its live Activepieces definition.
                </p>
              )}
            </section>
          </div>
        )}

        {/* Runs View */}
        {activeTab === 'runs' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.35fr]">
            <section className="space-y-2 rounded-3xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">Flow Runs</h2>
              {(snapshot?.flowRuns ?? []).length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">No flow runs recorded yet.</p>
              ) : (
                snapshot!.flowRuns.map((run) => (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => void handleSelectRun(run)}
                    className={`flex w-full items-center justify-between rounded-2xl border p-3 text-left text-xs transition ${
                      currentRun?.id === run.id
                        ? 'border-violet-500 bg-violet-500/10'
                        : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div>
                      <div className="font-bold">{run.flowDisplayName || run.flowId}</div>
                      <div className="mt-0.5 text-[10px] text-slate-500">
                        {run.startTime || run.id}
                        {run.failedStepName ? ` · Failed at ${run.failedStepName}` : ''}
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        run.status === 'SUCCEEDED'
                          ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                          : run.status === 'FAILED' || run.status === 'INTERNAL_ERROR'
                            ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                      }`}
                    >
                      {run.status}
                    </span>
                  </button>
                ))
              )}
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              {currentRun ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold">Run {currentRun.id}</h2>
                      <p className="text-xs text-slate-500">
                        Status: {currentRun.status}
                        {currentRun.failedStepName ? ` · Failed Step: ${currentRun.failedStepName}` : ''}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenAiDebugger(currentFlow, currentRun)}
                        className="inline-flex items-center gap-1 rounded-xl bg-violet-600/15 px-3 py-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Diagnose Run</span>
                      </button>
                      <button
                        type="button"
                        disabled={!mutationsUnlocked || busyAction}
                        onClick={() =>
                          void runGuardedAction(
                            `Retry flow run ${currentRun.id} from failed step?`,
                            async () => {
                              await retryFlowRun(
                                connection.proxyBaseUrl,
                                currentRun.id,
                                currentRun.projectId,
                              );
                              return `Retry queued for run ${currentRun.id}.`;
                            },
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Retry</span>
                      </button>
                    </div>
                  </div>
                  <pre className="max-h-96 overflow-auto rounded-2xl bg-slate-950 p-3.5 font-mono text-[11px] text-slate-100">
                    {JSON.stringify(currentRun, null, 2)}
                  </pre>
                </div>
              ) : (
                <p className="py-10 text-center text-xs text-slate-500">
                  Select a flow run to inspect its live step outputs and failure trace.
                </p>
              )}
            </section>
          </div>
        )}

        {/* App Connections View */}
        {activeTab === 'connections' && (
          <section className="rounded-3xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Sanitized App Connections
            </h2>
            {(snapshot?.appConnections ?? []).length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No app connections returned for this project.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {snapshot!.appConnections.map((conn) => (
                  <div
                    key={conn.id}
                    className="rounded-2xl border border-slate-200 p-3.5 text-xs dark:border-slate-800"
                  >
                    <div className="font-bold">{conn.displayName}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {conn.pieceName}
                    </div>
                    <div className="mt-2 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold dark:bg-slate-800">
                      {conn.status}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
