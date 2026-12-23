import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ActivepiecesTestServerHandle {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly state: {
    flows: Array<{
      id: string;
      projectId: string;
      status: 'ENABLED' | 'DISABLED';
      publishedVersionId?: string | null;
      version: {
        id: string;
        displayName: string;
        valid: boolean;
        trigger: {
          name: string;
          displayName: string;
          type: string;
          nextAction?: { name: string; displayName: string; type: string };
        };
      };
    }>;
    webhookTriggers: Array<{ flowId: string; payload: unknown }>;
    retriedRuns: string[];
  };
  readonly close: () => Promise<void>;
}

async function readBody(req: import('node:http').IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function startActivepiecesTestServer(): Promise<ActivepiecesTestServerHandle> {
  const apiKey = 'sk-ap-test-secret-0123456789';
  const state: ActivepiecesTestServerHandle['state'] = {
    flows: [
      {
        id: 'flow_invoice_sync',
        projectId: 'proj_main',
        status: 'DISABLED',
        publishedVersionId: 'fv_1',
        version: {
          id: 'fv_1',
          displayName: 'Invoice Webhook -> Slack Digest',
          valid: true,
          trigger: {
            name: 'trigger',
            displayName: 'Catch Webhook',
            type: 'PIECE_TRIGGER',
            nextAction: {
              name: 'step_1',
              displayName: 'Format Digest',
              type: 'CODE',
            },
          },
        },
      },
      {
        id: 'flow_draft_unpublished',
        projectId: 'proj_main',
        status: 'DISABLED',
        publishedVersionId: null,
        version: {
          id: 'fv_2',
          displayName: 'Unpublished Draft Flow',
          valid: false,
          trigger: {
            name: 'trigger',
            displayName: 'Select Trigger',
            type: 'EMPTY',
          },
        },
      },
    ],
    webhookTriggers: [],
    retriedRuns: [],
  };

  const runs = [
    {
      id: 'run_fail_01',
      projectId: 'proj_main',
      flowId: 'flow_invoice_sync',
      flowDisplayName: 'Invoice Webhook -> Slack Digest',
      status: 'FAILED',
      failedStepName: 'step_1',
      startTime: '2026-12-23T05:00:00.000Z',
      finishTime: '2026-12-23T05:00:02.000Z',
      duration: 2000,
      steps: {
        step_1: { status: 'FAILED', errorMessage: 'TypeError: invoice.total is undefined' },
      },
    },
  ];

  const connections = [
    {
      id: 'conn_slack_1',
      displayName: 'Team Slack Bot',
      pieceName: '@activepieces/piece-slack',
      status: 'ACTIVE',
      type: 'OAUTH2',
    },
  ];

  const server = createServer(async (req, res) => {
    const auth = req.headers.authorization;
    if (auth !== `Bearer ${apiKey}`) {
      res.statusCode = 401;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ message: 'Unauthorized' }));
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const method = (req.method ?? 'GET').toUpperCase();
    res.setHeader('content-type', 'application/json');

    if (method === 'GET' && url.pathname === '/api/v1/projects') {
      res.end(JSON.stringify({ data: [{ id: 'proj_main', displayName: 'Ops Workspace' }] }));
      return;
    }

    if (method === 'GET' && url.pathname === '/api/v1/flows') {
      res.end(JSON.stringify({ data: state.flows }));
      return;
    }

    if (url.pathname.startsWith('/api/v1/flows/')) {
      const flowId = decodeURIComponent(url.pathname.slice('/api/v1/flows/'.length));
      const idx = state.flows.findIndex((f) => f.id === flowId);
      if (idx === -1) {
        res.statusCode = 404;
        res.end(JSON.stringify({ message: 'Flow not found' }));
        return;
      }
      if (method === 'GET') {
        res.end(JSON.stringify(state.flows[idx]));
        return;
      }
      if (method === 'POST') {
        const body = JSON.parse((await readBody(req)) || '{}') as {
          type?: string;
          request?: { status?: 'ENABLED' | 'DISABLED' };
        };
        if (body.type === 'CHANGE_STATUS' && body.request?.status) {
          if (body.request.status === 'ENABLED' && !state.flows[idx]!.publishedVersionId) {
            res.statusCode = 400;
            res.end(
              JSON.stringify({
                code: 'FLOW_OPERATION_INVALID',
                params: { message: 'Publish the flow before turning it on' },
              }),
            );
            return;
          }
          state.flows[idx] = { ...state.flows[idx]!, status: body.request.status };
        }
        res.end(JSON.stringify(state.flows[idx]));
        return;
      }
      if (method === 'DELETE') {
        state.flows.splice(idx, 1);
        res.statusCode = 204;
        res.end();
        return;
      }
    }

    if (method === 'GET' && url.pathname === '/api/v1/flow-runs') {
      res.end(JSON.stringify({ data: runs }));
      return;
    }

    if (method === 'GET' && url.pathname.startsWith('/api/v1/flow-runs/')) {
      const runId = decodeURIComponent(url.pathname.slice('/api/v1/flow-runs/'.length));
      const run = runs.find((r) => r.id === runId);
      if (!run) {
        res.statusCode = 404;
        res.end(JSON.stringify({ message: 'Run not found' }));
        return;
      }
      res.end(JSON.stringify(run));
      return;
    }

    if (method === 'POST' && /^\/api\/v1\/flow-runs\/[^/]+\/retry$/u.test(url.pathname)) {
      const runId = decodeURIComponent(url.pathname.split('/')[4] ?? '');
      state.retriedRuns.push(runId);
      res.end(JSON.stringify({ ...runs[0], id: runId, status: 'RUNNING' }));
      return;
    }

    if (method === 'GET' && url.pathname === '/api/v1/app-connections') {
      res.end(JSON.stringify({ data: connections }));
      return;
    }

    if (method === 'POST' && url.pathname.startsWith('/api/v1/webhooks/')) {
      const flowId = decodeURIComponent(url.pathname.split('/')[4] ?? '');
      const payload = JSON.parse((await readBody(req)) || '{}') as unknown;
      state.webhookTriggers.push({ flowId, payload });
      res.statusCode = 200;
      res.end(JSON.stringify({ accepted: true, flowId }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ message: 'Not found' }));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    apiKey,
    state,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
