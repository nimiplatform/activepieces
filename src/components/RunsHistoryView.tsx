import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Filter,
  History,
  MinusCircle,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { FlowRunRecord, FlowRunStatus } from '@/flow/types';

interface RunsHistoryViewProps {
  readonly runs: readonly FlowRunRecord[];
  readonly onOpenFlow: (flowId: string) => void;
  readonly onClearRuns: () => void;
}

function RunStatusBadge({ status }: { readonly status: FlowRunStatus }) {
  if (status === 'succeeded') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Succeeded
      </span>
    );
  }
  if (status === 'filtered') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
        <Filter className="h-3.5 w-3.5" />
        Filtered
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
      <XCircle className="h-3.5 w-3.5" />
      Failed
    </span>
  );
}

export function RunsHistoryView({
  runs,
  onOpenFlow,
  onClearRuns,
}: RunsHistoryViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | FlowRunStatus>('all');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(runs[0]?.id ?? null);

  const filteredRuns = useMemo(
    () =>
      runs.filter((run) =>
        statusFilter === 'all' ? true : run.status === statusFilter,
      ),
    [runs, statusFilter],
  );

  const selectedRun =
    filteredRuns.find((r) => r.id === selectedRunId) ?? filteredRuns[0] ?? null;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Run History Table */}
      <div className="flex min-w-0 flex-1 flex-col border-r" style={{ borderColor: 'var(--ap-border)' }}>
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3.5"
          style={{
            backgroundColor: 'var(--ap-surface)',
            borderColor: 'var(--ap-border)',
          }}
        >
          <div>
            <h1 className="text-base font-semibold">Simulation Runs</h1>
            <p className="text-xs" style={{ color: 'var(--ap-text-muted)' }}>
              Persistent local execution traces with step timings and JSON payloads
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border p-0.5" style={{ borderColor: 'var(--ap-border)', backgroundColor: 'var(--ap-surface-subtle)' }}>
              {(['all', 'succeeded', 'filtered', 'failed'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className="cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors"
                  style={
                    statusFilter === st
                      ? { backgroundColor: 'var(--ap-surface)', color: 'var(--ap-violet)' }
                      : { color: 'var(--ap-text-secondary)' }
                  }
                >
                  {st}
                </button>
              ))}
            </div>
            {runs.length > 0 && (
              <button
                type="button"
                onClick={onClearRuns}
                className="flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-500/10"
                style={{ borderColor: 'var(--ap-border)' }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="ap-scrollbar flex-1 overflow-y-auto p-4">
          {filteredRuns.length === 0 ? (
            <div className="py-16 text-center">
              <History className="mx-auto h-9 w-9 opacity-35" />
              <p className="mt-2 text-sm font-medium">No runs recorded yet</p>
              <p className="mt-1 text-xs" style={{ color: 'var(--ap-text-muted)' }}>
                Open any flow and click <strong>Run Flow</strong> to log a deterministic local simulation run.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredRuns.map((run) => {
                const isSelected = selectedRun?.id === run.id;
                return (
                  <div
                    key={run.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedRunId(run.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedRunId(run.id);
                      }
                    }}
                    className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border px-4 py-3 transition-all"
                    style={{
                      backgroundColor: isSelected
                        ? 'var(--ap-violet-soft)'
                        : 'var(--ap-surface)',
                      borderColor: isSelected
                        ? 'var(--ap-violet-border)'
                        : 'var(--ap-border)',
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2.5">
                        <span className="truncate text-sm font-semibold">
                          {run.flowName}
                        </span>
                        <RunStatusBadge status={run.status} />
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--ap-text-muted)' }}>
                        <span>{new Date(run.startedAt).toLocaleString()}</span>
                        <span>·</span>
                        <span>{run.durationMs}ms</span>
                        <span>·</span>
                        <span>
                          {run.stepsPassed} passed / {run.stepsSkipped} skipped
                          {run.stepsFailed > 0 ? ` / ${run.stepsFailed} failed` : ''}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenFlow(run.flowId);
                      }}
                      className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
                      style={{
                        backgroundColor: 'var(--ap-surface)',
                        borderColor: 'var(--ap-border)',
                        color: 'var(--ap-text-secondary)',
                      }}
                    >
                      <span>Open Flow</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Run Detail Inspector */}
      <div
        className="ap-scrollbar w-[440px] shrink-0 overflow-y-auto p-5"
        style={{ backgroundColor: 'var(--ap-surface)' }}
      >
        {selectedRun ? (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">{selectedRun.flowName}</h2>
                <p className="ap-mono mt-0.5 text-[11px]" style={{ color: 'var(--ap-text-muted)' }}>
                  {selectedRun.id} · {selectedRun.durationMs}ms
                </p>
              </div>
              <RunStatusBadge status={selectedRun.status} />
            </div>

            {selectedRun.errorSummary && (
              <div className="rounded-lg bg-rose-500/12 p-3 text-xs text-rose-700 dark:text-rose-300">
                {selectedRun.errorSummary}
              </div>
            )}

            <div className="space-y-3">
              {selectedRun.traces.map((trace) => (
                <div
                  key={trace.stepId}
                  className="rounded-xl border p-3"
                  style={{
                    backgroundColor: 'var(--ap-surface-subtle)',
                    borderColor: 'var(--ap-border)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold">{trace.stepName}</span>
                      <span
                        className="ap-mono ml-2 text-[10px]"
                        style={{ color: 'var(--ap-text-muted)' }}
                      >
                        {trace.kind} · {trace.durationMs}ms
                      </span>
                    </div>
                    {trace.status === 'succeeded' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    ) : trace.status === 'filtered' ? (
                      <Filter className="h-4 w-4 shrink-0 text-amber-500" />
                    ) : trace.status === 'failed' ? (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-500" />
                    ) : (
                      <MinusCircle className="h-4 w-4 shrink-0 text-slate-400" />
                    )}
                  </div>
                  {trace.warnings.length > 0 && (
                    <div className="mt-1.5 text-[11px] text-amber-600 dark:text-amber-300">
                      ⚠ {trace.warnings.join('; ')}
                    </div>
                  )}
                  <pre
                    className="ap-mono ap-scrollbar mt-2 max-h-40 overflow-auto rounded-lg border p-2 text-[11px]"
                    style={{
                      backgroundColor: 'var(--ap-surface)',
                      borderColor: 'var(--ap-border)',
                    }}
                  >
                    {JSON.stringify(trace.output, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-16 text-center text-xs" style={{ color: 'var(--ap-text-muted)' }}>
            Select a simulation run to inspect every step's JSON payload.
          </div>
        )}
      </div>
    </div>
  );
}
