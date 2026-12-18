import {
  BellRing,
  Clock,
  Code2,
  Filter,
  GitBranch,
  Globe,
  Play,
  Shuffle,
  Sparkles,
  Timer,
  Webhook,
} from 'lucide-react';
import type { FlowStep, FlowTrigger, StepKind, TriggerKind } from '@/flow/types';

export interface StepVisualMeta {
  readonly kind: StepKind;
  readonly label: string;
  readonly shortDesc: string;
  readonly bgClass: string;
  readonly textClass: string;
  readonly borderClass: string;
  readonly icon: typeof Shuffle;
}

export const STEP_META: Readonly<Record<StepKind, StepVisualMeta>> = {
  transform: {
    kind: 'transform',
    label: 'Transform JSON',
    shortDesc: 'Map fields with {{expressions}}',
    bgClass: 'bg-emerald-500/12',
    textClass: 'text-emerald-600 dark:text-emerald-400',
    borderClass: 'border-emerald-500/30',
    icon: Shuffle,
  },
  code: {
    kind: 'code',
    label: 'Code Helper',
    shortDesc: 'Sentiment, urgency, sum & formulas',
    bgClass: 'bg-indigo-500/12',
    textClass: 'text-indigo-600 dark:text-indigo-400',
    borderClass: 'border-indigo-500/30',
    icon: Code2,
  },
  filter: {
    kind: 'filter',
    label: 'Filter',
    shortDesc: 'Continue only if conditions pass',
    bgClass: 'bg-amber-500/12',
    textClass: 'text-amber-600 dark:text-amber-400',
    borderClass: 'border-amber-500/30',
    icon: Filter,
  },
  branch: {
    kind: 'branch',
    label: 'Branch',
    shortDesc: 'Split into True / False paths',
    bgClass: 'bg-orange-500/12',
    textClass: 'text-orange-600 dark:text-orange-400',
    borderClass: 'border-orange-500/30',
    icon: GitBranch,
  },
  http: {
    kind: 'http',
    label: 'HTTP Request',
    shortDesc: 'Simulated webhook or REST call',
    bgClass: 'bg-sky-500/12',
    textClass: 'text-sky-600 dark:text-sky-400',
    borderClass: 'border-sky-500/30',
    icon: Globe,
  },
  ai_prompt: {
    kind: 'ai_prompt',
    label: 'AI Prompt',
    shortDesc: 'Synthesize or draft text from data',
    bgClass: 'bg-violet-500/15',
    textClass: 'text-violet-600 dark:text-violet-400',
    borderClass: 'border-violet-500/35',
    icon: Sparkles,
  },
  delay: {
    kind: 'delay',
    label: 'Delay',
    shortDesc: 'Pause flow for a set interval',
    bgClass: 'bg-slate-500/12',
    textClass: 'text-slate-600 dark:text-slate-300',
    borderClass: 'border-slate-500/30',
    icon: Timer,
  },
  output: {
    kind: 'output',
    label: 'Output / Notify',
    shortDesc: 'Emit Slack, CRM, Digest or Ledger',
    bgClass: 'bg-teal-500/12',
    textClass: 'text-teal-600 dark:text-teal-400',
    borderClass: 'border-teal-500/30',
    icon: BellRing,
  },
};

export const STEP_KIND_ORDER: readonly StepKind[] = [
  'transform',
  'code',
  'filter',
  'branch',
  'http',
  'ai_prompt',
  'delay',
  'output',
];

export function getTriggerMeta(kind: TriggerKind) {
  switch (kind) {
    case 'webhook':
      return {
        label: 'Webhook Trigger',
        icon: Webhook,
        badge: 'WEBHOOK',
      };
    case 'schedule':
      return {
        label: 'Schedule Trigger',
        icon: Clock,
        badge: 'SCHEDULE',
      };
    case 'manual':
      return {
        label: 'Manual Trigger',
        icon: Play,
        badge: 'MANUAL',
      };
  }
}

export function summarizeTrigger(trigger: FlowTrigger): string {
  if (trigger.kind === 'webhook') {
    return `${trigger.webhookMethod ?? 'POST'} ${trigger.webhookPath ?? '/webhooks/inbound'}`;
  }
  if (trigger.kind === 'schedule') {
    return `${trigger.cronExpression ?? '0 9 * * *'} (${trigger.timezone ?? 'UTC'})`;
  }
  return 'On-demand JSON payload';
}

export function summarizeStep(step: FlowStep): string {
  switch (step.kind) {
    case 'transform': {
      const count = step.transform?.mappings.length ?? 0;
      return `${count} mapped ${count === 1 ? 'field' : 'fields'} (${step.transform?.mode ?? 'pick'})`;
    }
    case 'code':
      return `${step.code?.operation ?? 'custom_formula'} → ${step.code?.outputKey ?? 'result'}`;
    case 'filter': {
      const c = step.filter?.conditions[0];
      if (!c) return 'Pass all events';
      return `${c.left} ${c.operator} ${c.right}`.trim();
    }
    case 'branch': {
      const c = step.branch?.conditions[0];
      if (!c) return 'True / False router';
      return `If ${c.left} ${c.operator} ${c.right}`.trim();
    }
    case 'http':
      return `${step.http?.method ?? 'POST'} ${step.http?.url ?? ''}`;
    case 'ai_prompt': {
      const tpl = step.aiPrompt?.promptTemplate ?? '';
      return tpl.length > 52 ? `${tpl.slice(0, 49)}...` : tpl || 'AI Prompt template';
    }
    case 'delay':
      return `Wait ${step.delay?.amount ?? 5}${step.delay?.unit ?? 'm'} (simulated)`;
    case 'output':
      return `${step.output?.channel ?? 'Output'} → ${step.output?.target ?? ''}`;
  }
}
