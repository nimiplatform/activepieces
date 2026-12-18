import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FLOWS_STORAGE_KEY, RUNS_STORAGE_KEY } from '@/flow/storage';

const requireNimiRuntimeMock = vi.fn();

vi.mock('@nimiplatform/app-shell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nimiplatform/app-shell')>();
  return {
    ...actual,
    requireNimiRuntime: (...args: unknown[]) => requireNimiRuntimeMock(...args),
  };
});

import { App } from '@/App';

describe('Activepieces Nimi v2 adaptation & UI behavior', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.body.innerHTML = '';
    requireNimiRuntimeMock.mockReset();
  });

  it('mounts cleanly in guest-preview without permanent model-pill or startup requireNimiRuntime calls', () => {
    render(<App />);

    expect(screen.getByTestId('ap-nav-flows')).toBeInTheDocument();
    expect(screen.getByTestId('ap-nav-runs')).toBeInTheDocument();
    expect(screen.getByTestId('ap-nav-templates')).toBeInTheDocument();
    expect(screen.getByTestId('ap-flow-count')).toHaveTextContent('4');
    expect(screen.getByTestId('ap-run-flow-btn')).toBeInTheDocument();
    expect(screen.getByTestId('ap-open-ai-btn')).toBeInTheDocument();

    // Model pill must NOT appear outside the on-demand AI drawer
    expect(document.querySelector('nimi-model-pill')).toBeNull();
    expect(requireNimiRuntimeMock).not.toHaveBeenCalled();
  });

  it('executes active flow locally and logs the run in Runs history', () => {
    render(<App />);

    fireEvent.click(screen.getByTestId('ap-run-flow-btn'));
    expect(screen.getByText('Latest Simulation Run')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('ap-nav-runs'));
    expect(screen.getByText('Simulation Runs')).toBeInTheDocument();
  });

  it('instantiates a template from Templates gallery and updates flow count', () => {
    render(<App />);
    expect(screen.getByTestId('ap-flow-count')).toHaveTextContent('4');

    fireEvent.click(screen.getByTestId('ap-nav-templates'));
    const useButtons = screen.getAllByRole('button', { name: /Use Template/i });
    expect(useButtons.length).toBeGreaterThanOrEqual(4);

    fireEvent.click(useButtons[1]);
    expect(screen.getByTestId('ap-flow-count')).toHaveTextContent('5');
  });

  it('retains all local flows, edits, and runs across transient Nimi disconnect (retained: true)', () => {
    const shell = document.createElement('nimi-shell');
    shell.setAttribute('app-id', 'io.github.nimiplatform.activepieces');
    document.body.appendChild(shell);

    render(<App />);
    const nameInput = screen.getByLabelText('Flow name') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'My Retained Automation Flow' } });
    fireEvent.click(screen.getByTestId('ap-run-flow-btn'));

    // Simulate transient disconnect event from `<nimi-shell>`
    shell.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: {
          scope: null,
          viewKey: 'transient',
          retained: true,
          reason: 'transient-disconnect',
        },
      }),
    );

    expect((screen.getByLabelText('Flow name') as HTMLInputElement).value).toBe(
      'My Retained Automation Flow',
    );
    expect(screen.getByTestId('ap-flow-count')).toHaveTextContent('4');
    expect(window.localStorage.getItem(FLOWS_STORAGE_KEY)).toContain(
      'My Retained Automation Flow',
    );
    expect(window.localStorage.getItem(RUNS_STORAGE_KEY)).toContain(
      'My Retained Automation Flow',
    );
  });

  it('opens AI Flow Architect drawer with exclusive flow_architect model pill and creates a generated flow', async () => {
    const mockFlowJson = JSON.stringify({
      name: 'AI Support Ticket Escalation',
      description: 'Generated from natural language goal',
      category: 'Customer Support',
      trigger: {
        id: 'trigger_1',
        name: 'Ticket Webhook',
        kind: 'webhook',
        webhookMethod: 'POST',
        webhookPath: '/webhooks/support',
        samplePayload: {
          body: {
            ticketId: 'TCK-777',
            email: 'vip@acme.io',
            subject: 'Critical outage on billing',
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
            inputExpression: '{{trigger.body.subject}}',
            outputKey: 'urgency',
          },
        },
        {
          id: 'slack_1',
          name: 'Send Slack Alert',
          kind: 'output',
          output: {
            channel: 'Slack Alert',
            target: '#support-urgent',
            messageTemplate:
              'Ticket {{trigger.body.ticketId}} ({{steps.classify_1.output.urgency}})',
            payloadFields: [],
          },
        },
      ],
    });

    const controller = new AbortController();
    requireNimiRuntimeMock.mockResolvedValue({
      ok: true,
      scope: {
        signal: controller.signal,
        client: {
          ai: {
            text: {
              streamTurn: vi.fn().mockResolvedValue({
                cancel: vi.fn().mockResolvedValue(undefined),
                async *[Symbol.asyncIterator]() {
                  yield { type: 'delta', text: `\`\`\`json\n${mockFlowJson}\n\`\`\`` };
                  yield { type: 'completed' };
                },
              }),
            },
          },
        },
      },
    });

    render(<App />);
    fireEvent.click(screen.getByTestId('ap-open-ai-btn'));

    const drawer = screen.getByTestId('ap-ai-drawer');
    expect(drawer).toBeInTheDocument();

    const pill = drawer.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe('flow_architect');

    fireEvent.click(screen.getByTestId('ap-ai-sample-btn'));
    expect((screen.getByTestId('ap-ai-input') as HTMLTextAreaElement).value).toContain(
      'support ticket',
    );

    fireEvent.click(screen.getByTestId('ap-ai-generate-btn'));
    const createBtn = await screen.findByTestId('ap-ai-create-btn');
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('ap-ai-drawer')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('ap-flow-count')).toHaveTextContent('5');
    expect((screen.getByLabelText('Flow name') as HTMLInputElement).value).toBe(
      'AI Support Ticket Escalation',
    );
  });

  it('displays ap-ai-error cleanly when AI response fails validation', async () => {
    const controller = new AbortController();
    requireNimiRuntimeMock.mockResolvedValue({
      ok: true,
      scope: {
        signal: controller.signal,
        client: {
          ai: {
            text: {
              streamTurn: vi.fn().mockResolvedValue({
                cancel: vi.fn().mockResolvedValue(undefined),
                async *[Symbol.asyncIterator]() {
                  yield { type: 'delta', text: 'Not a valid JSON workflow' };
                  yield { type: 'completed' };
                },
              }),
            },
          },
        },
      },
    });

    render(<App />);
    fireEvent.click(screen.getByTestId('ap-open-ai-btn'));
    fireEvent.click(screen.getByTestId('ap-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('ap-ai-generate-btn'));

    const errBanner = await screen.findByTestId('ap-ai-error');
    expect(errBanner).toBeInTheDocument();
    expect(errBanner).toHaveTextContent(/JSON/i);
  });
});
