import { useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles, Square, Wand2, X } from 'lucide-react';
import type {
  ActivepiecesFlow,
  ActivepiecesFlowRun,
  ActivepiecesLiveSnapshot,
} from '../activepieces/types';
import { SLOT_FLOW_ARCHITECT } from '../nimi/runtime';
import {
  DEBUGGER_QUICK_PROMPTS,
  streamWorkflowDebug,
  WORKFLOW_DEBUGGER_SAFETY_NOTICE,
} from '../nimi/workflow-debugger';

interface AiDebuggerDrawerProps {
  readonly snapshot: ActivepiecesLiveSnapshot | null;
  readonly selectedFlow: ActivepiecesFlow | null;
  readonly selectedRun: ActivepiecesFlowRun | null;
  readonly serverOrigin: string | null;
  readonly onClose: () => void;
}

export function AiDebuggerDrawer({
  snapshot,
  selectedFlow,
  selectedRun,
  serverOrigin,
  onClose,
}: AiDebuggerDrawerProps) {
  const [prompt, setPrompt] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [output, setOutput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const handleRun = async (overridePrompt?: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setStreaming(true);
    setError(null);
    setOutput('');

    const res = await streamWorkflowDebug({
      prompt: (overridePrompt ?? prompt).trim() || DEBUGGER_QUICK_PROMPTS[0].prompt,
      snapshot,
      selectedFlow,
      selectedRun,
      serverOrigin,
      signal: controller.signal,
      onDelta: (_chunk, fullText) => setOutput(fullText),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setStreaming(false);

    if (res.status === 'completed') setOutput(res.text);
    else if (res.status === 'failed') setError(res.message);
  };

  return (
    <aside
      aria-label="AI Workflow Debugger"
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-600 dark:text-violet-400" />
            <h2 className="text-sm font-bold">AI Workflow Debugger</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Analyzes live Activepieces flows and run failure traces on demand.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI Workflow Debugger"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-slate-950/60">
        <span className="text-[11px] font-medium text-slate-500">Model</span>
        <nimi-model-pill slot-id={SLOT_FLOW_ARCHITECT}></nimi-model-pill>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
          {WORKFLOW_DEBUGGER_SAFETY_NOTICE}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {DEBUGGER_QUICK_PROMPTS.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={streaming}
              onClick={() => {
                setPrompt(item.prompt);
                void handleRun(item.prompt);
              }}
              className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium hover:bg-violet-500/10 disabled:opacity-50 dark:border-slate-700"
            >
              {item.label}
            </button>
          ))}
        </div>

        <textarea
          rows={4}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ask about a failed step, webhook timeout, or flow architecture…"
          className="w-full rounded-2xl border border-slate-300 bg-slate-50 p-3 text-xs outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950"
        />

        <div className="flex gap-2">
          <button
            type="button"
            disabled={streaming}
            onClick={() => void handleRun()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
          >
            {streaming ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
            <span>{streaming ? 'Analyzing…' : 'Analyze Workflow'}</span>
          </button>
          {streaming && (
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setStreaming(false);
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold dark:border-slate-700"
            >
              <Square className="h-3 w-3" />
              <span>Stop</span>
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {output && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed whitespace-pre-wrap dark:border-slate-800 dark:bg-slate-950">
            {output}
          </div>
        )}
      </div>
    </aside>
  );
}
