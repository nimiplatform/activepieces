export type TriggerKind = 'webhook' | 'schedule' | 'manual';

export type StepKind =
  | 'transform'
  | 'code'
  | 'filter'
  | 'branch'
  | 'http'
  | 'ai_prompt'
  | 'delay'
  | 'output';

export type ConditionOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'exists'
  | 'is_empty'
  | 'regex';

export interface FlowCondition {
  readonly id: string;
  readonly left: string;
  readonly operator: ConditionOperator;
  readonly right: string;
}

export interface FlowTrigger {
  readonly id: string;
  readonly name: string;
  readonly kind: TriggerKind;
  readonly webhookMethod?: 'POST' | 'GET' | 'PUT';
  readonly webhookPath?: string;
  readonly cronExpression?: string;
  readonly timezone?: string;
  readonly samplePayload: Record<string, unknown>;
}

export type CodeOperation =
  | 'classify_urgency'
  | 'score_sentiment'
  | 'sum_items'
  | 'extract_domain'
  | 'format_digest'
  | 'categorize_expense'
  | 'custom_formula';

export interface TransformStepConfig {
  readonly mode: 'pick' | 'merge';
  readonly mappings: readonly { readonly key: string; readonly value: string }[];
}

export interface CodeStepConfig {
  readonly operation: CodeOperation;
  readonly inputExpression: string;
  readonly formula?: string;
  readonly outputKey?: string;
}

export interface FilterStepConfig {
  readonly matchMode: 'all' | 'any';
  readonly conditions: readonly FlowCondition[];
}

export interface BranchStepConfig {
  readonly matchMode: 'all' | 'any';
  readonly conditions: readonly FlowCondition[];
  readonly trueLabel: string;
  readonly falseLabel: string;
}

export interface HttpStepConfig {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  readonly url: string;
  readonly headers: readonly { readonly key: string; readonly value: string }[];
  readonly bodyTemplate: string;
  readonly mockStatus: number;
  readonly mockResponseJson: string;
}

export interface AiPromptStepConfig {
  readonly promptTemplate: string;
  readonly outputFormat: 'text' | 'json';
  readonly systemRole?: string;
}

export interface DelayStepConfig {
  readonly amount: number;
  readonly unit: 'ms' | 's' | 'm' | 'h';
}

export interface OutputStepConfig {
  readonly channel:
    | 'Slack Alert'
    | 'CRM Log'
    | 'Email Digest'
    | 'Accounting Ledger'
    | 'Webhook Response'
    | 'Console Output';
  readonly target: string;
  readonly messageTemplate: string;
  readonly payloadFields: readonly { readonly key: string; readonly value: string }[];
}

export interface FlowStep {
  readonly id: string;
  readonly name: string;
  readonly kind: StepKind;
  readonly description?: string;
  readonly transform?: TransformStepConfig;
  readonly code?: CodeStepConfig;
  readonly filter?: FilterStepConfig;
  readonly branch?: BranchStepConfig;
  readonly http?: HttpStepConfig;
  readonly aiPrompt?: AiPromptStepConfig;
  readonly delay?: DelayStepConfig;
  readonly output?: OutputStepConfig;
  readonly trueSteps?: readonly FlowStep[];
  readonly falseSteps?: readonly FlowStep[];
}

export interface AutomationFlow {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly enabled: boolean;
  readonly category: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly trigger: FlowTrigger;
  readonly steps: readonly FlowStep[];
}

export type StepRunStatus = 'succeeded' | 'failed' | 'filtered' | 'skipped';
export type FlowRunStatus = 'succeeded' | 'failed' | 'filtered';

export interface StepRunTrace {
  readonly stepId: string;
  readonly stepName: string;
  readonly kind: StepKind | 'trigger';
  readonly status: StepRunStatus;
  readonly durationMs: number;
  readonly input: unknown;
  readonly output: unknown;
  readonly branchTaken?: 'true' | 'false';
  readonly warnings: readonly string[];
  readonly error?: string;
}

export interface FlowRunRecord {
  readonly id: string;
  readonly flowId: string;
  readonly flowName: string;
  readonly status: FlowRunStatus;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly durationMs: number;
  readonly triggerPayload: Record<string, unknown>;
  readonly stepsExecuted: number;
  readonly stepsPassed: number;
  readonly stepsFailed: number;
  readonly stepsSkipped: number;
  readonly errorSummary: string | null;
  readonly traces: readonly StepRunTrace[];
}

export interface FlowTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly tags: readonly string[];
  readonly trigger: FlowTrigger;
  readonly steps: readonly FlowStep[];
}

export interface ExportedFlowEnvelope {
  readonly format: 'activepieces.nimi.flow.v1';
  readonly exportedAt: string;
  readonly flow: Omit<AutomationFlow, 'id' | 'createdAt' | 'updatedAt'> & {
    readonly id?: string;
  };
}
