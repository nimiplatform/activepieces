import { useCallback, useEffect, useState } from 'react';
import { fetchActivepiecesSnapshot } from './activepieces/api';
import type {
  ActivepiecesConnectionInfo,
  ActivepiecesFlow,
  ActivepiecesFlowRun,
  ActivepiecesLiveSnapshot,
  ActivepiecesReconnectHint,
} from './activepieces/types';
import { ActivepiecesDashboard } from './components/ActivepiecesDashboard';
import { AiDebuggerDrawer } from './components/AiDebuggerDrawer';
import { ConnectActivepiecesView } from './components/ConnectActivepiecesView';
import { createPassiveNimiLifecycleController } from './nimi/runtime';

export function App() {
  const [connection, setConnection] = useState<ActivepiecesConnectionInfo | null>(null);
  const [reconnectHint, setReconnectHint] = useState<ActivepiecesReconnectHint | null>(null);
  const [snapshot, setSnapshot] = useState<ActivepiecesLiveSnapshot | null>(null);
  const [mutationsUnlocked, setMutationsUnlocked] = useState(false);
  const [booting, setBooting] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiDrawerState, setAiDrawerState] = useState<{
    open: boolean;
    flow: ActivepiecesFlow | null;
    run: ActivepiecesFlowRun | null;
  }>({ open: false, flow: null, run: null });

  const refreshLive = useCallback(
    async (conn: ActivepiecesConnectionInfo, preferredProjectId?: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const next = await fetchActivepiecesSnapshot(
          conn.proxyBaseUrl,
          preferredProjectId ?? conn.projectId ?? null,
        );
        setSnapshot(next);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load Activepieces workspace data.',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    const lifecycle = createPassiveNimiLifecycleController({
      onAccountSessionCleared: () => {
        setAiDrawerState({ open: false, flow: null, run: null });
        setMutationsUnlocked(false);
        setConnection(null);
        setSnapshot(null);
      },
    });
    return () => lifecycle.dispose();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const host = window.activepiecesNimiHost;
    if (!host) {
      setBooting(false);
      return;
    }
    void Promise.all([
      host.getConnection(),
      host.getReconnectHint(),
      host.getSafetyState(),
    ])
      .then(([conn, hint, safety]) => {
        if (cancelled) return;
        setConnection(conn);
        setReconnectHint(hint);
        setMutationsUnlocked(safety.mutationsUnlocked === true);
        if (conn) void refreshLive(conn);
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshLive]);

  const handleToggleSafety = async (next: boolean) => {
    const host = window.activepiecesNimiHost;
    if (!host) return;
    const res = await host.setMutationsUnlocked(next);
    setMutationsUnlocked(res.mutationsUnlocked === true);
  };

  const handleDisconnect = async () => {
    await window.activepiecesNimiHost?.disconnect();
    setConnection(null);
    setSnapshot(null);
    setMutationsUnlocked(false);
    setAiDrawerState({ open: false, flow: null, run: null });
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-xs text-slate-500 dark:bg-[#090d16]">
        Loading Activepieces Companion…
      </div>
    );
  }

  if (!connection) {
    return (
      <ConnectActivepiecesView
        reconnectHint={reconnectHint}
        onConnected={(profile) => {
          setConnection(profile);
          setReconnectHint(null);
          setMutationsUnlocked(false);
          void refreshLive(profile);
        }}
      />
    );
  }

  return (
    <>
      <ActivepiecesDashboard
        connection={connection}
        snapshot={snapshot}
        loading={loading}
        error={error}
        mutationsUnlocked={mutationsUnlocked}
        onRefresh={async (projectId) => {
          await refreshLive(connection, projectId);
        }}
        onToggleSafetyUnlock={handleToggleSafety}
        onDisconnect={handleDisconnect}
        onOpenAiDebugger={(flow, run) => setAiDrawerState({ open: true, flow, run })}
      />
      {aiDrawerState.open && (
        <AiDebuggerDrawer
          snapshot={snapshot}
          selectedFlow={aiDrawerState.flow}
          selectedRun={aiDrawerState.run}
          serverOrigin={connection.serverOrigin}
          onClose={() => setAiDrawerState((prev) => ({ ...prev, open: false }))}
        />
      )}
    </>
  );
}

export default App;
