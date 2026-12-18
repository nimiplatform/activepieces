import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Filter,
  Plus,
  Search,
  Trash2,
  XCircle,
} from 'lucide-react';
import { countFlowSteps } from '@/flow/engine';
import type { AutomationFlow, FlowRunRecord } from '@/flow/types';
import { getTriggerMeta } from './stepMeta';

interface FlowsListRailProps {
  readonly flows: readonly AutomationFlow[];
  readonly runs: readonly FlowRunRecord[];
  readonly activeFlowId: string;
  readonly onSelectFlow: (flowId: string) => void;
  readonly onCreateBlankFlow: () => void;
  readonly onToggleEnabled: (flowId: string) => void;
  readonly onDuplicateFlow: (flowId: string) => void;
  readonly onExportFlow: (flowId: string) => void;
  readonly onDeleteFlow: (flowId: string) => void;
}

export function FlowsListRail({
  flows,
  runs,
  activeFlowId,
  onSelectFlow,
  onCreateBlankFlow,
  onToggleEnabled,
  onDuplicateFlow,
  onExportFlow,
  onDeleteFlow,
}: FlowsListRailProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused'>('all');

  const latestRunByFlow = useMemo(() => {
    const map = new Map<string, FlowRunRecord>();
    for (const run of runs) {
      if (!map.has(run.flowId)) {
        map.set(run.flowId, run);
      }
    }
    return map;
  }, [runs]);

  const filteredFlows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flows.filter((flow) => {
      if (statusFilter === 'active' && !flow.enabled) return false;
      if (statusFilter === 'paused' && flow.enabled) return false;
      if (q) {
        const hay = `${flow.name} ${flow.category} ${flow.trigger.kind}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [flows, search, statusFilter]);

  return (
    <aside
      className="flex w-[268px] shrink-0 flex-col border-r"
      style={{
        backgroundColor: 'var(--ap-surface)',
        borderColor: 'var(--ap-border)',
      }}
    >
      <div
        className="flex items-center justify-between border-b px-3.5 py-3"
        style={{ borderColor: 'var(--ap-border)' }}
      >
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ap-text-muted)' }}>
            Automation Flows
          </h2>
          <p className="text-[11px]" style={{ color: 'var(--ap-text-muted)' }}>
            {flows.filter((f) => f.enabled).length} active · {flows.length} total
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateBlankFlow}
          className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-95"
          style={{ backgroundColor: 'var(--ap-violet)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New</span>
        </button>
      </div>

      <div className="space-y-2 border-b p-3" style={{ borderColor: 'var(--ap-border)' }}>
        <div
          className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style={{
            backgroundColor: 'var(--ap-surface-subtle)',
            borderColor: 'var(--ap-border)',
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--ap-text-muted)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter flows..."
            aria-label="Filter flows"
            className="w-full bg-transparent text-xs outline-none"
            style={{ color: 'var(--ap-text)' }}
          />
        </div>

        <div className="flex gap-1">
          {(['all', 'active', 'paused'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setStatusFilter(mode)}
              className="flex-1 cursor-pointer rounded-md py-1 text-[11px] font-medium capitalize transition-colors"
              style={
                statusFilter === mode
                  ? {
                      backgroundColor: 'var(--ap-violet-soft)',
                      color: 'var(--ap-violet)',
                    }
                  : {
                      backgroundColor: 'var(--ap-surface-subtle)',
                      color: 'var(--ap-text-secondary)',
                    }
              }
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      <div className="ap-scrollbar flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {filteredFlows.length === 0 ? (
          <div className="rounded-lg border border-dashed p-4 text-center text-xs" style={{ borderColor: 'var(--ap-border)', color: 'var(--ap-text-muted)' }}>
            No flows match your filter.
          </div>
        ) : (
          filteredFlows.map((flow) => {
            const selected = flow.id === activeFlowId;
            const latestRun = latestRunByFlow.get(flow.id);
            const trigMeta = getTriggerMeta(flow.trigger.kind);
            const stepTotal = countFlowSteps(flow.steps);

            return (
              <div
                key={flow.id}
                onClick={() => onSelectFlow(flow.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectFlow(flow.id);
                  }
                }}
                className="group cursor-pointer rounded-xl border p-2.5 transition-all"
                style={{
                  backgroundColor: selected ? 'var(--ap-violet-soft)' : 'var(--ap-surface)',
                  borderColor: selected ? 'var(--ap-violet-border)' : 'var(--ap-border)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold leading-snug">
                      {flow.name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--ap-text-muted)' }}>
                      <span
                        className="rounded px-1.5 py-0.5 font-medium"
                        style={{
                          backgroundColor: 'var(--ap-surface-subtle)',
                          color: 'var(--ap-text-secondary)',
                        }}
                      >
                        {trigMeta.badge}
                      </span>
                      <span>
                        {stepTotal} {stepTotal === 1 ? 'step' : 'steps'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    aria-label={flow.enabled ? `Pause ${flow.name}` : `Activate ${flow.name}`}
                    title={flow.enabled ? 'Active — click to pause' : 'Paused — click to activate'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleEnabled(flow.id);
                    }}
                    className="mt-0.5 flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors"
                    style={{
                      backgroundColor: flow.enabled ? 'var(--ap-violet)' : 'var(--ap-border-strong)',
                    }}
                  >
                    <span
                      className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                        flow.enabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-1 pt-2 border-t" style={{ borderColor: 'var(--ap-border)' }}>
                  <div className="flex items-center gap-1 text-[11px]">
                    {latestRun ? (
                      latestRun.status === 'succeeded' ? (
                        <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                          <CheckCircle2 className="h-3 w-3" />
                          Passed · {latestRun.durationMs}ms
                        </span>
                      ) : latestRun.status === 'filtered' ? (
                        <span className="flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                          <Filter className="h-3 w-3" />
                          Filtered · {latestRun.durationMs}ms
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                          <XCircle className="h-3 w-3" />
                          Failed
                        </span>
                      )
                    ) : (
                      <span style={{ color: 'var(--ap-text-muted)' }}>Never run</span>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100">
                    <button
                      type="button"
                      title="Duplicate flow"
                      aria-label={`Duplicate ${flow.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDuplicateFlow(flow.id);
                      }}
                      className="cursor-pointer rounded p-1 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ color: 'var(--ap-text-muted)' }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Export flow JSON"
                      aria-label={`Export ${flow.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onExportFlow(flow.id);
                      }}
                      className="cursor-pointer rounded p-1 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                      style={{ color: 'var(--ap-text-muted)' }}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete flow"
                      aria-label={`Delete ${flow.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteFlow(flow.id);
                      }}
                      className="cursor-pointer rounded p-1 text-rose-500/80 transition-colors hover:bg-rose-500/10 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
