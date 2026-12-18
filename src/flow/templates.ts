import { createId, runFlowLocally } from './engine';
import type { AutomationFlow, FlowRunRecord, FlowTemplate } from './types';

export const STARTER_TEMPLATES: readonly FlowTemplate[] = [
  {
    id: 'tpl_webhook_transform_filter_notify',
    name: 'Webhook → JSON Transform → Filter → Notify',
    description:
      'Ingest an incoming webhook event, normalize contact and priority fields, filter high-priority alerts, branch Enterprise vs Standard accounts, and dispatch structured notifications.',
    category: 'Operations',
    tags: ['Webhook', 'Transform', 'Filter', 'Branch', 'Slack'],
    trigger: {
      id: 'trigger_webhook',
      name: 'Catch Webhook',
      kind: 'webhook',
      webhookMethod: 'POST',
      webhookPath: '/webhooks/alerts/inbound',
      samplePayload: {
        headers: {
          'x-source': 'billing-gateway',
          'x-env': 'production',
        },
        body: {
          eventId: 'evt_90421',
          email: 'maya.chen@acme-corp.io',
          customerTier: 'enterprise',
          priority: 'high',
          subject: 'Production webhook delivery timeout on checkout',
          amountUsd: 4200,
        },
      },
    },
    steps: [
      {
        id: 'normalize_payload',
        name: 'Normalize Event JSON',
        kind: 'transform',
        description: 'Extract canonical customer, tier, and alert fields from the webhook body',
        transform: {
          mode: 'pick',
          mappings: [
            { key: 'eventId', value: '{{trigger.body.eventId}}' },
            { key: 'email', value: '{{trigger.body.email}}' },
            { key: 'tier', value: '{{trigger.body.customerTier}}' },
            { key: 'priority', value: '{{trigger.body.priority}}' },
            { key: 'headline', value: '[{{trigger.headers.x-env}}] {{trigger.body.subject}}' },
            { key: 'amountUsd', value: '{{trigger.body.amountUsd}}' },
          ],
        },
      },
      {
        id: 'filter_priority',
        name: 'Continue If High Priority',
        kind: 'filter',
        description: 'Stop low-noise alerts before dispatching notifications',
        filter: {
          matchMode: 'all',
          conditions: [
            {
              id: 'cond_prio',
              left: '{{steps.normalize_payload.output.priority}}',
              operator: 'equals',
              right: 'high',
            },
            {
              id: 'cond_email',
              left: '{{steps.normalize_payload.output.email}}',
              operator: 'exists',
              right: '',
            },
          ],
        },
      },
      {
        id: 'branch_tier',
        name: 'Route by Customer Tier',
        kind: 'branch',
        description: 'Escalate Enterprise accounts to pager & Slack; log Standard accounts',
        branch: {
          matchMode: 'all',
          conditions: [
            {
              id: 'cond_tier',
              left: '{{steps.normalize_payload.output.tier}}',
              operator: 'equals',
              right: 'enterprise',
            },
          ],
          trueLabel: 'Enterprise Escalation',
          falseLabel: 'Standard Queue',
        },
        trueSteps: [
          {
            id: 'notify_slack',
            name: 'Send Urgent Slack Alert',
            kind: 'output',
            description: 'Dispatch high-priority alert to on-call Slack channel',
            output: {
              channel: 'Slack Alert',
              target: '#oncall-enterprise',
              messageTemplate:
                '🚨 {{steps.normalize_payload.output.headline}} — Reporter: {{steps.normalize_payload.output.email}} (${{steps.normalize_payload.output.amountUsd}})',
              payloadFields: [
                { key: 'eventId', value: '{{steps.normalize_payload.output.eventId}}' },
                { key: 'tier', value: '{{steps.normalize_payload.output.tier}}' },
                { key: 'sla', value: '15m' },
              ],
            },
          },
        ],
        falseSteps: [
          {
            id: 'log_standard',
            name: 'Log to Standard Triage',
            kind: 'output',
            description: 'Record standard priority notification in queue',
            output: {
              channel: 'CRM Log',
              target: 'support-standard-queue',
              messageTemplate:
                'Standard alert logged for {{steps.normalize_payload.output.email}}: {{steps.normalize_payload.output.headline}}',
              payloadFields: [
                { key: 'eventId', value: '{{steps.normalize_payload.output.eventId}}' },
                { key: 'sla', value: '4h' },
              ],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_daily_digest_builder',
    name: 'Daily Digest Builder',
    description:
      'Run on a daily morning schedule, roll up engineering and customer updates into structured bullets, synthesize an executive brief, and deliver a clean Markdown digest.',
    category: 'Productivity',
    tags: ['Schedule', 'Code', 'AI Prompt', 'Digest'],
    trigger: {
      id: 'trigger_schedule',
      name: 'Every Morning at 09:00',
      kind: 'schedule',
      cronExpression: '0 9 * * 1-5',
      timezone: 'America/Los_Angeles',
      samplePayload: {
        body: {
          date: '2026-12-18',
          workspace: 'Core Platform',
          recipient: 'team-leads@acme-corp.io',
          updates: [
            { category: 'release', title: 'Shipped v2.14 zero-downtime webhook queue' },
            { category: 'support', title: 'Resolved 18 tickets (98.4% CSAT)' },
            { category: 'incident', title: 'Mitigated EU-West cache spike in 9 minutes' },
            { category: 'growth', title: 'Added 42 new workspace automations' },
          ],
        },
      },
    },
    steps: [
      {
        id: 'rollup_items',
        name: 'Format Activity Bullets',
        kind: 'code',
        description: 'Group daily updates by category and render Markdown bullet list',
        code: {
          operation: 'format_digest',
          inputExpression: '{{trigger.body.updates}}',
          outputKey: 'bullets',
        },
      },
      {
        id: 'ai_executive_brief',
        name: 'Draft Executive Summary',
        kind: 'ai_prompt',
        description: 'Synthesize concise leadership takeaways from the rolled-up items',
        aiPrompt: {
          promptTemplate:
            'Create a crisp morning digest for {{trigger.body.workspace}} on {{trigger.body.date}} ({{steps.rollup_items.output.itemCount}} updates):\n{{steps.rollup_items.output.markdownBullets}}',
          outputFormat: 'text',
        },
      },
      {
        id: 'deliver_digest',
        name: 'Send Morning Email Digest',
        kind: 'output',
        description: 'Emit the compiled daily brief to team leads',
        output: {
          channel: 'Email Digest',
          target: '{{trigger.body.recipient}}',
          messageTemplate:
            'Daily Digest ({{trigger.body.date}}) — {{steps.rollup_items.output.itemCount}} highlights:\n{{steps.rollup_items.output.markdownBullets}}',
          payloadFields: [
            { key: 'workspace', value: '{{trigger.body.workspace}}' },
            { key: 'summary', value: '{{steps.ai_executive_brief.output.summary}}' },
            { key: 'itemCount', value: '{{steps.rollup_items.output.itemCount}}' },
          ],
        },
      },
    ],
  },
  {
    id: 'tpl_customer_feedback_triage',
    name: 'Customer Feedback Triage Pipeline',
    description:
      'Score incoming customer feedback for sentiment and priority, route frustrated users to an immediate AI draft + CRM escalation, and archive positive feedback cleanly.',
    category: 'Customer Support',
    tags: ['Webhook', 'Sentiment', 'Branch', 'CRM'],
    trigger: {
      id: 'trigger_feedback',
      name: 'Feedback Form Webhook',
      kind: 'webhook',
      webhookMethod: 'POST',
      webhookPath: '/webhooks/feedback/submit',
      samplePayload: {
        body: {
          ticketId: 'FB-3820',
          email: 'jordan@northstar.dev',
          plan: 'Pro',
          rating: 2,
          message:
            'CSV export is broken and very slow after today update; our analysts are frustrated and blocked.',
        },
      },
    },
    steps: [
      {
        id: 'score_feedback',
        name: 'Score Sentiment & Priority',
        kind: 'code',
        description: 'Detect sentiment polarity and assign support triage priority',
        code: {
          operation: 'score_sentiment',
          inputExpression: '{{trigger.body.message}}',
          outputKey: 'sentiment',
        },
      },
      {
        id: 'extract_org',
        name: 'Identify Customer Domain',
        kind: 'code',
        description: 'Extract organization domain from reporter email',
        code: {
          operation: 'extract_domain',
          inputExpression: '{{trigger.body.email}}',
          outputKey: 'domain',
        },
      },
      {
        id: 'branch_sentiment',
        name: 'Negative Feedback Check',
        kind: 'branch',
        description: 'Escalate negative sentiment feedback immediately',
        branch: {
          matchMode: 'any',
          conditions: [
            {
              id: 'cond_neg',
              left: '{{steps.score_feedback.output.sentiment}}',
              operator: 'equals',
              right: 'negative',
            },
            {
              id: 'cond_rating',
              left: '{{trigger.body.rating}}',
              operator: 'lte',
              right: '2',
            },
          ],
          trueLabel: 'Escalate Negative',
          falseLabel: 'Log Positive / Neutral',
        },
        trueSteps: [
          {
            id: 'draft_apology',
            name: 'Draft Follow-Up Reply',
            kind: 'ai_prompt',
            description: 'Prepare an empathetic technical response draft for support review',
            aiPrompt: {
              promptTemplate:
                'Draft a concise, helpful response for {{trigger.body.email}} ({{steps.extract_org.output.domain}}) regarding ticket {{trigger.body.ticketId}}: {{trigger.body.message}}',
              outputFormat: 'text',
            },
          },
          {
            id: 'crm_escalate',
            name: 'Create CRM Escalation',
            kind: 'http',
            description: 'Post priority triage ticket into internal CRM webhook',
            http: {
              method: 'POST',
              url: 'https://crm.example.local/api/v1/escalations',
              headers: [{ key: 'Content-Type', value: 'application/json' }],
              bodyTemplate: JSON.stringify(
                {
                  ticketId: '{{trigger.body.ticketId}}',
                  domain: '{{steps.extract_org.output.domain}}',
                  sentiment: '{{steps.score_feedback.output.sentiment}}',
                  priority: '{{steps.score_feedback.output.priority}}',
                },
                null,
                2,
              ),
              mockStatus: 201,
              mockResponseJson: JSON.stringify(
                { escalationId: 'ESC-9914', assignedTo: 'tier2-support' },
                null,
                2,
              ),
            },
          },
        ],
        falseSteps: [
          {
            id: 'archive_praise',
            name: 'Record Feedback Digest',
            kind: 'output',
            description: 'Save neutral or positive feedback to product insights stream',
            output: {
              channel: 'CRM Log',
              target: 'product-insights',
              messageTemplate:
                'Feedback {{trigger.body.ticketId}} ({{steps.score_feedback.output.sentiment}}) from {{steps.extract_org.output.domain}} archived.',
              payloadFields: [
                { key: 'rating', value: '{{trigger.body.rating}}' },
                { key: 'sentiment', value: '{{steps.score_feedback.output.sentiment}}' },
              ],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_expense_receipt_classifier',
    name: 'Expense Receipt Classifier',
    description:
      'Parse incoming expense receipt line items, sum totals, verify approval policy thresholds, classify the GL accounting category, and emit a clean ledger entry.',
    category: 'Finance',
    tags: ['Manual', 'Receipt', 'Code', 'Filter', 'Accounting'],
    trigger: {
      id: 'trigger_receipt',
      name: 'Receipt Upload Payload',
      kind: 'manual',
      samplePayload: {
        body: {
          receiptId: 'RCP-2026-441',
          employee: 'alex@acme-corp.io',
          vendor: 'AWS Cloud Services',
          currency: 'USD',
          items: [
            { description: 'EC2 Production Cluster', amount: 142.5, qty: 1 },
            { description: 'S3 Backup Storage', amount: 28.75, qty: 1 },
          ],
          notes: 'Monthly production cloud hosting renewal',
        },
      },
    },
    steps: [
      {
        id: 'sum_receipt',
        name: 'Calculate Line Item Total',
        kind: 'code',
        description: 'Sum receipt line items and compute item count and average',
        code: {
          operation: 'sum_items',
          inputExpression: '{{trigger.body.items}}',
          outputKey: 'totalAmount',
        },
      },
      {
        id: 'classify_gl',
        name: 'Classify Expense Account',
        kind: 'code',
        description: 'Assign double-entry expense account and tax deductibility flag',
        code: {
          operation: 'categorize_expense',
          inputExpression: '{{trigger.body.vendor}} {{trigger.body.notes}}',
          outputKey: 'account',
        },
      },
      {
        id: 'filter_nonzero',
        name: 'Require Valid Expense Amount',
        kind: 'filter',
        description: 'Skip empty or zero-dollar receipts',
        filter: {
          matchMode: 'all',
          conditions: [
            {
              id: 'cond_amt',
              left: '{{steps.sum_receipt.output.total}}',
              operator: 'gt',
              right: '0',
            },
          ],
        },
      },
      {
        id: 'emit_ledger',
        name: 'Log Accounting Entry',
        kind: 'output',
        description: 'Emit categorized expense record for ledger posting',
        output: {
          channel: 'Accounting Ledger',
          target: '{{steps.classify_gl.output.category}}',
          messageTemplate:
            'Receipt {{trigger.body.receiptId}} ({{trigger.body.vendor}}): {{steps.sum_receipt.output.total}} {{trigger.body.currency}} → {{steps.classify_gl.output.category}} (GL {{steps.classify_gl.output.glCode}})',
          payloadFields: [
            { key: 'receiptId', value: '{{trigger.body.receiptId}}' },
            { key: 'total', value: '{{steps.sum_receipt.output.total}}' },
            { key: 'glCode', value: '{{steps.classify_gl.output.glCode}}' },
            { key: 'taxDeductible', value: '{{steps.classify_gl.output.taxDeductible}}' },
          ],
        },
      },
    ],
  },
  {
    id: 'tpl_lead_enrichment_router',
    name: 'Lead Enrichment & CRM Router',
    description:
      'Detect corporate vs consumer signup emails, enrich lead context, delay briefly for activation checks, and route corporate prospects to Sales CRM.',
    category: 'Sales & Growth',
    tags: ['Webhook', 'Domain', 'Branch', 'HTTP'],
    trigger: {
      id: 'trigger_lead',
      name: 'New Signup Webhook',
      kind: 'webhook',
      webhookMethod: 'POST',
      webhookPath: '/webhooks/signups',
      samplePayload: {
        body: {
          name: 'Elena Rostova',
          email: 'elena@orbital-robotics.com',
          teamSize: 85,
          source: 'product-hunt',
        },
      },
    },
    steps: [
      {
        id: 'parse_domain',
        name: 'Inspect Email Domain',
        kind: 'code',
        description: 'Determine whether signup uses a corporate or personal domain',
        code: {
          operation: 'extract_domain',
          inputExpression: '{{trigger.body.email}}',
          outputKey: 'domain',
        },
      },
      {
        id: 'wait_enrich',
        name: 'Wait 30s Before Routing',
        kind: 'delay',
        description: 'Allow onboarding metadata to settle before CRM sync',
        delay: { amount: 30, unit: 's' },
      },
      {
        id: 'route_corp',
        name: 'Corporate Lead Check',
        kind: 'branch',
        description: 'Send corporate accounts directly to CRM; send self-serve users to welcome flow',
        branch: {
          matchMode: 'all',
          conditions: [
            {
              id: 'cond_corp',
              left: '{{steps.parse_domain.output.isCorporate}}',
              operator: 'equals',
              right: 'true',
            },
          ],
          trueLabel: 'Corporate Sales CRM',
          falseLabel: 'Self-Serve Welcome',
        },
        trueSteps: [
          {
            id: 'sync_crm',
            name: 'Upsert CRM Lead',
            kind: 'http',
            description: 'Push enriched lead to CRM endpoint',
            http: {
              method: 'POST',
              url: 'https://crm.example.local/api/leads',
              headers: [{ key: 'Content-Type', value: 'application/json' }],
              bodyTemplate: JSON.stringify(
                {
                  name: '{{trigger.body.name}}',
                  email: '{{trigger.body.email}}',
                  domain: '{{steps.parse_domain.output.domain}}',
                  teamSize: '{{trigger.body.teamSize}}',
                },
                null,
                2,
              ),
              mockStatus: 200,
              mockResponseJson: JSON.stringify({ leadId: 'LD-7781', owner: 'ae-west' }, null, 2),
            },
          },
        ],
        falseSteps: [
          {
            id: 'send_welcome',
            name: 'Emit Self-Serve Welcome',
            kind: 'output',
            description: 'Queue starter guide email for personal account signups',
            output: {
              channel: 'Email Digest',
              target: '{{trigger.body.email}}',
              messageTemplate: 'Welcome to Activepieces, {{trigger.body.name}}!',
              payloadFields: [{ key: 'track', value: 'self-serve' }],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'tpl_order_anomaly_alerting',
    name: 'Order Anomaly Alerting',
    description:
      'Monitor high-value order webhooks, compute net revenue after tax adjustment, filter unusually large orders, and alert fraud review.',
    category: 'Operations',
    tags: ['Webhook', 'Formula', 'Filter', 'Slack'],
    trigger: {
      id: 'trigger_order',
      name: 'Checkout Completed Webhook',
      kind: 'webhook',
      webhookMethod: 'POST',
      webhookPath: '/webhooks/orders/completed',
      samplePayload: {
        body: {
          orderId: 'ORD-55210',
          email: 'buyer@meridian-supply.co',
          subtotal: 3400,
          country: 'US',
        },
      },
    },
    steps: [
      {
        id: 'calc_with_tax',
        name: 'Estimate Gross with 8% Tax',
        kind: 'code',
        description: 'Apply deterministic tax multiplier formula',
        code: {
          operation: 'custom_formula',
          inputExpression: '{{trigger.body.subtotal}}',
          formula: 'input * 1.08',
          outputKey: 'grossTotal',
        },
      },
      {
        id: 'filter_high_order',
        name: 'Only Flag Orders > $2,500',
        kind: 'filter',
        description: 'Alert fraud ops only when gross order exceeds threshold',
        filter: {
          matchMode: 'all',
          conditions: [
            {
              id: 'cond_gross',
              left: '{{steps.calc_with_tax.output.grossTotal}}',
              operator: 'gt',
              right: '2500',
            },
          ],
        },
      },
      {
        id: 'alert_fraud_ops',
        name: 'Notify Risk Review Channel',
        kind: 'output',
        description: 'Send order summary to risk operations',
        output: {
          channel: 'Slack Alert',
          target: '#risk-review',
          messageTemplate:
            'High-value order {{trigger.body.orderId}} (${{steps.calc_with_tax.output.grossTotal}}) by {{trigger.body.email}}',
          payloadFields: [
            { key: 'orderId', value: '{{trigger.body.orderId}}' },
            { key: 'grossTotal', value: '{{steps.calc_with_tax.output.grossTotal}}' },
          ],
        },
      },
    ],
  },
];

export function instantiateTemplate(template: FlowTemplate): AutomationFlow {
  const now = new Date().toISOString();
  return {
    id: createId('flow'),
    name: template.name,
    description: template.description,
    enabled: true,
    category: template.category,
    createdAt: now,
    updatedAt: now,
    trigger: structuredClone(template.trigger),
    steps: structuredClone(template.steps),
  };
}

export function createInitialSeedFlows(): readonly AutomationFlow[] {
  const baseTime = '2026-12-18T14:00:00.000Z';
  const flagshipIds = [
    'flow_webhook_pipeline',
    'flow_daily_digest',
    'flow_feedback_triage',
    'flow_expense_classifier',
  ];

  return STARTER_TEMPLATES.slice(0, 4).map((tpl, idx) => ({
    id: flagshipIds[idx],
    name: tpl.name,
    description: tpl.description,
    enabled: idx !== 3,
    category: tpl.category,
    createdAt: baseTime,
    updatedAt: baseTime,
    trigger: structuredClone(tpl.trigger),
    steps: structuredClone(tpl.steps),
  }));
}

export function createInitialSeedRuns(
  flows: readonly AutomationFlow[],
): readonly FlowRunRecord[] {
  if (flows.length === 0) return [];
  const seeded: FlowRunRecord[] = [];
  if (flows[0]) {
    seeded.push({
      ...runFlowLocally(flows[0]),
      id: 'run_seed_webhook_1',
      startedAt: '2026-12-18T17:45:12.000Z',
      finishedAt: '2026-12-18T17:45:12.018Z',
    });
  }
  if (flows[2]) {
    seeded.push({
      ...runFlowLocally(flows[2]),
      id: 'run_seed_feedback_1',
      startedAt: '2026-12-18T16:20:05.000Z',
      finishedAt: '2026-12-18T16:20:05.014Z',
    });
  }
  return seeded;
}
