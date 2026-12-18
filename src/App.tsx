import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Upload, X } from 'lucide-react';
import {
  AiArchitectDrawer,
  type ArchitectMode,
} from '@/components/AiArchitectDrawer';
import { FlowBuilderView } from '@/components/FlowBuilderView';
import { FlowsListRail } from '@/components/FlowsListRail';
import { RunsHistoryView } from '@/components/RunsHistoryView';
import { StepInspectorPanel } from '@/components/StepInspectorPanel';
import { TemplatesView } from '@/components/TemplatesView';
import { TopStudioBar, type StudioTab } from '@/components/TopStudioBar';
import {
  cloneFlowWithNewIds,
  createDefaultStep,
  createId,
  deleteStepFromFlow,
  exportFlowToJson,
  importFlowFromJson,
  insertStepInFlow,
  moveStepInSequence,
  runFlowLocally,
  updateStepInFlow,
  type InsertLocation,
} from '@/flow/engine';
import {
  loadStoredFlows,
  loadStoredRuns,
  saveStoredFlows,
  saveStoredRuns,
} from '@/flow/storage';
import { instantiateTemplate } from '@/flow/templates';
import type {
  AutomationFlow,
  FlowRunRecord,
  FlowStep,
  FlowTemplate,
  FlowTrigger,
  StepKind,
} from '@/flow/types';
import { attachPassiveNimiLifecycle } from '@/lib/nimi-adapter';
import { attachActivepiecesIntegrationProvider } from '@/lib/nimi-integrations';

export function App() {
  const [flows, setFlows] = useState<readonly AutomationFlow[]>(() => loadStoredFlows());
  const [runs, setRuns] = useState<readonly FlowRunRecord[]>(() =>
    loadStoredRuns(loadStoredFlows()),
  );
  const [activeTab, setActiveTab] = useState<StudioTab>('flows');
  const [activeFlowId, setActiveFlowId] = useState<string>(() => {
    const initial = loadStoredFlows();
    return initial[0]?.id ?? '';
  });
  const [selectedNodeId, setSelectedNodeId] = useState<string>(() => {
    const initial = loadStoredFlows();
    return initial[0]?.trigger.id ?? '';
  });
  const [inspectorTab, setInspectorTab] = useState<'config' | 'run'>('config');

  // On-demand AI Flow Architect drawer state
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiDrawerMode, setAiDrawerMode] = useState<ArchitectMode>('generate');
  const [abortSignalCounter, setAbortSignalCounter] = useState(0);

  // Portable JSON Import dialog state
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const flowsRef = useRef(flows);
  const runsRef = useRef(runs);
  flowsRef.current = flows;
  runsRef.current = runs;

  useEffect(() => {
    saveStoredFlows(flows);
  }, [flows]);

  useEffect(() => {
    saveStoredRuns(runs);
  }, [runs]);

  // Passive Nimi lifecycle & cross-app integration provider (`io.github.nimiplatform.activepieces.flows.v1`).
  // Never calls `requireNimiRuntime` on mount and never clears local flows/runs on transient disconnect.
  useEffect(() => {
    const detachLifecycle = attachPassiveNimiLifecycle({
      onAbortInFlightWork: () => {
        setAbortSignalCounter((c) => c + 1);
      },
    });

    const detachIntegration = attachActivepiecesIntegrationProvider({
      reader: {
        readFlows: () => flowsRef.current,
        readRuns: () => runsRef.current,
      },
    });

    return () => {
      detachLifecycle();
      detachIntegration();
    };
  }, []);

  const activeFlow = useMemo(
    () => flows.find((f) => f.id === activeFlowId) ?? flows[0],
    [flows, activeFlowId],
  );

  const latestRunForActiveFlow = useMemo(
    () => (activeFlow ? runs.find((r) => r.flowId === activeFlow.id) ?? null : null),
    [runs, activeFlow],
  );

  const mutateActiveFlow = useCallback(
    (updater: (flow: AutomationFlow) => AutomationFlow) => {
      if (!activeFlow) return;
      const now = new Date().toISOString();
      setFlows((prev) =>
        prev.map((f) =>
          f.id === activeFlow.id ? { ...updater(f), updatedAt: now } : f,
        ),
      );
    },
    [activeFlow],
  );

  const handleSelectFlow = (flowId: string) => {
    const target = flows.find((f) => f.id === flowId);
    if (!target) return;
    setActiveFlowId(target.id);
    setSelectedNodeId(target.trigger.id);
    setActiveTab('flows');
  };

  const handleCreateBlankFlow = () => {
    const now = new Date().toISOString();
    const blank: AutomationFlow = {
      id: createId('flow'),
      name: `Untitled Flow ${flows.length + 1}`,
      description: 'New local automation workflow',
      enabled: true,
      category: 'Custom',
      createdAt: now,
      updatedAt: now,
      trigger: {
        id: 'trigger_webhook',
        name: 'Catch Webhook',
        kind: 'webhook',
        webhookMethod: 'POST',
        webhookPath: '/webhooks/custom',
        samplePayload: {
          body: {
            email: 'alex@acme-corp.io',
            priority: 'high',
            message: 'New workflow event received',
          },
        },
      },
      steps: [
        createDefaultStep('transform'),
        createDefaultStep('output'),
      ],
    };
    setFlows((prev) => [blank, ...prev]);
    setActiveFlowId(blank.id);
    setSelectedNodeId(blank.trigger.id);
    setInspectorTab('config');
    setActiveTab('flows');
  };

  const handleToggleEnabled = (flowId: string) => {
    const now = new Date().toISOString();
    setFlows((prev) =>
      prev.map((f) =>
        f.id === flowId ? { ...f, enabled: !f.enabled, updatedAt: now } : f,
      ),
    );
  };

  const handleDuplicateFlow = (flowId: string) => {
    const target = flows.find((f) => f.id === flowId);
    if (!target) return;
    const copy = cloneFlowWithNewIds(target);
    setFlows((prev) => [copy, ...prev]);
    setActiveFlowId(copy.id);
    setSelectedNodeId(copy.trigger.id);
  };

  const handleDeleteFlow = (flowId: string) => {
    setFlows((prev) => {
      if (prev.length <= 1) {
        return prev;
      }
      const next = prev.filter((f) => f.id !== flowId);
      if (activeFlowId === flowId && next[0]) {
        setActiveFlowId(next[0].id);
        setSelectedNodeId(next[0].trigger.id);
      }
      return next;
    });
  };

  const handleExportFlow = (flowId: string) => {
    const target = flows.find((f) => f.id === flowId);
    if (!target) return;
    const json = exportFlowToJson(target);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const slug = target.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'flow';
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.activepieces.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunActiveFlow = () => {
    if (!activeFlow) return;
    const run = runFlowLocally(activeFlow);
    setRuns((prev) => [run, ...prev].slice(0, 100));
    setInspectorTab('run');
    if (run.traces.length > 0) {
      setSelectedNodeId(run.traces[run.traces.length - 1].stepId);
    }
  };

  const handleAddStep = (kind: StepKind, location: InsertLocation) => {
    const step = createDefaultStep(kind);
    mutateActiveFlow((flow) => ({
      ...flow,
      steps: insertStepInFlow(flow.steps, step, location),
    }));
    setSelectedNodeId(step.id);
    setInspectorTab('config');
  };

  const handleDeleteStep = (stepId: string) => {
    mutateActiveFlow((flow) => ({
      ...flow,
      steps: deleteStepFromFlow(flow.steps, stepId),
    }));
    if (selectedNodeId === stepId && activeFlow) {
      setSelectedNodeId(activeFlow.trigger.id);
    }
  };

  const handleMoveStep = (stepId: string, direction: 'up' | 'down') => {
    mutateActiveFlow((flow) => ({
      ...flow,
      steps: moveStepInSequence(flow.steps, stepId, direction),
    }));
  };

  const handleUpdateTrigger = (trigger: FlowTrigger) => {
    mutateActiveFlow((flow) => ({ ...flow, trigger }));
  };

  const handleUpdateStep = (
    stepId: string,
    updater: (step: FlowStep) => FlowStep,
  ) => {
    mutateActiveFlow((flow) => ({
      ...flow,
      steps: updateStepInFlow(flow.steps, stepId, updater),
    }));
  };

  const handleUseTemplate = (template: FlowTemplate) => {
    const created = instantiateTemplate(template);
    setFlows((prev) => [created, ...prev]);
    setActiveFlowId(created.id);
    setSelectedNodeId(created.trigger.id);
    setInspectorTab('config');
    setActiveTab('flows');
  };

  const handleCreateFromAi = (flow: AutomationFlow) => {
    setFlows((prev) => [flow, ...prev]);
    setActiveFlowId(flow.id);
    setSelectedNodeId(flow.trigger.id);
    setInspectorTab('config');
    setActiveTab('flows');
  };

  const handleImportSubmit = () => {
    const parsed = importFlowFromJson(importJsonText);
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    setFlows((prev) => [parsed.flow, ...prev]);
    setActiveFlowId(parsed.flow.id);
    setSelectedNodeId(parsed.flow.trigger.id);
    setInspectorTab('config');
    setActiveTab('flows');
    setImportModalOpen(false);
    setImportJsonText('');
    setImportError(null);
  };

  const handleImportFileChange = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setImportJsonText(text);
      setImportError(null);
    };
    reader.readAsText(file);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TopStudioBar
        activeTab={activeTab}
        flowCount={flows.length}
        runCount={runs.length}
        onSelectTab={setActiveTab}
        onImportClick={() => {
          setImportError(null);
          setImportModalOpen(true);
        }}
        onOpenAiDrawer={() => {
          setAiDrawerMode('generate');
          setAiDrawerOpen(true);
        }}
      />

      <main className="flex min-h-0 flex-1 overflow-hidden">
        {activeTab === 'flows' && activeFlow && (
          <>
            <FlowsListRail
              flows={flows}
              runs={runs}
              activeFlowId={activeFlow.id}
              onSelectFlow={handleSelectFlow}
              onCreateBlankFlow={handleCreateBlankFlow}
              onToggleEnabled={handleToggleEnabled}
              onDuplicateFlow={handleDuplicateFlow}
              onExportFlow={handleExportFlow}
              onDeleteFlow={handleDeleteFlow}
            />

            <FlowBuilderView
              flow={activeFlow}
              latestRun={latestRunForActiveFlow}
              selectedNodeId={selectedNodeId}
              onSelectNode={setSelectedNodeId}
              onRenameFlow={(name) =>
                mutateActiveFlow((flow) => ({ ...flow, name }))
              }
              onToggleEnabled={() => handleToggleEnabled(activeFlow.id)}
              onRunFlow={handleRunActiveFlow}
              onExportFlow={() => handleExportFlow(activeFlow.id)}
              onDebugWithAi={() => {
                setAiDrawerMode('debug');
                setAiDrawerOpen(true);
              }}
              onAddStep={handleAddStep}
              onDeleteStep={handleDeleteStep}
              onMoveStep={handleMoveStep}
            />

            <StepInspectorPanel
              flow={activeFlow}
              selectedNodeId={selectedNodeId}
              latestRun={latestRunForActiveFlow}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              onUpdateTrigger={handleUpdateTrigger}
              onUpdateStep={handleUpdateStep}
              onSelectNode={setSelectedNodeId}
            />
          </>
        )}

        {activeTab === 'runs' && (
          <RunsHistoryView
            runs={runs}
            onOpenFlow={handleSelectFlow}
            onClearRuns={() => setRuns([])}
          />
        )}

        {activeTab === 'templates' && (
          <TemplatesView onUseTemplate={handleUseTemplate} />
        )}
      </main>

      {activeFlow && (
        <AiArchitectDrawer
          open={aiDrawerOpen}
          initialMode={aiDrawerMode}
          activeFlow={activeFlow}
          latestRun={latestRunForActiveFlow}
          abortSignalCounter={abortSignalCounter}
          onClose={() => setAiDrawerOpen(false)}
          onCreateFlow={handleCreateFromAi}
        />
      )}

      {/* Portable JSON Import Modal */}
      {importModalOpen && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
          onClick={() => setImportModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Import Flow JSON"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border p-5 shadow-2xl"
            style={{
              backgroundColor: 'var(--ap-surface)',
              borderColor: 'var(--ap-border)',
            }}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Import Flow JSON</h2>
              <button
                type="button"
                aria-label="Close Import Flow JSON"
                onClick={() => setImportModalOpen(false)}
                className="cursor-pointer rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
                style={{ color: 'var(--ap-text-muted)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs" style={{ color: 'var(--ap-text-muted)' }}>
              Upload a portable <code>.activepieces.json</code> export or paste workflow JSON below.
            </p>

            <div className="mt-3 flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => handleImportFileChange(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--ap-surface-subtle)',
                  borderColor: 'var(--ap-border)',
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Choose JSON File</span>
              </button>
            </div>

            <textarea
              rows={9}
              value={importJsonText}
              onChange={(e) => {
                setImportJsonText(e.target.value);
                setImportError(null);
              }}
              placeholder='{"format":"activepieces.nimi.flow.v1","flow":{"name":"...","trigger":{...},"steps":[...]}}'
              className="ap-mono mt-3 w-full rounded-xl border p-3 text-[11px] outline-none focus:border-[var(--ap-violet)]"
              style={{
                backgroundColor: 'var(--ap-surface-subtle)',
                borderColor: 'var(--ap-border)',
              }}
            />

            {importError && (
              <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-rose-500/12 p-2.5 text-xs text-rose-700 dark:text-rose-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="cursor-pointer rounded-lg border px-3.5 py-1.5 text-xs font-medium"
                style={{ borderColor: 'var(--ap-border)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!importJsonText.trim()}
                onClick={handleImportSubmit}
                className="cursor-pointer rounded-lg px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                style={{ backgroundColor: 'var(--ap-violet)' }}
              >
                Import & Open Flow
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
