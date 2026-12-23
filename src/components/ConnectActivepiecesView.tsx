import { useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, Server, ShieldCheck, Workflow } from 'lucide-react';
import type {
  ActivepiecesConnectionInfo,
  ActivepiecesConnectionTestResult,
  ActivepiecesReconnectHint,
} from '../activepieces/types';

interface ConnectActivepiecesViewProps {
  readonly reconnectHint: ActivepiecesReconnectHint | null;
  readonly onConnected: (profile: ActivepiecesConnectionInfo) => void;
}

export function ConnectActivepiecesView({
  reconnectHint,
  onConnected,
}: ConnectActivepiecesViewProps) {
  const [serverUrl, setServerUrl] = useState(
    reconnectHint?.serverUrl ?? 'http://127.0.0.1:8080',
  );
  const [apiKey, setApiKey] = useState('');
  const [projectId, setProjectId] = useState(reconnectHint?.projectId ?? '');
  const [label, setLabel] = useState(reconnectHint?.label ?? '');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<ActivepiecesConnectionTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const host = window.activepiecesNimiHost;

  const handleTest = async () => {
    if (!host) {
      setError('Activepieces Electron host bridge is unavailable in this environment.');
      return;
    }
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const result = await host.testConnection({
        serverUrl: serverUrl.trim(),
        apiKey: apiKey.trim(),
        projectId: projectId.trim() || undefined,
      });
      setTestResult(result);
      if (result.ok && !projectId.trim() && result.detectedProjectId) {
        setProjectId(result.detectedProjectId);
      }
      if (!result.ok) {
        setError(result.error ?? 'Connection test failed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host) {
      setError('Activepieces Electron host bridge is unavailable in this environment.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await host.saveConnection({
        serverUrl: serverUrl.trim(),
        apiKey: apiKey.trim(),
        projectId: projectId.trim() || undefined,
        label: label.trim() || undefined,
      });
      setApiKey('');
      onConnected(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Activepieces connection.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10 dark:bg-[#090d16]">
      <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-7 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-600/15 text-violet-600 dark:text-violet-400">
            <Workflow className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Connect Activepieces Server
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Honest REST API v1 Companion — connects live to your self-hosted Activepieces instance
            </p>
          </div>
        </div>

        {reconnectHint && (
          <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            Re-enter your Bearer API key for <strong>{reconnectHint.serverUrl}</strong> (
            {reconnectHint.reason}). Credentials are never stored in plaintext.
          </div>
        )}

        <form onSubmit={(e) => void handleSave(e)} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="ap-server-url"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              <Server className="h-3.5 w-3.5" />
              <span>Activepieces Server URL</span>
            </label>
            <input
              id="ap-server-url"
              type="url"
              required
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="http://127.0.0.1:8080"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div>
            <label
              htmlFor="ap-api-key"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Bearer API Key</span>
            </label>
            <input
              id="ap-api-key"
              type="password"
              required
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="sk-..."
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="ap-project-id"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Project ID (optional)
              </label>
              <input
                id="ap-project-id"
                type="text"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="Auto-detected if omitted"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label
                htmlFor="ap-label"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Workspace Label (optional)
              </label>
              <input
                id="ap-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Homelab Activepieces"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs outline-none focus:border-violet-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          {testResult?.ok && (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Connected (HTTP {testResult.statusCode})
                {typeof testResult.projectCount === 'number'
                  ? ` · ${testResult.projectCount} project(s) visible`
                  : ''}
              </span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={testing || saving || !serverUrl.trim() || !apiKey.trim()}
              onClick={() => void handleTest()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Test Connection</span>
            </button>
            <button
              type="submit"
              disabled={saving || testing || !serverUrl.trim() || !apiKey.trim()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Connect &amp; Encrypt Key</span>
            </button>
          </div>
        </form>

        <div className="mt-5 flex items-start gap-2 rounded-2xl bg-slate-100 p-3 text-[11px] leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-400">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>
            API keys are encrypted in Electron <code>safeStorage</code> and injected strictly in the
            main-process proxy. Starts in Read-Only Mode with fail-closed guards blocking flow
            toggles, deletes, and webhook triggers until explicitly unlocked &amp; confirmed.
          </span>
        </div>
      </div>
    </div>
  );
}
