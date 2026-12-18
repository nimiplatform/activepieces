import { describe, expect, it } from 'vitest';
import {
  countFlowSteps,
  createDefaultStep,
  deleteStepFromFlow,
  exportFlowToJson,
  importFlowFromJson,
  insertStepInFlow,
  moveStepInSequence,
  runFlowLocally,
} from './engine';
import { interpolateValue, type ExpressionContext } from './expressions';
import { STARTER_TEMPLATES, instantiateTemplate } from './templates';
import type { AutomationFlow } from './types';

describe('expression interpolation engine', () => {
  const ctx: ExpressionContext = {
    trigger: {
      headers: { 'x-env': 'production' },
      body: {
        email: 'maya@acme.io',
        amount: 250,
        urgent: true,
        items: [
          { name: 'EC2', price: 142.5 },
          { name: 'S3', price: 28.75 },
        ],
      },
    },
    steps: {
      classify: { output: { urgency: 'high', slaMinutes: 15 } },
    },
    prev: { output: { total: 171.25 } },
  };

  it('preserves native JSON types for standalone expressions', () => {
    expect(interpolateValue('{{trigger.body.amount}}', ctx).value).toBe(250);
    expect(interpolateValue('{{trigger.body.urgent}}', ctx).value).toBe(true);
    expect(interpolateValue('{{trigger.body.items[0].price}}', ctx).value).toBe(142.5);
  });

  it('interpolates inline templates across trigger, step outputs, and shorthand paths', () => {
    const res = interpolateValue(
      '[{{trigger.headers.x-env}}] {{trigger.email}} -> {{steps.classify.output.urgency}} ({{prev.output.total}})',
      ctx,
    );
    expect(res.value).toBe('[production] maya@acme.io -> high (171.25)');
    expect(res.warnings).toHaveLength(0);
  });

  it('records warnings for unresolved expression paths without crashing', () => {
    const res = interpolateValue('Hello {{trigger.body.missingField}}', ctx);
    expect(res.value).toBe('Hello ');
    expect(res.warnings).toEqual(['Unresolved expression "{{trigger.body.missingField}}"']);
  });
});

describe('local step-by-step flow execution engine', () => {
  it('runs all four flagship starter templates end-to-end with zero errors', () => {
    for (const tpl of STARTER_TEMPLATES.slice(0, 4)) {
      const flow = instantiateTemplate(tpl);
      const run = runFlowLocally(flow);
      expect(run.status).toBe('succeeded');
      expect(run.stepsFailed).toBe(0);
      expect(run.stepsPassed).toBeGreaterThan(0);
      expect(run.durationMs).toBeGreaterThan(0);
    }
  });

  it('halts downstream steps as skipped when a filter condition fails', () => {
    const webhookTpl = STARTER_TEMPLATES[0];
    const flow = instantiateTemplate(webhookTpl);
    const run = runFlowLocally(flow, {
      headers: { 'x-env': 'staging' },
      body: {
        eventId: 'evt_low',
        email: 'user@acme.io',
        customerTier: 'standard',
        priority: 'low',
        subject: 'Routine ping',
        amountUsd: 10,
      },
    });

    expect(run.status).toBe('filtered');
    const filterTrace = run.traces.find((t) => t.stepId === 'filter_priority');
    expect(filterTrace?.status).toBe('filtered');
    const branchTrace = run.traces.find((t) => t.stepId === 'branch_tier');
    expect(branchTrace?.status).toBe('skipped');
    expect(run.stepsSkipped).toBeGreaterThanOrEqual(3);
  });

  it('routes Branch steps down trueSteps or falseSteps deterministically', () => {
    const flow = instantiateTemplate(STARTER_TEMPLATES[0]);

    // Enterprise -> True branch
    const runTrue = runFlowLocally(flow);
    expect(runTrue.status).toBe('succeeded');
    expect(runTrue.traces.find((t) => t.stepId === 'branch_tier')?.branchTaken).toBe('true');
    expect(runTrue.traces.find((t) => t.stepId === 'notify_slack')?.status).toBe('succeeded');
    expect(runTrue.traces.find((t) => t.stepId === 'log_standard')?.status).toBe('skipped');

    // Standard -> False branch
    const runFalse = runFlowLocally(flow, {
      headers: { 'x-env': 'production' },
      body: {
        eventId: 'evt_std',
        email: 'dev@smallco.io',
        customerTier: 'standard',
        priority: 'high',
        subject: 'Standard customer alert',
        amountUsd: 99,
      },
    });
    expect(runFalse.status).toBe('succeeded');
    expect(runFalse.traces.find((t) => t.stepId === 'branch_tier')?.branchTaken).toBe('false');
    expect(runFalse.traces.find((t) => t.stepId === 'log_standard')?.status).toBe('succeeded');
    expect(runFalse.traces.find((t) => t.stepId === 'notify_slack')?.status).toBe('skipped');
  });

  it('marks run failed and skips downstream steps on simulated HTTP 500 error', () => {
    const flow: AutomationFlow = {
      id: 'flow_http_err',
      name: 'HTTP Error Test',
      description: 'Tests simulated HTTP failure handling',
      enabled: true,
      category: 'Test',
      createdAt: '2026-12-18T00:00:00Z',
      updatedAt: '2026-12-18T00:00:00Z',
      trigger: {
        id: 't1',
        name: 'Webhook',
        kind: 'webhook',
        samplePayload: { body: { id: 1 } },
      },
      steps: [
        {
          id: 'http_fail',
          name: 'Failing CRM Call',
          kind: 'http',
          http: {
            method: 'POST',
            url: 'https://crm.example.local/fail',
            headers: [],
            bodyTemplate: '{"id": {{trigger.body.id}}}',
            mockStatus: 500,
            mockResponseJson: '{"error":"upstream unavailable"}',
          },
        },
        createDefaultStep('output'),
      ],
    };

    const run = runFlowLocally(flow);
    expect(run.status).toBe('failed');
    expect(run.stepsFailed).toBe(1);
    expect(run.stepsSkipped).toBe(1);
    expect(run.errorSummary).toContain('500');
  });

  it('executes code helpers deterministically (sum_items, categorize_expense, custom_formula)', () => {
    const expenseFlow = instantiateTemplate(STARTER_TEMPLATES[3]);
    const run = runFlowLocally(expenseFlow);
    expect(run.status).toBe('succeeded');
    const sumTrace = run.traces.find((t) => t.stepId === 'sum_receipt');
    expect((sumTrace?.output as { total: number }).total).toBe(171.25);
    const glTrace = run.traces.find((t) => t.stepId === 'classify_gl');
    expect((glTrace?.output as { category: string; glCode: string }).category).toBe(
      'Expenses:Software:Cloud',
    );

    const orderFlow = instantiateTemplate(STARTER_TEMPLATES[5]);
    const orderRun = runFlowLocally(orderFlow);
    const taxTrace = orderRun.traces.find((t) => t.stepId === 'calc_with_tax');
    expect((taxTrace?.output as { grossTotal: number }).grossTotal).toBe(3672);
  });
});

describe('flow JSON import/export and tree mutations', () => {
  it('round-trips a branching flow via exportFlowToJson and importFlowFromJson', () => {
    const original = instantiateTemplate(STARTER_TEMPLATES[0]);
    const exported = exportFlowToJson(original);
    const imported = importFlowFromJson(exported);

    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.flow.name).toBe(original.name);
    expect(countFlowSteps(imported.flow.steps)).toBe(countFlowSteps(original.steps));

    const run = runFlowLocally(imported.flow);
    expect(run.status).toBe('succeeded');
  });

  it('rejects invalid JSON or incomplete flow payloads cleanly', () => {
    expect(importFlowFromJson('{bad json').ok).toBe(false);
    expect(importFlowFromJson('{"name":"No Steps","trigger":{"kind":"webhook"},"steps":[]}').ok).toBe(false);
    expect(importFlowFromJson('{"steps":[]}').ok).toBe(false);
  });

  it('inserts into branch children, reorders, and deletes steps cleanly', () => {
    const flow = instantiateTemplate(STARTER_TEMPLATES[0]);
    const initialCount = countFlowSteps(flow.steps);
    const extraStep = createDefaultStep('delay');

    const withInserted = insertStepInFlow(flow.steps, extraStep, {
      parentBranchId: 'branch_tier',
      branchSide: 'false',
      index: 0,
    });
    expect(countFlowSteps(withInserted)).toBe(initialCount + 1);

    const moved = moveStepInSequence(withInserted, extraStep.id, 'down');
    const branchNode = moved.find((s) => s.id === 'branch_tier');
    expect(branchNode?.falseSteps?.[1]?.id).toBe(extraStep.id);

    const deleted = deleteStepFromFlow(moved, extraStep.id);
    expect(countFlowSteps(deleted)).toBe(initialCount);
  });
});
