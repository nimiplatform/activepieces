import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Filter,
  MinusCircle,
  Plus,
  SlidersHorizontal,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { createId, findStepById } from '@/flow/engine';
import { collectAvailableExpressions } from '@/flow/expressions';
import type {
  AutomationFlow,
  CodeOperation,
  ConditionOperator,
  FlowCondition,
  FlowRunRecord,
  FlowStep,
  FlowTrigger,
  OutputStepConfig,
  StepRunTrace,
} from '@/flow/types';
import { STEP_META } from './stepMeta';

interface StepInspectorPanelProps {
  readonly flow: AutomationFlow;
  readonly selectedNodeId: string;
  readonly latestRun: FlowRunRecord | null;
  readonly activeTab: 'config' | 'run';
  readonly onChangeTab: (tab: 'config' | 'run') => void;
  readonly onUpdateTrigger: (trigger: FlowTrigger) => void;
  readonly onUpdateStep: (stepId: string, updater: (step: FlowStep) => FlowStep) => void;
  readonly onSelectNode: (nodeId: string) => void;
}

const OPERATORS: readonly { readonly value: ConditionOperator; readonly label: string }[] = [
  { value: 'equals', label: 'equals' },
  { value: 'not_equals', label: 'not equals' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '>=' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '<=' },
  { value: 'exists', label: 'exists' },
  { value: 'is_empty', label: 'is empty' },
  { value: 'regex', label: 'matches regex' },
];

const CODE_OPS: readonly { readonly value: CodeOperation; readonly label: string }[] = [
  { value: 'classify_urgency', label: 'Classify Urgency (SLA + keywords)' },
  { value: 'score_sentiment', label: 'Score Sentiment & Priority' },
  { value: 'sum_items', label: 'Sum Line Items Array' },
  { value: 'extract_domain', label: 'Extract Email / URL Domain' },
  { value: 'format_digest', label: 'Format Markdown Digest Bullets' },
  { value: 'categorize_expense', label: 'Categorize Expense & GL Code' },
  { value: 'custom_formula', label: 'Safe Formula (uppercase, input * 1.08...)' },
];

const OUTPUT_CHANNELS: readonly OutputStepConfig['channel'][] = [
  'Slack Alert',
  'CRM Log',
  'Email Digest',
  'Accounting Ledger',
  'Webhook Response',
  'Console Output',
];

function TraceBadge({ status }: { readonly status: StepRunTrace['status'] }) {
  if (status === 'succeeded') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" /> Passed
      </span>
    );
  }
  if (status === 'filtered') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
        <Filter className="h-3 w-3" /> Filtered
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300">
        <XCircle className="h-3 w-3" /> Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/12 px-2 py-0.5 text-[10px] font-medium text-slate-500">
      <MinusCircle className="h-3 w-3" /> Skipped
    </span>
  );
}

export function StepInspectorPanel({
  flow,
  selectedNodeId,
  latestRun,
  activeTab,
  onChangeTab,
  onUpdateTrigger,
  onUpdateStep,
  onSelectNode,
}: StepInspectorPanelProps) {
  const isTriggerSelected = selectedNodeId === flow.trigger.id;
  const selectedStep = isTriggerSelected ? null : findStepById(flow.steps, selectedNodeId);

  const [payloadText, setPayloadText] = useState(() =>
    JSON.stringify(flow.trigger.samplePayload, null, 2),
  );
  const [payloadError, setPayloadError] = useState<string | null>(null);
  const [copiedExpr, setCopiedExpr] = useState<string | null>(null);

  useEffect(() => {
    setPayloadText(JSON.stringify(flow.trigger.samplePayload, null, 2));
    setPayloadError(null);
  }, [flow.id, flow.trigger.samplePayload]);

  const availableExpressions = collectAvailableExpressions(
    flow,
    selectedStep?.id,
  );

  const handlePayloadEdit = (nextText: string) => {
    setPayloadText(nextText);
    try {
      const parsed = JSON.parse(nextText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setPayloadError('Trigger payload must be a JSON object.');
        return;
      }
      setPayloadError(null);
      onUpdateTrigger({
        ...flow.trigger,
        samplePayload: parsed as Record<string, unknown>,
      });
    } catch {
      setPayloadError('Invalid JSON syntax — fix before running.');
    }
  };

  const handleChipClick = (expr: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(expr).catch(() => {});
    }
    setCopiedExpr(expr);
    setTimeout(() => setCopiedExpr((cur) => (cur === expr ? null : cur)), 1400);
  };

  const selectedTrace = latestRun?.traces.find((t) => t.stepId === selectedNodeId) ?? null;

  return (
    <aside
      className="flex w-[364px] shrink-0 flex-col border-l"
      style={{
        backgroundColor: 'var(--ap-surface)',
        borderColor: 'var(--ap-border)',
      }}
    >
      {/* Inspector Header Tabs */}
      <div
        className="flex items-center border-b px-3 pt-2"
        style={{ borderColor: 'var(--ap-border)' }}
      >
        <button
          type="button"
          onClick={() => onChangeTab('config')}
          className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors"
          style={
            activeTab === 'config'
              ? { borderColor: 'var(--ap-violet)', color: 'var(--ap-violet)' }
              : { borderColor: 'transparent', color: 'var(--ap-text-muted)' }
          }
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Step Config</span>
        </button>
        <button
          type="button"
          onClick={() => onChangeTab('run')}
          className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 border-b-2 pb-2.5 text-xs font-semibold transition-colors"
          style={
            activeTab === 'run'
              ? { borderColor: 'var(--ap-violet)', color: 'var(--ap-violet)' }
              : { borderColor: 'transparent', color: 'var(--ap-text-muted)' }
          }
        >
          <Terminal className="h-3.5 w-3.5" />
          <span>Run Inspector</span>
          {latestRun && (
            <span
              className="rounded-full px-1.5 py-0.5 text-[10px]"
              style={{
                backgroundColor:
                  latestRun.status === 'succeeded'
                    ? 'var(--ap-success-soft)'
                    : latestRun.status === 'filtered'
                      ? 'var(--ap-warning-soft)'
                      : 'var(--ap-danger-soft)',
                color:
                  latestRun.status === 'succeeded'
                    ? 'var(--ap-success)'
                    : latestRun.status === 'filtered'
                      ? 'var(--ap-warning)'
                      : 'var(--ap-danger)',
              }}
            >
              {latestRun.durationMs}ms
            </span>
          )}
        </button>
      </div>

      {/* Tab Content */}
      <div className="ap-scrollbar flex-1 overflow-y-auto p-4">
        {activeTab === 'config' ? (
          isTriggerSelected ? (
            <div className="space-y-4">
              <div>
                <div
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--ap-violet)' }}
                >
                  Trigger Settings
                </div>
                <p className="mt-0.5 text-xs" style={{ color: 'var(--ap-text-muted)' }}>
                  Edit trigger metadata and the JSON test payload fed into local runs.
                </p>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                  Trigger Name
                </label>
                <input
                  type="text"
                  value={flow.trigger.name}
                  onChange={(e) =>
                    onUpdateTrigger({ ...flow.trigger, name: e.target.value })
                  }
                  className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--ap-violet)]"
                  style={{
                    backgroundColor: 'var(--ap-surface-subtle)',
                    borderColor: 'var(--ap-border)',
                  }}
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                  Trigger Type
                </label>
                <select
                  value={flow.trigger.kind}
                  onChange={(e) =>
                    onUpdateTrigger({
                      ...flow.trigger,
                      kind: e.target.value as FlowTrigger['kind'],
                    })
                  }
                  className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--ap-violet)]"
                  style={{
                    backgroundColor: 'var(--ap-surface-subtle)',
                    borderColor: 'var(--ap-border)',
                  }}
                >
                  <option value="webhook">Webhook (HTTP Event)</option>
                  <option value="schedule">Schedule (Cron)</option>
                  <option value="manual">Manual / Form Input</option>
                </select>
              </div>

              {flow.trigger.kind === 'webhook' && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Method
                    </label>
                    <select
                      value={flow.trigger.webhookMethod ?? 'POST'}
                      onChange={(e) =>
                        onUpdateTrigger({
                          ...flow.trigger,
                          webhookMethod: e.target.value as 'POST' | 'GET' | 'PUT',
                        })
                      }
                      className="mt-1 w-full rounded-lg border px-2 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      <option value="POST">POST</option>
                      <option value="PUT">PUT</option>
                      <option value="GET">GET</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Path
                    </label>
                    <input
                      type="text"
                      value={flow.trigger.webhookPath ?? '/webhooks/inbound'}
                      onChange={(e) =>
                        onUpdateTrigger({ ...flow.trigger, webhookPath: e.target.value })
                      }
                      className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                </div>
              )}

              {flow.trigger.kind === 'schedule' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Cron Expression
                    </label>
                    <input
                      type="text"
                      value={flow.trigger.cronExpression ?? '0 9 * * *'}
                      onChange={(e) =>
                        onUpdateTrigger({ ...flow.trigger, cronExpression: e.target.value })
                      }
                      className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Timezone
                    </label>
                    <input
                      type="text"
                      value={flow.trigger.timezone ?? 'UTC'}
                      onChange={(e) =>
                        onUpdateTrigger({ ...flow.trigger, timezone: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                    Sample Trigger Payload (JSON)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setPayloadText(JSON.stringify(flow.trigger.samplePayload, null, 2))
                    }
                    className="cursor-pointer text-[11px] font-medium"
                    style={{ color: 'var(--ap-violet)' }}
                  >
                    Format JSON
                  </button>
                </div>
                <textarea
                  rows={12}
                  value={payloadText}
                  onChange={(e) => handlePayloadEdit(e.target.value)}
                  className="ap-mono w-full rounded-lg border p-2.5 text-[11px] leading-relaxed outline-none focus:border-[var(--ap-violet)]"
                  style={{
                    backgroundColor: 'var(--ap-surface-subtle)',
                    borderColor: payloadError ? 'var(--ap-danger)' : 'var(--ap-border)',
                  }}
                />
                {payloadError && (
                  <div className="flex items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>{payloadError}</span>
                  </div>
                )}
              </div>
            </div>
          ) : selectedStep ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--ap-violet)' }}
                  >
                    {STEP_META[selectedStep.kind].label}
                  </span>
                  <div className="ap-mono text-[10px]" style={{ color: 'var(--ap-text-muted)' }}>
                    id: {selectedStep.id}
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                  Step Name
                </label>
                <input
                  type="text"
                  value={selectedStep.name}
                  onChange={(e) =>
                    onUpdateStep(selectedStep.id, (s) => ({ ...s, name: e.target.value }))
                  }
                  className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--ap-violet)]"
                  style={{
                    backgroundColor: 'var(--ap-surface-subtle)',
                    borderColor: 'var(--ap-border)',
                  }}
                />
              </div>

              {/* Expression Variable Chips */}
              <div
                className="rounded-lg border p-2.5"
                style={{
                  backgroundColor: 'var(--ap-surface-subtle)',
                  borderColor: 'var(--ap-border)',
                }}
              >
                <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ap-text-muted)' }}>
                  <span>Available Expressions (Click to Copy)</span>
                  {copiedExpr && (
                    <span style={{ color: 'var(--ap-violet)' }}>Copied!</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {availableExpressions.map((expr) => (
                    <button
                      key={expr}
                      type="button"
                      onClick={() => handleChipClick(expr)}
                      className="ap-mono cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition-colors hover:border-[var(--ap-violet)]"
                      style={{
                        backgroundColor: 'var(--ap-surface)',
                        borderColor: 'var(--ap-border)',
                        color: 'var(--ap-text-secondary)',
                      }}
                    >
                      {expr}
                    </button>
                  ))}
                </div>
              </div>

              {/* Transform Config */}
              {selectedStep.kind === 'transform' && selectedStep.transform && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Mapping Mode
                    </label>
                    <select
                      value={selectedStep.transform.mode}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          transform: {
                            ...s.transform!,
                            mode: e.target.value as 'pick' | 'merge',
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      <option value="pick">Pick mapped fields only</option>
                      <option value="merge">Merge onto previous step output</option>
                    </select>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                        Field Mappings
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStep(selectedStep.id, (s) => ({
                            ...s,
                            transform: {
                              ...s.transform!,
                              mappings: [
                                ...s.transform!.mappings,
                                { key: `field_${s.transform!.mappings.length + 1}`, value: '' },
                              ],
                            },
                          }))
                        }
                        className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold"
                        style={{ color: 'var(--ap-violet)' }}
                      >
                        <Plus className="h-3 w-3" /> Add Field
                      </button>
                    </div>
                    {selectedStep.transform.mappings.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-1.5">
                        <input
                          type="text"
                          value={row.key}
                          placeholder="key"
                          onChange={(e) =>
                            onUpdateStep(selectedStep.id, (s) => ({
                              ...s,
                              transform: {
                                ...s.transform!,
                                mappings: s.transform!.mappings.map((m, i) =>
                                  i === idx ? { ...m, key: e.target.value } : m,
                                ),
                              },
                            }))
                          }
                          className="ap-mono col-span-4 rounded-md border px-2 py-1 text-[11px] outline-none"
                          style={{
                            backgroundColor: 'var(--ap-surface-subtle)',
                            borderColor: 'var(--ap-border)',
                          }}
                        />
                        <input
                          type="text"
                          value={row.value}
                          placeholder="{{trigger.body.email}}"
                          onChange={(e) =>
                            onUpdateStep(selectedStep.id, (s) => ({
                              ...s,
                              transform: {
                                ...s.transform!,
                                mappings: s.transform!.mappings.map((m, i) =>
                                  i === idx ? { ...m, value: e.target.value } : m,
                                ),
                              },
                            }))
                          }
                          className="ap-mono col-span-7 rounded-md border px-2 py-1 text-[11px] outline-none"
                          style={{
                            backgroundColor: 'var(--ap-surface-subtle)',
                            borderColor: 'var(--ap-border)',
                          }}
                        />
                        <button
                          type="button"
                          aria-label="Remove mapping"
                          onClick={() =>
                            onUpdateStep(selectedStep.id, (s) => ({
                              ...s,
                              transform: {
                                ...s.transform!,
                                mappings: s.transform!.mappings.filter((_, i) => i !== idx),
                              },
                            }))
                          }
                          className="col-span-1 flex cursor-pointer items-center justify-center text-rose-500 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Code Config */}
              {selectedStep.kind === 'code' && selectedStep.code && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Deterministic Operation
                    </label>
                    <select
                      value={selectedStep.code.operation}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          code: {
                            ...s.code!,
                            operation: e.target.value as CodeOperation,
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      {CODE_OPS.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Input Expression
                    </label>
                    <input
                      type="text"
                      value={selectedStep.code.inputExpression}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          code: { ...s.code!, inputExpression: e.target.value },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                  {selectedStep.code.operation === 'custom_formula' && (
                    <div>
                      <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                        Formula (e.g. `input * 1.08`, `uppercase`, `wordCount`)
                      </label>
                      <input
                        type="text"
                        value={selectedStep.code.formula ?? ''}
                        onChange={(e) =>
                          onUpdateStep(selectedStep.id, (s) => ({
                            ...s,
                            code: { ...s.code!, formula: e.target.value },
                          }))
                        }
                        className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--ap-surface-subtle)',
                          borderColor: 'var(--ap-border)',
                        }}
                      />
                    </div>
                  )}
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Primary Output Key
                    </label>
                    <input
                      type="text"
                      value={selectedStep.code.outputKey ?? 'result'}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          code: { ...s.code!, outputKey: e.target.value },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Filter & Branch Conditions Config */}
              {((selectedStep.kind === 'filter' && selectedStep.filter) ||
                (selectedStep.kind === 'branch' && selectedStep.branch)) && (
                <div className="space-y-3">
                  {selectedStep.kind === 'branch' && selectedStep.branch && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                          True Path Label
                        </label>
                        <input
                          type="text"
                          value={selectedStep.branch.trueLabel}
                          onChange={(e) =>
                            onUpdateStep(selectedStep.id, (s) => ({
                              ...s,
                              branch: { ...s.branch!, trueLabel: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border px-2 py-1.5 text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--ap-surface-subtle)',
                            borderColor: 'var(--ap-border)',
                          }}
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                          False Path Label
                        </label>
                        <input
                          type="text"
                          value={selectedStep.branch.falseLabel}
                          onChange={(e) =>
                            onUpdateStep(selectedStep.id, (s) => ({
                              ...s,
                              branch: { ...s.branch!, falseLabel: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border px-2 py-1.5 text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--ap-surface-subtle)',
                            borderColor: 'var(--ap-border)',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {(() => {
                    const isBranch = selectedStep.kind === 'branch';
                    const matchMode = isBranch
                      ? selectedStep.branch!.matchMode
                      : selectedStep.filter!.matchMode;
                    const conditions = isBranch
                      ? selectedStep.branch!.conditions
                      : selectedStep.filter!.conditions;

                    const updateGroup = (
                      nextMode: 'all' | 'any',
                      nextConds: readonly FlowCondition[],
                    ) => {
                      onUpdateStep(selectedStep.id, (s) =>
                        isBranch
                          ? {
                              ...s,
                              branch: {
                                ...s.branch!,
                                matchMode: nextMode,
                                conditions: nextConds,
                              },
                            }
                          : {
                              ...s,
                              filter: {
                                matchMode: nextMode,
                                conditions: nextConds,
                              },
                            },
                      );
                    };

                    return (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <select
                            value={matchMode}
                            onChange={(e) =>
                              updateGroup(e.target.value as 'all' | 'any', conditions)
                            }
                            className="rounded-md border px-2 py-1 text-[11px] font-medium outline-none"
                            style={{
                              backgroundColor: 'var(--ap-surface-subtle)',
                              borderColor: 'var(--ap-border)',
                            }}
                          >
                            <option value="all">Match ALL conditions (AND)</option>
                            <option value="any">Match ANY condition (OR)</option>
                          </select>

                          <button
                            type="button"
                            onClick={() =>
                              updateGroup(matchMode, [
                                ...conditions,
                                {
                                  id: createId('cond'),
                                  left: '{{trigger.body.priority}}',
                                  operator: 'equals',
                                  right: 'high',
                                },
                              ])
                            }
                            className="flex cursor-pointer items-center gap-1 text-[11px] font-semibold"
                            style={{ color: 'var(--ap-violet)' }}
                          >
                            <Plus className="h-3 w-3" /> Condition
                          </button>
                        </div>

                        {conditions.map((cond) => (
                          <div
                            key={cond.id}
                            className="space-y-1.5 rounded-lg border p-2.5"
                            style={{
                              backgroundColor: 'var(--ap-surface-subtle)',
                              borderColor: 'var(--ap-border)',
                            }}
                          >
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={cond.left}
                                placeholder="{{trigger.body.field}}"
                                onChange={(e) =>
                                  updateGroup(
                                    matchMode,
                                    conditions.map((c) =>
                                      c.id === cond.id ? { ...c, left: e.target.value } : c,
                                    ),
                                  )
                                }
                                className="ap-mono flex-1 rounded-md border px-2 py-1 text-[11px] outline-none"
                                style={{
                                  backgroundColor: 'var(--ap-surface)',
                                  borderColor: 'var(--ap-border)',
                                }}
                              />
                              <button
                                type="button"
                                aria-label="Remove condition"
                                onClick={() =>
                                  updateGroup(
                                    matchMode,
                                    conditions.filter((c) => c.id !== cond.id),
                                  )
                                }
                                className="cursor-pointer p-1 text-rose-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <select
                                value={cond.operator}
                                onChange={(e) =>
                                  updateGroup(
                                    matchMode,
                                    conditions.map((c) =>
                                      c.id === cond.id
                                        ? {
                                            ...c,
                                            operator: e.target.value as ConditionOperator,
                                          }
                                        : c,
                                    ),
                                  )
                                }
                                className="rounded-md border px-2 py-1 text-[11px] outline-none"
                                style={{
                                  backgroundColor: 'var(--ap-surface)',
                                  borderColor: 'var(--ap-border)',
                                }}
                              >
                                {OPERATORS.map((op) => (
                                  <option key={op.value} value={op.value}>
                                    {op.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={cond.right}
                                disabled={
                                  cond.operator === 'exists' || cond.operator === 'is_empty'
                                }
                                placeholder="value"
                                onChange={(e) =>
                                  updateGroup(
                                    matchMode,
                                    conditions.map((c) =>
                                      c.id === cond.id ? { ...c, right: e.target.value } : c,
                                    ),
                                  )
                                }
                                className="ap-mono rounded-md border px-2 py-1 text-[11px] outline-none disabled:opacity-40"
                                style={{
                                  backgroundColor: 'var(--ap-surface)',
                                  borderColor: 'var(--ap-border)',
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* HTTP Config */}
              {selectedStep.kind === 'http' && selectedStep.http && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                        Method
                      </label>
                      <select
                        value={selectedStep.http.method}
                        onChange={(e) =>
                          onUpdateStep(selectedStep.id, (s) => ({
                            ...s,
                            http: {
                              ...s.http!,
                              method: e.target.value as NonNullable<FlowStep['http']>['method'],
                            },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border px-2 py-1.5 text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--ap-surface-subtle)',
                          borderColor: 'var(--ap-border)',
                        }}
                      >
                        {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const).map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                        Simulated Status Code
                      </label>
                      <input
                        type="number"
                        value={selectedStep.http.mockStatus}
                        onChange={(e) =>
                          onUpdateStep(selectedStep.id, (s) => ({
                            ...s,
                            http: { ...s.http!, mockStatus: Number(e.target.value) || 200 },
                          }))
                        }
                        className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--ap-surface-subtle)',
                          borderColor: 'var(--ap-border)',
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      URL Template
                    </label>
                    <input
                      type="text"
                      value={selectedStep.http.url}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          http: { ...s.http!, url: e.target.value },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      JSON Body Template
                    </label>
                    <textarea
                      rows={5}
                      value={selectedStep.http.bodyTemplate}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          http: { ...s.http!, bodyTemplate: e.target.value },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border p-2 text-[11px] outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Simulated Mock Response JSON
                    </label>
                    <textarea
                      rows={3}
                      value={selectedStep.http.mockResponseJson}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          http: { ...s.http!, mockResponseJson: e.target.value },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border p-2 text-[11px] outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* AI Prompt Config */}
              {selectedStep.kind === 'ai_prompt' && selectedStep.aiPrompt && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Prompt Template
                    </label>
                    <textarea
                      rows={6}
                      value={selectedStep.aiPrompt.promptTemplate}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          aiPrompt: { ...s.aiPrompt!, promptTemplate: e.target.value },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border p-2 text-[11px] outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Output Format
                    </label>
                    <select
                      value={selectedStep.aiPrompt.outputFormat}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          aiPrompt: {
                            ...s.aiPrompt!,
                            outputFormat: e.target.value as 'text' | 'json',
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      <option value="text">Text Summary</option>
                      <option value="json">Structured JSON</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Delay Config */}
              {selectedStep.kind === 'delay' && selectedStep.delay && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Duration
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={selectedStep.delay.amount}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          delay: { ...s.delay!, amount: Math.max(0, Number(e.target.value) || 0) },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Unit
                    </label>
                    <select
                      value={selectedStep.delay.unit}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          delay: {
                            ...s.delay!,
                            unit: e.target.value as 'ms' | 's' | 'm' | 'h',
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      <option value="ms">Milliseconds</option>
                      <option value="s">Seconds</option>
                      <option value="m">Minutes</option>
                      <option value="h">Hours</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Output Config */}
              {selectedStep.kind === 'output' && selectedStep.output && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Destination Channel
                    </label>
                    <select
                      value={selectedStep.output.channel}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          output: {
                            ...s.output!,
                            channel: e.target.value as OutputStepConfig['channel'],
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      {OUTPUT_CHANNELS.map((ch) => (
                        <option key={ch} value={ch}>
                          {ch}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Target / Channel Handle
                    </label>
                    <input
                      type="text"
                      value={selectedStep.output.target}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          output: { ...s.output!, target: e.target.value },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold" style={{ color: 'var(--ap-text-secondary)' }}>
                      Message Template
                    </label>
                    <textarea
                      rows={4}
                      value={selectedStep.output.messageTemplate}
                      onChange={(e) =>
                        onUpdateStep(selectedStep.id, (s) => ({
                          ...s,
                          output: { ...s.output!, messageTemplate: e.target.value },
                        }))
                      }
                      className="ap-mono mt-1 w-full rounded-lg border p-2 text-[11px] outline-none"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-10 text-center text-xs" style={{ color: 'var(--ap-text-muted)' }}>
              Click any Trigger or Step on the canvas to configure it.
            </div>
          )
        ) : latestRun ? (
          <div className="space-y-4">
            <div
              className="rounded-xl border p-3"
              style={{
                backgroundColor: 'var(--ap-surface-subtle)',
                borderColor: 'var(--ap-border)',
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">Latest Simulation Run</span>
                <TraceBadge
                  status={
                    latestRun.status === 'succeeded'
                      ? 'succeeded'
                      : latestRun.status === 'filtered'
                        ? 'filtered'
                        : 'failed'
                  }
                />
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center text-[11px]">
                <div className="rounded-lg border p-1.5" style={{ backgroundColor: 'var(--ap-surface)', borderColor: 'var(--ap-border)' }}>
                  <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {latestRun.stepsPassed}
                  </div>
                  <div style={{ color: 'var(--ap-text-muted)' }}>Passed</div>
                </div>
                <div className="rounded-lg border p-1.5" style={{ backgroundColor: 'var(--ap-surface)', borderColor: 'var(--ap-border)' }}>
                  <div className="font-semibold text-slate-600 dark:text-slate-300">
                    {latestRun.stepsSkipped}
                  </div>
                  <div style={{ color: 'var(--ap-text-muted)' }}>Skipped</div>
                </div>
                <div className="rounded-lg border p-1.5" style={{ backgroundColor: 'var(--ap-surface)', borderColor: 'var(--ap-border)' }}>
                  <div className="font-semibold">{latestRun.durationMs}ms</div>
                  <div style={{ color: 'var(--ap-text-muted)' }}>Total</div>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ap-text-muted)' }}>
                Step-by-Step Trace
              </div>
              {latestRun.traces.map((trace) => {
                const isSelected = trace.stepId === selectedNodeId;
                return (
                  <button
                    key={trace.stepId}
                    type="button"
                    onClick={() => onSelectNode(trace.stepId)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-lg border px-2.5 py-2 text-left text-xs transition-colors"
                    style={{
                      backgroundColor: isSelected
                        ? 'var(--ap-violet-soft)'
                        : 'var(--ap-surface)',
                      borderColor: isSelected
                        ? 'var(--ap-violet-border)'
                        : 'var(--ap-border)',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{trace.stepName}</div>
                      <div className="ap-mono text-[10px]" style={{ color: 'var(--ap-text-muted)' }}>
                        {trace.kind} · {trace.durationMs}ms
                        {trace.branchTaken ? ` · → ${trace.branchTaken.toUpperCase()}` : ''}
                      </div>
                    </div>
                    <TraceBadge status={trace.status} />
                  </button>
                );
              })}
            </div>

            {selectedTrace && (
              <div className="space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--ap-border)' }}>
                <div className="text-xs font-semibold">
                  Selected Step Payload: {selectedTrace.stepName}
                </div>
                {selectedTrace.warnings.length > 0 && (
                  <div className="rounded-lg bg-amber-500/12 p-2 text-[11px] text-amber-700 dark:text-amber-300">
                    {selectedTrace.warnings.join('; ')}
                  </div>
                )}
                {selectedTrace.error && (
                  <div className="rounded-lg bg-rose-500/12 p-2 text-[11px] text-rose-700 dark:text-rose-300">
                    {selectedTrace.error}
                  </div>
                )}
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ap-text-muted)' }}>
                    Structured Input JSON
                  </div>
                  <pre
                    className="ap-mono ap-scrollbar max-h-40 overflow-auto rounded-lg border p-2.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--ap-surface-subtle)',
                      borderColor: 'var(--ap-border)',
                    }}
                  >
                    {JSON.stringify(selectedTrace.input, null, 2)}
                  </pre>
                </div>
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ap-text-muted)' }}>
                    Structured Output JSON
                  </div>
                  <pre
                    className="ap-mono ap-scrollbar max-h-56 overflow-auto rounded-lg border p-2.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--ap-surface-subtle)',
                      borderColor: 'var(--ap-border)',
                    }}
                  >
                    {JSON.stringify(selectedTrace.output, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-12 text-center">
            <Terminal className="mx-auto h-8 w-8 opacity-40" />
            <p className="mt-2 text-xs font-medium">No simulation runs yet</p>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--ap-text-muted)' }}>
              Click <strong>Run Flow</strong> to inspect live expression interpolation, branch routing, and per-step JSON output.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
