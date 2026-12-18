import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk/app';
import { importFlowFromJson } from '@/flow/engine';
import type { AutomationFlow, FlowRunRecord } from '@/flow/types';

export const SAMPLE_ARCHITECT_PROMPT =
  'When a support ticket arrives via webhook, classify urgency, filter high priority, format a Slack alert, and log to CRM';

export const EXTRA_ARCHITECT_PROMPTS = [
  'Every morning at 9am, summarize engineering updates into a Markdown digest and email leadership',
  'When an expense receipt arrives, sum line items, classify the expense category, and log to accounting',
] as const;

export interface DebugFinding {
  readonly title: string;
  readonly category: 'error-path' | 'expression' | 'simplification' | 'reliability';
  readonly severity: 'high' | 'medium' | 'info';
  readonly stepId?: string;
  readonly detail: string;
  readonly suggestion: string;
}

export interface ParsedDebugReview {
  readonly summary: string;
  readonly findings: readonly DebugFinding[];
}

function extractJsonBlock(rawText: string): string | null {
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]?.trim()) {
    return fenced[1].trim();
  }
  const firstBrace = rawText.indexOf('{');
  const firstBracket = rawText.indexOf('[');
  const start =
    firstBrace >= 0 && (firstBracket < 0 || firstBrace < firstBracket)
      ? firstBrace
      : firstBracket;
  if (start < 0) return null;
  const closeChar = rawText[start] === '[' ? ']' : '}';
  const end = rawText.lastIndexOf(closeChar);
  if (end <= start) return null;
  return rawText.slice(start, end + 1).trim();
}

/**
 * Builds system + user prompt messages to generate an immediately executable
 * Activepieces JSON workflow (Trigger + Steps + samplePayload).
 */
export function buildFlowGeneratorMessages(
  goal: string,
): readonly NimiLocalAppTextMessage[] {
  const schemaExample = {
    name: 'Support Ticket Urgency Triage',
    description: 'Classifies webhook tickets, filters urgent ones, sends Slack alert, logs CRM.',
    category: 'Customer Support',
    enabled: true,
    trigger: {
      id: 'trigger_1',
      name: 'Support Ticket Webhook',
      kind: 'webhook',
      webhookMethod: 'POST',
      webhookPath: '/webhooks/support-ticket',
      samplePayload: {
        body: {
          ticketId: 'TCK-1042',
          email: 'ops@acme.io',
          subject: 'Critical payment gateway outage',
          message: 'Checkout is down and urgent customers are blocked.',
        },
      },
    },
    steps: [
      {
        id: 'classify_1',
        name: 'Classify Urgency',
        kind: 'code',
        code: {
          operation: 'classify_urgency',
          inputExpression: '{{trigger.body.subject}} {{trigger.body.message}}',
          outputKey: 'urgency',
        },
      },
      {
        id: 'filter_1',
        name: 'Filter High Priority',
        kind: 'filter',
        filter: {
          matchMode: 'all',
          conditions: [
            {
              id: 'c1',
              left: '{{steps.classify_1.output.urgency}}',
              operator: 'equals',
              right: 'high',
            },
          ],
        },
      },
      {
        id: 'slack_1',
        name: 'Format Slack Alert',
        kind: 'output',
        output: {
          channel: 'Slack Alert',
          target: '#support-urgent',
          messageTemplate:
            'Urgent ticket {{trigger.body.ticketId}} from {{trigger.body.email}}: {{trigger.body.subject}}',
          payloadFields: [
            { key: 'urgency', value: '{{steps.classify_1.output.urgency}}' },
          ],
        },
      },
      {
        id: 'crm_1',
        name: 'Log to CRM',
        kind: 'http',
        http: {
          method: 'POST',
          url: 'https://crm.example.local/api/tickets',
          headers: [{ key: 'Content-Type', value: 'application/json' }],
          bodyTemplate:
            '{"ticketId":"{{trigger.body.ticketId}}","email":"{{trigger.body.email}}","urgency":"{{steps.classify_1.output.urgency}}"}',
          mockStatus: 201,
          mockResponseJson: '{"ok":true,"crmRecordId":"CRM-882"}',
        },
      },
    ],
  };

  return [
    {
      role: 'system',
      text: [
        'You are Activepieces AI Flow Architect.',
        'Generate a single valid, immediately runnable Activepieces workflow JSON wrapped in one ```json code block.',
        'Allowed trigger kinds: "webhook", "schedule", "manual". Always include realistic trigger.samplePayload with a "body" object so the local simulator succeeds on first run.',
        'Allowed step kinds: "transform", "code", "filter", "branch", "http", "ai_prompt", "delay", "output".',
        'For "code", allowed operations: "classify_urgency", "score_sentiment", "sum_items", "extract_domain", "format_digest", "categorize_expense", "custom_formula".',
        'For "filter" and "branch", allowed operators: "equals", "not_equals", "contains", "not_contains", "gt", "gte", "lt", "lte", "exists", "is_empty", "regex". Branch steps may include "trueSteps" and "falseSteps" arrays.',
        'For "output", allowed channels: "Slack Alert", "CRM Log", "Email Digest", "Accounting Ledger", "Webhook Response", "Console Output".',
        'Use valid {{trigger.body.<field>}} and {{steps.<stepId>.output.<field>}} expressions that match the samplePayload and step IDs you define so the flow passes simulation immediately.',
        'Return ONLY JSON (no long preamble). Exact shape example:',
        JSON.stringify(schemaExample),
      ].join('\n'),
    },
    {
      role: 'user',
      text: `Design a complete, runnable automation workflow for this goal:\n\n${goal.trim()}`,
    },
  ];
}

/**
 * Parses and validates an AI-generated workflow JSON response into an executable AutomationFlow.
 */
export function parseGeneratedFlow(
  rawText: string,
): { readonly ok: true; readonly flow: AutomationFlow } | { readonly ok: false; readonly error: string } {
  const jsonText = extractJsonBlock(rawText);
  if (!jsonText) {
    return {
      ok: false,
      error: 'Could not find a JSON workflow block in the AI response. Please try generating again.',
    };
  }
  return importFlowFromJson(jsonText);
}

/**
 * Builds grounded Flow Debugger & Optimizer messages from the active flow and latest simulation run.
 */
export function buildFlowDebuggerMessages(
  flow: AutomationFlow,
  latestRun: FlowRunRecord | null,
): readonly NimiLocalAppTextMessage[] {
  const snapshot = {
    flow: {
      name: flow.name,
      enabled: flow.enabled,
      trigger: flow.trigger,
      steps: flow.steps,
    },
    latestRun: latestRun
      ? {
          status: latestRun.status,
          durationMs: latestRun.durationMs,
          stepsExecuted: latestRun.stepsExecuted,
          stepsPassed: latestRun.stepsPassed,
          stepsFailed: latestRun.stepsFailed,
          stepsSkipped: latestRun.stepsSkipped,
          errorSummary: latestRun.errorSummary,
          traces: latestRun.traces.map((t) => ({
            stepId: t.stepId,
            stepName: t.stepName,
            kind: t.kind,
            status: t.status,
            branchTaken: t.branchTaken,
            warnings: t.warnings,
            error: t.error,
          })),
        }
      : null,
  };

  return [
    {
      role: 'system',
      text: [
        'You are Activepieces AI Flow Debugger & Optimizer.',
        'Review the supplied automation flow JSON and latest local run trace strictly based on the provided data.',
        'Spot missing error paths, unresolved or typo expressions ({{...}}), unreachable/skipped steps, redundant transforms, or branch simplifications.',
        'Return a brief 2-sentence summary followed by a fenced ```json array of 3-5 concrete findings with exact shape:',
        '[{"title":"...","category":"error-path|expression|simplification|reliability","severity":"high|medium|info","stepId":"optional_step_id","detail":"...","suggestion":"..."}]',
      ].join('\n'),
    },
    {
      role: 'user',
      text: `Audit and optimize this Activepieces flow and run trace:\n\n${JSON.stringify(snapshot, null, 2)}`,
    },
  ];
}

export function parseDebugReview(rawText: string): ParsedDebugReview {
  const jsonText = extractJsonBlock(rawText);
  const summaryRaw = jsonText
    ? rawText.replace(/```(?:json)?[\s\S]*?```/i, '').trim()
    : rawText.trim();
  const summary =
    summaryRaw.length > 420 ? `${summaryRaw.slice(0, 417)}...` : summaryRaw;

  if (!jsonText) {
    return { summary, findings: [] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { summary, findings: [] };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { findings?: unknown }).findings)
      ? (parsed as { findings: unknown[] }).findings
      : [];

  const validCats = new Set(['error-path', 'expression', 'simplification', 'reliability']);
  const validSevs = new Set(['high', 'medium', 'info']);
  const findings: DebugFinding[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    const detail =
      typeof obj.detail === 'string'
        ? obj.detail.trim()
        : typeof obj.description === 'string'
          ? obj.description.trim()
          : '';
    if (!title || !detail) continue;

    const rawCat =
      typeof obj.category === 'string' ? obj.category.trim().toLowerCase() : 'reliability';
    const rawSev =
      typeof obj.severity === 'string' ? obj.severity.trim().toLowerCase() : 'info';

    findings.push({
      title,
      category: (validCats.has(rawCat) ? rawCat : 'reliability') as DebugFinding['category'],
      severity: (validSevs.has(rawSev) ? rawSev : 'info') as DebugFinding['severity'],
      stepId: typeof obj.stepId === 'string' && obj.stepId.trim() ? obj.stepId.trim() : undefined,
      detail,
      suggestion: typeof obj.suggestion === 'string' ? obj.suggestion.trim() : '',
    });
  }

  return { summary, findings };
}
