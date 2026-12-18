import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bug,
  CheckCircle2,
  Loader2,
  PlayCircle,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { countFlowSteps } from '@/flow/engine';
import type { AutomationFlow, FlowRunRecord } from '@/flow/types';
import {
  SLOT_FLOW_ARCHITECT,
  streamFlowArchitectTurn,
} from '@/lib/nimi-adapter';
import {
  EXTRA_ARCHITECT_PROMPTS,
  SAMPLE_ARCHITECT_PROMPT,
  buildFlowDebuggerMessages,
  buildFlowGeneratorMessages,
  parseDebugReview,
  parseGeneratedFlow,
  type ParsedDebugReview,
} from '@/lib/nimi-architect';
import { STEP_META, getTriggerMeta } from './stepMeta';

export type ArchitectMode = 'generate' | 'debug';

interface AiArchitectDrawerProps {
  readonly open: boolean;
  readonly initialMode: ArchitectMode;
  readonly activeFlow: AutomationFlow;
  readonly latestRun: FlowRunRecord | null;
  readonly abortSignalCounter: number;
  readonly onClose: () => void;
  readonly onCreateFlow: (flow: AutomationFlow) => void;
}

export function AiArchitectDrawer({
  open,
  initialMode,
  activeFlow,
  latestRun,
  abortSignalCounter,
  onClose,
  onCreateFlow,
}: AiArchitectDrawerProps) {
  const [mode, setMode] = useState<ArchitectMode>(initialMode);
  const [prompt, setPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [rawResponse, setRawResponse] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedFlow, setGeneratedFlow] = useState<AutomationFlow | null>(null);
  const [debugReview, setDebugReview] = useState<ParsedDebugReview | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
    }
  }, [open, initialMode]);

  // Abort any in-flight AI stream if Nimi scope is lost (transient disconnect or sign-out).
  useEffect(() => {
    if (abortSignalCounter > 0) {
      abortRef.current?.abort();
      abortRef.current = null;
      setStreaming(false);
    }
  }, [abortSignalCounter]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const cancelActiveStream = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const handleGenerateWorkflow = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || streaming) return;

    cancelActiveStream();
    const controller = new AbortController();
    abortRef.current = controller;

    setStreaming(true);
    setErrorMsg(null);
    setGeneratedFlow(null);
    setRawResponse('');

    const result = await streamFlowArchitectTurn({
      feature: 'AI Flow Architect — Generate Workflow',
      messages: buildFlowGeneratorMessages(trimmed),
      signal: controller.signal,
      onDelta: (_chunk, fullText) => {
        setRawResponse(fullText);
      },
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setStreaming(false);

    if (result.status === 'connection-required' || result.status === 'canceled') {
      // Nimi Center handles connection / slot setup cleanly without fake error toasts.
      return;
    }

    if (result.status === 'failed') {
      setErrorMsg(result.message);
      return;
    }

    const parsed = parseGeneratedFlow(result.text);
    if (!parsed.ok) {
      setErrorMsg(parsed.error);
      return;
    }

    setGeneratedFlow(parsed.flow);
  };

  const handleDebugActiveFlow = async () => {
    if (streaming) return;

    cancelActiveStream();
    const controller = new AbortController();
    abortRef.current = controller;

    setStreaming(true);
    setErrorMsg(null);
    setDebugReview(null);
    setRawResponse('');

    const result = await streamFlowArchitectTurn({
      feature: 'AI Flow Architect — Debug & Optimize Flow',
      messages: buildFlowDebuggerMessages(activeFlow, latestRun),
      signal: controller.signal,
      onDelta: (_chunk, fullText) => {
        setRawResponse(fullText);
      },
    });

    if (abortRef.current === controller) {
      abortRef.current = null;
    }
    setStreaming(false);

    if (result.status === 'connection-required' || result.status === 'canceled') {
      return;
    }

    if (result.status === 'failed') {
      setErrorMsg(result.message);
      return;
    }

    setDebugReview(parseDebugReview(result.text));
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/35 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        data-testid="ap-ai-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="AI Flow Architect"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[480px] flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--ap-surface)',
          borderColor: 'var(--ap-border)',
        }}
      >
        {/* Drawer Header with exclusive `<nimi-model-pill>` */}
        <div
          className="flex items-center justify-between gap-2 border-b px-5 py-4"
          style={{ borderColor: 'var(--ap-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg border"
              style={{
                backgroundColor: 'var(--ap-violet-soft)',
                borderColor: 'var(--ap-violet-border)',
                color: 'var(--ap-violet)',
              }}
            >
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">AI Flow Architect</h2>
              <p className="text-[11px]" style={{ color: 'var(--ap-text-muted)' }}>
                Design runnable workflows or debug active flows
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <nimi-model-pill slot-id={SLOT_FLOW_ARCHITECT}></nimi-model-pill>
            <button
              type="button"
              aria-label="Close AI Flow Architect"
              onClick={onClose}
              className="cursor-pointer rounded-lg p-1.5 transition-colors hover:bg-black/5 dark:hover:bg-white/10"
              style={{ color: 'var(--ap-text-muted)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mode Switcher */}
        <div
          className="flex gap-2 border-b px-5 py-2.5"
          style={{
            backgroundColor: 'var(--ap-surface-subtle)',
            borderColor: 'var(--ap-border)',
          }}
        >
          <button
            type="button"
            onClick={() => {
              setMode('generate');
              setErrorMsg(null);
            }}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors"
            style={
              mode === 'generate'
                ? {
                    backgroundColor: 'var(--ap-surface)',
                    color: 'var(--ap-violet)',
                    boxShadow: 'var(--ap-shadow-card)',
                  }
                : { color: 'var(--ap-text-secondary)' }
            }
          >
            <Wand2 className="h-3.5 w-3.5" />
            <span>Generate Workflow</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('debug');
              setErrorMsg(null);
            }}
            className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors"
            style={
              mode === 'debug'
                ? {
                    backgroundColor: 'var(--ap-surface)',
                    color: 'var(--ap-violet)',
                    boxShadow: 'var(--ap-shadow-card)',
                  }
                : { color: 'var(--ap-text-secondary)' }
            }
          >
            <Bug className="h-3.5 w-3.5" />
            <span>Debug & Optimize</span>
          </button>
        </div>

        {/* Drawer Body */}
        <div className="ap-scrollbar flex-1 space-y-4 overflow-y-auto p-5">
          {/* In-product AI disclosure notice */}
          <div
            className="rounded-lg border px-3 py-2 text-[11px] leading-relaxed"
            style={{
              backgroundColor: 'var(--ap-surface-subtle)',
              borderColor: 'var(--ap-border)',
              color: 'var(--ap-text-secondary)',
            }}
          >
            <strong>AI-generated output:</strong> Workflows and optimization suggestions are generated by your selected Nimi model. Review conditions, expressions, and payloads before exporting or deploying.
          </div>

          {mode === 'generate' ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="ap-ai-input"
                    className="text-xs font-semibold"
                  >
                    Describe your automation goal
                  </label>
                  <button
                    type="button"
                    data-testid="ap-ai-sample-btn"
                    onClick={() => {
                      setPrompt(SAMPLE_ARCHITECT_PROMPT);
                      setErrorMsg(null);
                    }}
                    className="cursor-pointer rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors"
                    style={{
                      backgroundColor: 'var(--ap-violet-soft)',
                      color: 'var(--ap-violet)',
                    }}
                  >
                    Try Sample Goal
                  </button>
                </div>

                <textarea
                  id="ap-ai-input"
                  data-testid="ap-ai-input"
                  rows={4}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g. When a support ticket arrives via webhook, classify urgency, filter high priority, format a Slack alert, and log to CRM"
                  className="w-full rounded-xl border p-3 text-xs leading-relaxed outline-none focus:border-[var(--ap-violet)]"
                  style={{
                    backgroundColor: 'var(--ap-surface-subtle)',
                    borderColor: 'var(--ap-border)',
                  }}
                />

                <div className="flex flex-wrap gap-1.5">
                  {EXTRA_ARCHITECT_PROMPTS.map((example) => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => setPrompt(example)}
                      className="cursor-pointer truncate rounded-full border px-2.5 py-1 text-[10px] transition-colors hover:border-[var(--ap-violet)]"
                      style={{
                        backgroundColor: 'var(--ap-surface)',
                        borderColor: 'var(--ap-border)',
                        color: 'var(--ap-text-secondary)',
                        maxWidth: '100%',
                      }}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="ap-ai-generate-btn"
                  disabled={!prompt.trim() || streaming}
                  onClick={() => void handleGenerateWorkflow()}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ backgroundColor: 'var(--ap-violet)' }}
                >
                  {streaming ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Generating Workflow...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>Generate Executable Workflow</span>
                    </>
                  )}
                </button>
                {streaming && (
                  <button
                    type="button"
                    onClick={cancelActiveStream}
                    className="cursor-pointer rounded-xl border px-3 py-2.5 text-xs font-medium"
                    style={{ borderColor: 'var(--ap-border)' }}
                  >
                    Stop
                  </button>
                )}
              </div>

              {errorMsg && (
                <div
                  data-testid="ap-ai-error"
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {streaming && rawResponse && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium" style={{ color: 'var(--ap-text-muted)' }}>
                    Streaming model output...
                  </div>
                  <pre
                    className="ap-mono ap-scrollbar max-h-44 overflow-auto rounded-xl border p-3 text-[11px]"
                    style={{
                      backgroundColor: 'var(--ap-surface-subtle)',
                      borderColor: 'var(--ap-border)',
                    }}
                  >
                    {rawResponse}
                  </pre>
                </div>
              )}

              {generatedFlow && (
                <div
                  className="space-y-3 rounded-2xl border p-4"
                  style={{
                    backgroundColor: 'var(--ap-violet-soft)',
                    borderColor: 'var(--ap-violet-border)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Valid Executable Workflow Ready
                      </div>
                      <h3 className="mt-1 text-sm font-bold">{generatedFlow.name}</h3>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--ap-text-secondary)' }}>
                        {generatedFlow.description}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div
                      className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                      style={{
                        backgroundColor: 'var(--ap-surface)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: 'var(--ap-violet-soft)',
                          color: 'var(--ap-violet)',
                        }}
                      >
                        {getTriggerMeta(generatedFlow.trigger.kind).badge}
                      </span>
                      <span className="truncate font-semibold">
                        {generatedFlow.trigger.name}
                      </span>
                    </div>
                    {generatedFlow.steps.map((step, idx) => {
                      const meta = STEP_META[step.kind];
                      return (
                        <div
                          key={step.id}
                          className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs"
                          style={{
                            backgroundColor: 'var(--ap-surface)',
                            borderColor: 'var(--ap-border)',
                          }}
                        >
                          <span className="truncate font-medium">
                            {idx + 1}. {step.name}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${meta.bgClass} ${meta.textClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    data-testid="ap-ai-create-btn"
                    onClick={() => {
                      onCreateFlow(generatedFlow);
                      setGeneratedFlow(null);
                      setPrompt('');
                      onClose();
                    }}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-95"
                    style={{ backgroundColor: 'var(--ap-violet)' }}
                  >
                    <PlayCircle className="h-4 w-4" />
                    <span>
                      Create & Open Flow ({countFlowSteps(generatedFlow.steps)} steps)
                    </span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div
                className="rounded-xl border p-3.5"
                style={{
                  backgroundColor: 'var(--ap-surface-subtle)',
                  borderColor: 'var(--ap-border)',
                }}
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ap-text-muted)' }}>
                  Active Flow Under Review
                </div>
                <div className="mt-1 text-sm font-semibold">{activeFlow.name}</div>
                <div className="mt-1 text-xs" style={{ color: 'var(--ap-text-secondary)' }}>
                  {countFlowSteps(activeFlow.steps)} steps ·{' '}
                  {latestRun
                    ? `Last run: ${latestRun.status} (${latestRun.durationMs}ms)`
                    : 'No simulation run yet'}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => void handleDebugActiveFlow()}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-white transition-opacity disabled:opacity-50"
                  style={{ backgroundColor: 'var(--ap-violet)' }}
                >
                  {streaming ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Auditing Flow...</span>
                    </>
                  ) : (
                    <>
                      <Bug className="h-4 w-4" />
                      <span>Audit Active Flow & Run Trace</span>
                    </>
                  )}
                </button>
                {streaming && (
                  <button
                    type="button"
                    onClick={cancelActiveStream}
                    className="cursor-pointer rounded-xl border px-3 py-2.5 text-xs font-medium"
                    style={{ borderColor: 'var(--ap-border)' }}
                  >
                    Stop
                  </button>
                )}
              </div>

              {errorMsg && (
                <div
                  data-testid="ap-ai-error"
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {streaming && rawResponse && (
                <pre
                  className="ap-mono ap-scrollbar max-h-44 overflow-auto rounded-xl border p-3 text-[11px]"
                  style={{
                    backgroundColor: 'var(--ap-surface-subtle)',
                    borderColor: 'var(--ap-border)',
                  }}
                >
                  {rawResponse}
                </pre>
              )}

              {debugReview && (
                <div className="space-y-3">
                  {debugReview.summary && (
                    <div
                      className="rounded-xl border p-3 text-xs leading-relaxed"
                      style={{
                        backgroundColor: 'var(--ap-surface-subtle)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      {debugReview.summary}
                    </div>
                  )}

                  {debugReview.findings.map((finding, idx) => (
                    <div
                      key={`${finding.title}-${idx}`}
                      className="rounded-xl border p-3.5"
                      style={{
                        backgroundColor: 'var(--ap-surface)',
                        borderColor: 'var(--ap-border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">{finding.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            finding.severity === 'high'
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                              : finding.severity === 'medium'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                          }`}
                        >
                          {finding.category}
                        </span>
                      </div>
                      <p
                        className="mt-1.5 text-xs leading-relaxed"
                        style={{ color: 'var(--ap-text-secondary)' }}
                      >
                        {finding.detail}
                      </p>
                      {finding.suggestion && (
                        <div
                          className="mt-2 rounded-lg px-2.5 py-1.5 text-[11px]"
                          style={{
                            backgroundColor: 'var(--ap-surface-subtle)',
                            color: 'var(--ap-text)',
                          }}
                        >
                          <strong>Fix:</strong> {finding.suggestion}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
