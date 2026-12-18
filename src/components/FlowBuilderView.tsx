import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Filter,
  MinusCircle,
  Play,
  Plus,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { InsertLocation } from '@/flow/engine';
import type {
  AutomationFlow,
  FlowRunRecord,
  FlowStep,
  StepKind,
  StepRunTrace,
} from '@/flow/types';
import {
  STEP_KIND_ORDER,
  STEP_META,
  getTriggerMeta,
  summarizeStep,
  summarizeTrigger,
} from './stepMeta';

interface FlowBuilderViewProps {
  readonly flow: AutomationFlow;
  readonly latestRun: FlowRunRecord | null;
  readonly selectedNodeId: string;
  readonly onSelectNode: (nodeId: string) => void;
  readonly onRenameFlow: (name: string) => void;
  readonly onToggleEnabled: () => void;
  readonly onRunFlow: () => void;
  readonly onExportFlow: () => void;
  readonly onDebugWithAi: () => void;
  readonly onAddStep: (kind: StepKind, location: InsertLocation) => void;
  readonly onDeleteStep: (stepId: string) => void;
  readonly onMoveStep: (stepId: string, direction: 'up' | 'down') => void;
}

function StepStatusPill({ trace }: { readonly trace?: StepRunTrace }) {
  if (!trace) return null;
  if (trace.status === 'succeeded') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" />
        {trace.durationMs}ms
      </span>
    );
  }
  if (trace.status === 'filtered') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
        <Filter className="h-3 w-3" />
        Stopped
      </span>
    );
  }
  if (trace.status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
        <XCircle className="h-3 w-3" />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/12 px-2 py-0.5 text-[10px] font-medium text-slate-500">
      <MinusCircle className="h-3 w-3" />
      Skipped
    </span>
  );
}

interface ConnectorAddProps {
  readonly connectorKey: string;
  readonly openMenuKey: string | null;
  readonly onToggleMenu: (key: string | null) => void;
  readonly onPickKind: (kind: StepKind) => void;
  readonly compact?: boolean;
}

function ConnectorAdd({
  connectorKey,
  openMenuKey,
  onToggleMenu,
  onPickKind,
  compact = false,
}: ConnectorAddProps) {
  const isOpen = openMenuKey === connectorKey;

  return (
    <div className="relative flex flex-col items-center">
      <div
        className={compact ? 'h-3.5 w-px' : 'h-4 w-px'}
        style={{ backgroundColor: 'var(--ap-connector)' }}
      />
      <button
        type="button"
        title="Add Step"
        aria-label="Add Step"
        onClick={(e) => {
          e.stopPropagation();
          onToggleMenu(isOpen ? null : connectorKey);
        }}
        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border text-xs transition-all hover:scale-110"
        style={
          isOpen
            ? {
                backgroundColor: 'var(--ap-violet)',
                borderColor: 'var(--ap-violet)',
                color: '#ffffff',
              }
            : {
                backgroundColor: 'var(--ap-surface)',
                borderColor: 'var(--ap-border-strong)',
                color: 'var(--ap-violet)',
              }
        }
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
      <div
        className={compact ? 'h-3.5 w-px' : 'h-4 w-px'}
        style={{ backgroundColor: 'var(--ap-connector)' }}
      />

      {isOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-10 z-30 w-64 rounded-xl border p-2 shadow-xl"
          style={{
            backgroundColor: 'var(--ap-surface)',
            borderColor: 'var(--ap-border-strong)',
          }}
        >
          <div
            className="mb-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--ap-text-muted)' }}
          >
            Add Action Piece
          </div>
          <div className="grid grid-cols-1 gap-1">
            {STEP_KIND_ORDER.map((kind) => {
              const meta = STEP_META[kind];
              const Icon = meta.icon;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => {
                    onPickKind(kind);
                    onToggleMenu(null);
                  }}
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">{meta.label}</span>
                    <span
                      className="block truncate text-[11px]"
                      style={{ color: 'var(--ap-text-muted)' }}
                    >
                      {meta.shortDesc}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function FlowBuilderView({
  flow,
  latestRun,
  selectedNodeId,
  onSelectNode,
  onRenameFlow,
  onToggleEnabled,
  onRunFlow,
  onExportFlow,
  onDebugWithAi,
  onAddStep,
  onDeleteStep,
  onMoveStep,
}: FlowBuilderViewProps) {
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);

  const traceByStepId = new Map<string, StepRunTrace>();
  if (latestRun) {
    for (const trace of latestRun.traces) {
      traceByStepId.set(trace.stepId, trace);
    }
  }

  const trigMeta = getTriggerMeta(flow.trigger.kind);
  const TrigIcon = trigMeta.icon;
  const triggerTrace = traceByStepId.get(flow.trigger.id);

  const renderStepList = (
    steps: readonly FlowStep[],
    parentBranchId?: string,
    branchSide?: 'true' | 'false',
  ) => {
    const compact = Boolean(parentBranchId);
    const cardWidthClass = compact ? 'w-[252px]' : 'w-[348px]';

    return (
      <div className="flex flex-col items-center">
        {steps.map((step, index) => {
          const meta = STEP_META[step.kind];
          const Icon = meta.icon;
          const trace = traceByStepId.get(step.id);
          const isSelected = selectedNodeId === step.id;
          const connectorAfterKey = `${parentBranchId ?? 'root'}_${branchSide ?? 'main'}_after_${index}`;

          return (
            <div key={step.id} className="flex flex-col items-center">
              <div
                data-selected={isSelected}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuKey(null);
                  onSelectNode(step.id);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectNode(step.id);
                  }
                }}
                className={`ap-node-card group relative cursor-pointer rounded-xl p-3 ${cardWidthClass}`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span
                        className="text-[10px] font-semibold uppercase tracking-wider"
                        style={{ color: 'var(--ap-text-muted)' }}
                      >
                        {index + 1}. {meta.label}
                      </span>
                      <StepStatusPill trace={trace} />
                    </div>
                    <div className="mt-0.5 truncate text-[13px] font-semibold">
                      {step.name}
                    </div>
                    <div
                      className="ap-mono mt-1 truncate text-[11px]"
                      style={{ color: 'var(--ap-text-secondary)' }}
                    >
                      {summarizeStep(step)}
                    </div>
                  </div>
                </div>

                {trace?.warnings && trace.warnings.length > 0 && (
                  <div className="mt-2 rounded-md bg-amber-500/12 px-2 py-1 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                    ⚠ {trace.warnings[0]}
                  </div>
                )}

                <div className="mt-2 flex items-center justify-between border-t pt-1.5 text-[10px]" style={{ borderColor: 'var(--ap-border)', color: 'var(--ap-text-muted)' }}>
                  <span className="ap-mono">{step.id}</span>
                  <div className="flex items-center gap-0.5 opacity-75 group-hover:opacity-100">
                    <button
                      type="button"
                      disabled={index === 0}
                      title="Move up"
                      aria-label={`Move ${step.name} up`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveStep(step.id, 'up');
                      }}
                      className="cursor-pointer rounded p-1 disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={index === steps.length - 1}
                      title="Move down"
                      aria-label={`Move ${step.name} down`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveStep(step.id, 'down');
                      }}
                      className="cursor-pointer rounded p-1 disabled:opacity-30 hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Delete step"
                      aria-label={`Delete ${step.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteStep(step.id);
                      }}
                      className="cursor-pointer rounded p-1 text-rose-500/80 hover:bg-rose-500/10 hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>

              {step.kind === 'branch' && (
                <div className="flex flex-col items-center">
                  <div
                    className="h-4 w-px"
                    style={{ backgroundColor: 'var(--ap-connector)' }}
                  />
                  <div className="relative grid grid-cols-2 gap-6 pt-3">
                    <div
                      className="absolute top-0 left-1/4 right-1/4 h-px"
                      style={{ backgroundColor: 'var(--ap-connector)' }}
                    />
                    {/* True Branch Column */}
                    <div className="flex flex-col items-center">
                      <div
                        className="mb-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                        style={
                          trace?.branchTaken === 'true'
                            ? {
                                backgroundColor: 'var(--ap-success-soft)',
                                borderColor: 'var(--ap-success)',
                                color: 'var(--ap-success)',
                              }
                            : {
                                backgroundColor: 'var(--ap-surface)',
                                borderColor: 'var(--ap-border)',
                                color: 'var(--ap-text-secondary)',
                              }
                        }
                      >
                        ✓ {step.branch?.trueLabel || 'True'}
                      </div>
                      <ConnectorAdd
                        connectorKey={`${step.id}_true_start`}
                        openMenuKey={openMenuKey}
                        onToggleMenu={setOpenMenuKey}
                        onPickKind={(kind) =>
                          onAddStep(kind, {
                            parentBranchId: step.id,
                            branchSide: 'true',
                            index: 0,
                          })
                        }
                        compact
                      />
                      {renderStepList(step.trueSteps ?? [], step.id, 'true')}
                      {(step.trueSteps?.length ?? 0) === 0 && (
                        <div
                          className="rounded-lg border border-dashed px-3 py-2 text-[11px]"
                          style={{
                            borderColor: 'var(--ap-border)',
                            color: 'var(--ap-text-muted)',
                          }}
                        >
                          Empty True branch
                        </div>
                      )}
                    </div>

                    {/* False Branch Column */}
                    <div className="flex flex-col items-center">
                      <div
                        className="mb-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold"
                        style={
                          trace?.branchTaken === 'false'
                            ? {
                                backgroundColor: 'var(--ap-warning-soft)',
                                borderColor: 'var(--ap-warning)',
                                color: 'var(--ap-warning)',
                              }
                            : {
                                backgroundColor: 'var(--ap-surface)',
                                borderColor: 'var(--ap-border)',
                                color: 'var(--ap-text-secondary)',
                              }
                        }
                      >
                        ✕ {step.branch?.falseLabel || 'False'}
                      </div>
                      <ConnectorAdd
                        connectorKey={`${step.id}_false_start`}
                        openMenuKey={openMenuKey}
                        onToggleMenu={setOpenMenuKey}
                        onPickKind={(kind) =>
                          onAddStep(kind, {
                            parentBranchId: step.id,
                            branchSide: 'false',
                            index: 0,
                          })
                        }
                        compact
                      />
                      {renderStepList(step.falseSteps ?? [], step.id, 'false')}
                      {(step.falseSteps?.length ?? 0) === 0 && (
                        <div
                          className="rounded-lg border border-dashed px-3 py-2 text-[11px]"
                          style={{
                            borderColor: 'var(--ap-border)',
                            color: 'var(--ap-text-muted)',
                          }}
                        >
                          Empty False branch
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <ConnectorAdd
                connectorKey={connectorAfterKey}
                openMenuKey={openMenuKey}
                onToggleMenu={setOpenMenuKey}
                onPickKind={(kind) =>
                  onAddStep(kind, {
                    parentBranchId,
                    branchSide,
                    index: index + 1,
                  })
                }
                compact={compact}
              />
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
      {/* Builder Toolbar */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
        style={{
          backgroundColor: 'var(--ap-surface)',
          borderColor: 'var(--ap-border)',
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <input
            type="text"
            value={flow.name}
            onChange={(e) => onRenameFlow(e.target.value)}
            aria-label="Flow name"
            className="min-w-0 flex-1 truncate rounded-md border border-transparent bg-transparent px-1.5 py-1 text-sm font-semibold outline-none focus:border-[var(--ap-violet-border)] focus:bg-[var(--ap-surface-subtle)]"
          />
          <button
            type="button"
            onClick={onToggleEnabled}
            className="shrink-0 cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors"
            style={
              flow.enabled
                ? {
                    backgroundColor: 'var(--ap-success-soft)',
                    borderColor: 'var(--ap-success)',
                    color: 'var(--ap-success)',
                  }
                : {
                    backgroundColor: 'var(--ap-surface-subtle)',
                    borderColor: 'var(--ap-border-strong)',
                    color: 'var(--ap-text-muted)',
                  }
            }
          >
            {flow.enabled ? '● Active' : '○ Paused'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onDebugWithAi}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--ap-surface)',
              borderColor: 'var(--ap-border)',
              color: 'var(--ap-text-secondary)',
            }}
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-500" />
            <span>Debug Flow</span>
          </button>

          <button
            type="button"
            onClick={onExportFlow}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors hover:opacity-90"
            style={{
              backgroundColor: 'var(--ap-surface)',
              borderColor: 'var(--ap-border)',
              color: 'var(--ap-text-secondary)',
            }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export JSON</span>
          </button>

          <button
            type="button"
            data-testid="ap-run-flow-btn"
            onClick={onRunFlow}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-95"
            style={{ backgroundColor: 'var(--ap-violet)' }}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Run Flow</span>
          </button>
        </div>
      </div>

      {/* Dotted Interactive Visual Flow Canvas */}
      <div
        onClick={() => setOpenMenuKey(null)}
        className="ap-canvas-grid ap-scrollbar flex-1 overflow-auto px-6 py-8"
      >
        <div className="mx-auto flex min-w-max flex-col items-center pb-12">
          {/* Trigger Card */}
          <div
            data-selected={selectedNodeId === flow.trigger.id}
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuKey(null);
              onSelectNode(flow.trigger.id);
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectNode(flow.trigger.id);
              }
            }}
            className="ap-node-card w-[348px] cursor-pointer rounded-xl p-3.5"
          >
            <div className="flex items-start gap-3">
              <div
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border"
                style={{
                  backgroundColor: 'var(--ap-violet-soft)',
                  borderColor: 'var(--ap-violet-border)',
                  color: 'var(--ap-violet)',
                }}
              >
                <TrigIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--ap-violet)' }}
                  >
                    Trigger · {trigMeta.badge}
                  </span>
                  <StepStatusPill trace={triggerTrace} />
                </div>
                <div className="mt-0.5 truncate text-sm font-semibold">
                  {flow.trigger.name}
                </div>
                <div
                  className="ap-mono mt-1 truncate text-[11px]"
                  style={{ color: 'var(--ap-text-secondary)' }}
                >
                  {summarizeTrigger(flow.trigger)}
                </div>
              </div>
            </div>
          </div>

          {/* Initial + Connector */}
          <ConnectorAdd
            connectorKey="root_main_start"
            openMenuKey={openMenuKey}
            onToggleMenu={setOpenMenuKey}
            onPickKind={(kind) => onAddStep(kind, { index: 0 })}
          />

          {/* Flow Steps Graph */}
          {renderStepList(flow.steps)}

          {/* Terminal End Pill */}
          <div
            className="rounded-full border px-3.5 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--ap-surface)',
              borderColor: 'var(--ap-border)',
              color: 'var(--ap-text-muted)',
            }}
          >
            End of Flow
          </div>
        </div>
      </div>
    </section>
  );
}
