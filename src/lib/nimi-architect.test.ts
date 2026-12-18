import { describe, expect, it, vi } from 'vitest';
import { runFlowLocally } from '@/flow/engine';
import { STARTER_TEMPLATES, instantiateTemplate } from '@/flow/templates';
import { SLOT_FLOW_ARCHITECT, streamFlowArchitectTurn } from './nimi-adapter';
import {
  SAMPLE_ARCHITECT_PROMPT,
  buildFlowDebuggerMessages,
  buildFlowGeneratorMessages,
  parseDebugReview,
  parseGeneratedFlow,
} from './nimi-architect';

describe('AI Flow Architect parser and prompts', () => {
  it('builds generator messages referencing flow_architect schema and user goal', () => {
    const msgs = buildFlowGeneratorMessages(SAMPLE_ARCHITECT_PROMPT);
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(msgs[1].text).toContain('support ticket');
  });

  it('parses fenced JSON AI workflow into an immediately runnable flow', () => {
    const llmReply = [
      'Here is your automation workflow:',
      '```json',
      JSON.stringify({
        name: 'Urgent Support Ticket Router',
        description: 'Classifies tickets, filters high priority, sends Slack alert, logs CRM.',
        category: 'Customer Support',
        trigger: {
          id: 'trig_ticket',
          name: 'Support Ticket Webhook',
          kind: 'webhook',
          webhookMethod: 'POST',
          webhookPath: '/webhooks/tickets',
          samplePayload: {
            body: {
              ticketId: 'TCK-99',
              email: 'cto@client.io',
              subject: 'Critical outage on checkout API',
            },
          },
        },
        steps: [
          {
            id: 'classify',
            name: 'Classify Urgency',
            kind: 'code',
            code: {
              operation: 'classify_urgency',
              inputExpression: '{{trigger.body.subject}}',
              outputKey: 'urgency',
            },
          },
          {
            id: 'only_high',
            name: 'Filter High Priority',
            kind: 'filter',
            filter: {
              matchMode: 'all',
              conditions: [
                {
                  id: 'c1',
                  left: '{{steps.classify.output.urgency}}',
                  operator: 'equals',
                  right: 'high',
                },
              ],
            },
          },
          {
            id: 'slack_alert',
            name: 'Post Slack Alert',
            kind: 'output',
            output: {
              channel: 'Slack Alert',
              target: '#urgent-support',
              messageTemplate: 'Ticket {{trigger.body.ticketId}}: {{trigger.body.subject}}',
              payloadFields: [{ key: 'email', value: '{{trigger.body.email}}' }],
            },
          },
        ],
      }),
      '```',
    ].join('\n');

    const parsed = parseGeneratedFlow(llmReply);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const run = runFlowLocally(parsed.flow);
    expect(run.status).toBe('succeeded');
    expect(run.stepsPassed).toBe(3);
  });

  it('returns an explicit error when AI response lacks valid workflow JSON', () => {
    const res = parseGeneratedFlow('Sorry, I cannot build that right now.');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain('JSON');
    }
  });

  it('builds debugger snapshot and parses structured review findings', () => {
    const flow = instantiateTemplate(STARTER_TEMPLATES[0]);
    const latestRun = runFlowLocally(flow);
    const msgs = buildFlowDebuggerMessages(flow, latestRun);
    expect(msgs[1].text).toContain(flow.name);

    const review = parseDebugReview(
      [
        'Overall the flow executes cleanly, with two resilience improvements.',
        '```json',
        JSON.stringify([
          {
            title: 'Add fallback path for missing email',
            category: 'error-path',
            severity: 'high',
            stepId: 'filter_priority',
            detail: 'Events without email are silently halted.',
            suggestion: 'Route missing email events to a dead-letter output step.',
          },
          {
            title: 'Verify x-env header expression',
            category: 'expression',
            severity: 'medium',
            detail: 'Header casing should stay consistent across webhook producers.',
            suggestion: 'Normalize header names inside the first transform step.',
          },
        ]),
        '```',
      ].join('\n'),
    );

    expect(review.summary).toContain('resilience improvements');
    expect(review.findings).toHaveLength(2);
    expect(review.findings[0].category).toBe('error-path');
    expect(review.findings[1].category).toBe('expression');
  });
});

describe('streamFlowArchitectTurn adapter', () => {
  it('returns connection-required cleanly when Nimi runtime is disconnected', async () => {
    const requireRuntimeFn = vi.fn().mockResolvedValue({
      ok: false,
      reason: 'disconnected',
      reasonCode: 'APP_RUNTIME_CONNECTION_REQUIRED',
      prompted: true,
    });

    const result = await streamFlowArchitectTurn({
      feature: 'AI Flow Architect',
      messages: [{ role: 'user', text: 'Build a flow' }],
      onDelta: vi.fn(),
      requireRuntimeFn,
    });

    expect(result).toEqual({ status: 'connection-required' });
    expect(requireRuntimeFn).toHaveBeenCalledWith(
      expect.objectContaining({
        slotId: SLOT_FLOW_ARCHITECT,
        action: 'ai',
      }),
    );
  });

  it('streams deltas and completes using flow_architect slot', async () => {
    const controller = new AbortController();
    const onDelta = vi.fn();

    const mockStream = {
      cancel: vi.fn().mockResolvedValue(undefined),
      async *[Symbol.asyncIterator]() {
        yield { type: 'delta', text: '{"name":' };
        yield { type: 'delta', text: '"Demo"}' };
        yield { type: 'completed' };
      },
    };

    const requireRuntimeFn = vi.fn().mockResolvedValue({
      ok: true,
      scope: {
        signal: controller.signal,
        client: {
          ai: {
            text: {
              streamTurn: vi.fn().mockResolvedValue(mockStream),
            },
          },
        },
      },
    });

    const result = await streamFlowArchitectTurn({
      feature: 'AI Flow Architect',
      messages: [{ role: 'user', text: 'Build a flow' }],
      onDelta,
      requireRuntimeFn,
    });

    expect(result).toEqual({ status: 'completed', text: '{"name":"Demo"}' });
    expect(onDelta).toHaveBeenCalledTimes(2);
  });
});
