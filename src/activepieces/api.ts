import type {
  ActivepiecesAppConnection,
  ActivepiecesFlow,
  ActivepiecesFlowRun,
  ActivepiecesFlowStep,
  ActivepiecesLiveSnapshot,
  ActivepiecesProject,
} from './types';

export const USER_CONFIRMED_HEADER = 'x-activepieces-user-confirmed';
export const CONFIRM_ACTION_HEADER = 'x-activepieces-confirm-action';

export class ActivepiecesApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ActivepiecesApiError';
    this.status = status;
  }
}

async function requestJson<T>(
  proxyBaseUrl: string,
  apiPath: string,
  options: {
    readonly method?: string;
    readonly body?: unknown;
    readonly headers?: Record<string, string>;
    readonly fetchImpl?: typeof fetch;
  } = {},
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const base = proxyBaseUrl.replace(/\/+$/u, '');
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    accept: 'application/json',
    ...options.headers,
  };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const res = await fetchImpl(`${base}${cleanPath}`, {
    method,
    headers,
    body,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const rec =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const params =
      rec?.params && typeof rec.params === 'object'
        ? (rec.params as Record<string, unknown>)
        : null;
    const errMsg =
      (typeof params?.message === 'string' && params.message.trim()
        ? params.message.trim()
        : typeof rec?.message === 'string' && rec.message.trim()
          ? rec.message.trim()
          : typeof rec?.error === 'string' && rec.error.trim()
            ? rec.error.trim()
            : typeof rec?.code === 'string' && rec.code.trim()
              ? rec.code.trim()
              : `Activepieces API returned HTTP ${res.status}`);
    throw new ActivepiecesApiError(errMsg, res.status);
  }

  return parsed as T;
}

function extractPageData<T>(payload: unknown): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)) {
    return (payload as { data: T[] }).data;
  }
  return [];
}

export function flattenFlowSteps(trigger: ActivepiecesFlowStep | null | undefined): ActivepiecesFlowStep[] {
  const steps: ActivepiecesFlowStep[] = [];
  let cursor: ActivepiecesFlowStep | null | undefined = trigger;
  const visited = new Set<string>();
  while (cursor && !visited.has(cursor.name)) {
    visited.add(cursor.name);
    steps.push(cursor);
    cursor = cursor.nextAction;
  }
  return steps;
}

export async function listProjects(
  proxyBaseUrl: string,
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesProject[]> {
  try {
    const raw = await requestJson<unknown>(proxyBaseUrl, '/api/v1/projects?limit=50', { fetchImpl });
    return extractPageData<ActivepiecesProject>(raw);
  } catch (error) {
    if (error instanceof ActivepiecesApiError && (error.status === 403 || error.status === 404)) {
      return [];
    }
    throw error;
  }
}

export async function listFlows(
  proxyBaseUrl: string,
  projectId: string | null,
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesFlow[]> {
  const query = projectId
    ? `/api/v1/flows?projectId=${encodeURIComponent(projectId)}&limit=50`
    : '/api/v1/flows?limit=50';
  const raw = await requestJson<unknown>(proxyBaseUrl, query, { fetchImpl });
  return extractPageData<ActivepiecesFlow>(raw);
}

export async function getFlow(
  proxyBaseUrl: string,
  flowId: string,
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesFlow> {
  return requestJson<ActivepiecesFlow>(
    proxyBaseUrl,
    `/api/v1/flows/${encodeURIComponent(flowId)}`,
    { fetchImpl },
  );
}

export async function listFlowRuns(
  proxyBaseUrl: string,
  projectId: string | null,
  flowId?: string | null,
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesFlowRun[]> {
  const params = new URLSearchParams({ limit: '50' });
  if (projectId) params.set('projectId', projectId);
  if (flowId) params.set('flowId', flowId);
  const raw = await requestJson<unknown>(proxyBaseUrl, `/api/v1/flow-runs?${params.toString()}`, {
    fetchImpl,
  });
  return extractPageData<ActivepiecesFlowRun>(raw);
}

export async function getFlowRun(
  proxyBaseUrl: string,
  runId: string,
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesFlowRun> {
  return requestJson<ActivepiecesFlowRun>(
    proxyBaseUrl,
    `/api/v1/flow-runs/${encodeURIComponent(runId)}`,
    { fetchImpl },
  );
}

export async function listAppConnections(
  proxyBaseUrl: string,
  projectId: string | null,
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesAppConnection[]> {
  const query = projectId
    ? `/api/v1/app-connections?projectId=${encodeURIComponent(projectId)}&limit=50`
    : '/api/v1/app-connections?limit=50';
  try {
    const raw = await requestJson<unknown>(proxyBaseUrl, query, { fetchImpl });
    return extractPageData<ActivepiecesAppConnection>(raw);
  } catch (error) {
    if (error instanceof ActivepiecesApiError && (error.status === 403 || error.status === 404)) {
      return [];
    }
    throw error;
  }
}

export async function fetchActivepiecesSnapshot(
  proxyBaseUrl: string,
  preferredProjectId?: string | null,
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesLiveSnapshot> {
  const projects = await listProjects(proxyBaseUrl, fetchImpl);
  const activeProjectId = preferredProjectId || projects[0]?.id || null;
  const [flows, flowRuns, appConnections] = await Promise.all([
    listFlows(proxyBaseUrl, activeProjectId, fetchImpl),
    listFlowRuns(proxyBaseUrl, activeProjectId, null, fetchImpl),
    listAppConnections(proxyBaseUrl, activeProjectId, fetchImpl),
  ]);
  const inferredProjectId = activeProjectId ?? flows[0]?.projectId ?? null;
  return {
    projects,
    activeProjectId: inferredProjectId,
    flows,
    flowRuns,
    appConnections,
    syncedAtIso: new Date().toISOString(),
  };
}

/** Guarded mutation: requires safety unlock + explicit confirmation headers. */
export async function setFlowStatus(
  proxyBaseUrl: string,
  flowId: string,
  status: 'ENABLED' | 'DISABLED',
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesFlow> {
  return requestJson<ActivepiecesFlow>(
    proxyBaseUrl,
    `/api/v1/flows/${encodeURIComponent(flowId)}`,
    {
      method: 'POST',
      headers: {
        [USER_CONFIRMED_HEADER]: 'true',
        [CONFIRM_ACTION_HEADER]: 'toggle-flow',
      },
      body: {
        type: 'CHANGE_STATUS',
        request: { status },
      },
      fetchImpl,
    },
  );
}

/** Guarded mutation: requires safety unlock + explicit confirmation headers. */
export async function deleteFlow(
  proxyBaseUrl: string,
  flowId: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  await requestJson<void>(proxyBaseUrl, `/api/v1/flows/${encodeURIComponent(flowId)}`, {
    method: 'DELETE',
    headers: {
      [USER_CONFIRMED_HEADER]: 'true',
      [CONFIRM_ACTION_HEADER]: 'delete-flow',
    },
    fetchImpl,
  });
}

/** Guarded webhook trigger: requires safety unlock + explicit confirmation headers. */
export async function triggerFlowWebhook(
  proxyBaseUrl: string,
  flowId: string,
  payload: Record<string, unknown>,
  sync = false,
  fetchImpl?: typeof fetch,
): Promise<unknown> {
  const suffix = sync ? '/sync' : '';
  return requestJson<unknown>(
    proxyBaseUrl,
    `/api/v1/webhooks/${encodeURIComponent(flowId)}${suffix}`,
    {
      method: 'POST',
      headers: {
        [USER_CONFIRMED_HEADER]: 'true',
        [CONFIRM_ACTION_HEADER]: 'trigger-webhook',
      },
      body: payload,
      fetchImpl,
    },
  );
}

/** Guarded run retry: requires safety unlock + explicit confirmation headers. */
export async function retryFlowRun(
  proxyBaseUrl: string,
  runId: string,
  projectId: string,
  strategy: 'ON_LATEST_VERSION' | 'FROM_FAILED_STEP' = 'FROM_FAILED_STEP',
  fetchImpl?: typeof fetch,
): Promise<ActivepiecesFlowRun> {
  return requestJson<ActivepiecesFlowRun>(
    proxyBaseUrl,
    `/api/v1/flow-runs/${encodeURIComponent(runId)}/retry`,
    {
      method: 'POST',
      headers: {
        [USER_CONFIRMED_HEADER]: 'true',
        [CONFIRM_ACTION_HEADER]: 'retry-run',
      },
      body: { projectId, strategy },
      fetchImpl,
    },
  );
}
