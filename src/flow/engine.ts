import {
  interpolateValue,
  type ExpressionContext,
} from './expressions';
import type {
  AiPromptStepConfig,
  AutomationFlow,
  CodeStepConfig,
  ExportedFlowEnvelope,
  FlowCondition,
  FlowRunRecord,
  FlowRunStatus,
  FlowStep,
  HttpStepConfig,
  OutputStepConfig,
  StepKind,
  StepRunTrace,
  TransformStepConfig,
} from './types';

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function roundMs(delta: number): number {
  return Math.max(1, Math.round(delta * 10) / 10);
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Evaluates a single Filter / Branch condition deterministically.
 */
export function evaluateCondition(
  condition: FlowCondition,
  context: ExpressionContext,
): { readonly matched: boolean; readonly leftValue: unknown; readonly rightValue: unknown; readonly warnings: readonly string[] } {
  const leftRes = interpolateValue(condition.left, context);
  const rightRes = interpolateValue(condition.right, context);
  const warnings = [...leftRes.warnings, ...rightRes.warnings];
  const lv = leftRes.value;
  const rv = rightRes.value;

  const leftStr = lv === undefined || lv === null ? '' : String(lv);
  const rightStr = rv === undefined || rv === null ? '' : String(rv);
  const leftNum = Number(lv);
  const rightNum = Number(rv);

  let matched = false;
  switch (condition.operator) {
    case 'equals':
      matched =
        lv === rv ||
        leftStr.trim().toLowerCase() === rightStr.trim().toLowerCase();
      break;
    case 'not_equals':
      matched =
        lv !== rv &&
        leftStr.trim().toLowerCase() !== rightStr.trim().toLowerCase();
      break;
    case 'contains':
      matched = leftStr.toLowerCase().includes(rightStr.toLowerCase());
      break;
    case 'not_contains':
      matched = !leftStr.toLowerCase().includes(rightStr.toLowerCase());
      break;
    case 'gt':
      matched = Number.isFinite(leftNum) && Number.isFinite(rightNum) && leftNum > rightNum;
      break;
    case 'gte':
      matched = Number.isFinite(leftNum) && Number.isFinite(rightNum) && leftNum >= rightNum;
      break;
    case 'lt':
      matched = Number.isFinite(leftNum) && Number.isFinite(rightNum) && leftNum < rightNum;
      break;
    case 'lte':
      matched = Number.isFinite(leftNum) && Number.isFinite(rightNum) && leftNum <= rightNum;
      break;
    case 'exists':
      matched = lv !== undefined && lv !== null && leftStr.trim() !== '';
      break;
    case 'is_empty':
      matched =
        lv === undefined ||
        lv === null ||
        leftStr.trim() === '' ||
        (Array.isArray(lv) && lv.length === 0);
      break;
    case 'regex':
      try {
        matched = new RegExp(rightStr, 'i').test(leftStr);
      } catch {
        warnings.push(`Invalid regular expression "${rightStr}"`);
        matched = false;
      }
      break;
  }

  return { matched, leftValue: lv, rightValue: rv, warnings };
}

export function evaluateConditionGroup(
  conditions: readonly FlowCondition[],
  matchMode: 'all' | 'any',
  context: ExpressionContext,
): {
  readonly passed: boolean;
  readonly details: readonly {
    readonly left: string;
    readonly operator: string;
    readonly right: string;
    readonly leftValue: unknown;
    readonly rightValue: unknown;
    readonly matched: boolean;
  }[];
  readonly warnings: readonly string[];
} {
  if (conditions.length === 0) {
    return { passed: true, details: [], warnings: [] };
  }

  const warnings: string[] = [];
  const details = conditions.map((c) => {
    const res = evaluateCondition(c, context);
    warnings.push(...res.warnings);
    return {
      left: c.left,
      operator: c.operator,
      right: c.right,
      leftValue: res.leftValue,
      rightValue: res.rightValue,
      matched: res.matched,
    };
  });

  const passed =
    matchMode === 'any'
      ? details.some((d) => d.matched)
      : details.every((d) => d.matched);

  return { passed, details, warnings };
}

/**
 * Evaluates a safe, deterministic formula without `eval` or `Function`.
 * Supports basic binary arithmetic (`+`, `-`, `*`, `/`) and helper calls:
 * `uppercase(val)`, `lowercase(val)`, `wordCount(val)`, `length(val)`, `round(val)`.
 */
export function evaluateSafeFormula(formula: string, inputVal: unknown): unknown {
  const trimmed = formula.trim();
  const strVal = inputVal === undefined || inputVal === null ? '' : String(inputVal);

  if (!trimmed || trimmed === 'identity') {
    return inputVal;
  }
  if (/^uppercase\b/i.test(trimmed)) return strVal.toUpperCase();
  if (/^lowercase\b/i.test(trimmed)) return strVal.toLowerCase();
  if (/^trim\b/i.test(trimmed)) return strVal.trim();
  if (/^wordCount\b/i.test(trimmed)) {
    return strVal.trim() ? strVal.trim().split(/\s+/).length : 0;
  }
  if (/^length\b/i.test(trimmed)) {
    return Array.isArray(inputVal) ? inputVal.length : strVal.length;
  }
  if (/^round\b/i.test(trimmed)) {
    const n = Number(inputVal);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  }

  // Safe arithmetic like `input * 1.08` or `input + 25`
  const arith = trimmed.match(/^input\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)$/i);
  if (arith) {
    const base = Number(inputVal);
    const operand = Number(arith[2]);
    if (!Number.isFinite(base) || !Number.isFinite(operand)) return 0;
    switch (arith[1]) {
      case '+':
        return Math.round((base + operand) * 100) / 100;
      case '-':
        return Math.round((base - operand) * 100) / 100;
      case '*':
        return Math.round(base * operand * 100) / 100;
      case '/':
        return operand === 0 ? 0 : Math.round((base / operand) * 100) / 100;
    }
  }

  return strVal;
}

function executeCodeStep(
  config: CodeStepConfig,
  context: ExpressionContext,
): { readonly input: unknown; readonly output: Record<string, unknown>; readonly warnings: readonly string[] } {
  const resolved = interpolateValue(config.inputExpression, context);
  const raw = resolved.value;
  const outputKey = config.outputKey?.trim() || 'result';

  switch (config.operation) {
    case 'classify_urgency': {
      const text = (typeof raw === 'string' ? raw : JSON.stringify(raw ?? '')).toLowerCase();
      const urgentKeywords = ['outage', 'down', 'critical', 'urgent', 'breach', 'payment failed', 'billing error', 'blocked', 'p0', 'p1'];
      const mediumKeywords = ['slow', 'bug', 'issue', 'delay', 'refund', 'retry', 'stuck'];
      const matchedUrgent = urgentKeywords.filter((k) => text.includes(k));
      const matchedMedium = mediumKeywords.filter((k) => text.includes(k));
      const urgency = matchedUrgent.length > 0 ? 'high' : matchedMedium.length > 0 ? 'medium' : 'low';
      const slaMinutes = urgency === 'high' ? 15 : urgency === 'medium' ? 120 : 1440;
      return {
        input: { value: raw, operation: config.operation },
        output: {
          [outputKey]: urgency,
          urgency,
          slaMinutes,
          matchedSignals: matchedUrgent.length > 0 ? matchedUrgent : matchedMedium,
        },
        warnings: resolved.warnings,
      };
    }

    case 'score_sentiment': {
      const text = (typeof raw === 'string' ? raw : JSON.stringify(raw ?? '')).toLowerCase();
      const negTerms = ['broken', 'crash', 'terrible', 'frustrated', 'unusable', 'slow', 'angry', 'cancel', 'bug', 'lost', 'failed'];
      const posTerms = ['love', 'great', 'awesome', 'fast', 'helpful', 'smooth', 'excellent', 'thank', 'happy', 'clean'];
      const negHits = negTerms.filter((t) => text.includes(t));
      const posHits = posTerms.filter((t) => text.includes(t));
      const score = Math.max(-1, Math.min(1, Number(((posHits.length - negHits.length * 1.2) / 3).toFixed(2))));
      const label = score <= -0.25 ? 'negative' : score >= 0.25 ? 'positive' : 'neutral';
      const priority = label === 'negative' ? 'high' : label === 'neutral' ? 'medium' : 'normal';
      return {
        input: { value: raw, operation: config.operation },
        output: {
          [outputKey]: label,
          sentiment: label,
          score,
          priority,
          negativeSignals: negHits,
          positiveSignals: posHits,
        },
        warnings: resolved.warnings,
      };
    }

    case 'sum_items': {
      const list = Array.isArray(raw) ? raw : [];
      let total = 0;
      for (const entry of list) {
        if (typeof entry === 'number') {
          total += entry;
        } else if (entry && typeof entry === 'object') {
          const obj = entry as Record<string, unknown>;
          const amount = Number(obj.amount ?? obj.total ?? obj.price ?? obj.value ?? 0);
          const qty = Number(obj.qty ?? obj.quantity ?? 1);
          if (Number.isFinite(amount)) {
            total += amount * (Number.isFinite(qty) ? qty : 1);
          }
        }
      }
      total = Math.round(total * 100) / 100;
      const count = list.length;
      return {
        input: { itemsCount: count, operation: config.operation },
        output: {
          [outputKey]: total,
          total,
          count,
          average: count > 0 ? Math.round((total / count) * 100) / 100 : 0,
        },
        warnings: resolved.warnings,
      };
    }

    case 'extract_domain': {
      const str = String(raw ?? '').trim().toLowerCase();
      const emailParts = str.split('@');
      const domain =
        emailParts.length === 2
          ? emailParts[1]
          : str.replace(/^https?:\/\//, '').split('/')[0] || 'unknown';
      const freeDomains = new Set(['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com']);
      return {
        input: { value: raw, operation: config.operation },
        output: {
          [outputKey]: domain,
          domain,
          isCorporate: domain !== 'unknown' && !freeDomains.has(domain),
        },
        warnings: resolved.warnings,
      };
    }

    case 'format_digest': {
      const items = Array.isArray(raw) ? raw : [];
      const byCategory: Record<string, number> = {};
      const highlights: string[] = [];
      for (const item of items) {
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const cat = String(obj.category ?? obj.type ?? 'general');
          byCategory[cat] = (byCategory[cat] ?? 0) + 1;
          highlights.push(`• [${cat.toUpperCase()}] ${String(obj.title ?? obj.summary ?? 'Update')}`);
        } else {
          highlights.push(`• ${String(item)}`);
        }
      }
      return {
        input: { count: items.length, operation: config.operation },
        output: {
          [outputKey]: highlights.join('\n'),
          itemCount: items.length,
          categoryCounts: byCategory,
          markdownBullets: highlights.join('\n'),
        },
        warnings: resolved.warnings,
      };
    }

    case 'categorize_expense': {
      const text = (typeof raw === 'string' ? raw : JSON.stringify(raw ?? '')).toLowerCase();
      let category = 'Expenses:Operations:General';
      let taxDeductible = true;
      if (/aws|vercel|github|openai|figma|cloud|hosting|saas|software/.test(text)) {
        category = 'Expenses:Software:Cloud';
      } else if (/flight|uber|lyft|hotel|airline|rail|travel/.test(text)) {
        category = 'Expenses:Travel';
      } else if (/coffee|lunch|dinner|restaurant|cafe|catering|meal/.test(text)) {
        category = 'Expenses:Meals:Business';
      } else if (/office|desk|keyboard|monitor|supplies|stationery/.test(text)) {
        category = 'Expenses:Office:Equipment';
      } else if (/personal|gift/.test(text)) {
        category = 'Expenses:Personal';
        taxDeductible = false;
      }
      return {
        input: { value: raw, operation: config.operation },
        output: {
          [outputKey]: category,
          category,
          taxDeductible,
          glCode: category.startsWith('Expenses:Software')
            ? '6100'
            : category.startsWith('Expenses:Travel')
              ? '6200'
              : category.startsWith('Expenses:Meals')
                ? '6300'
                : '6900',
        },
        warnings: resolved.warnings,
      };
    }

    case 'custom_formula': {
      const computed = evaluateSafeFormula(config.formula ?? 'identity', raw);
      return {
        input: { value: raw, formula: config.formula ?? 'identity' },
        output: {
          [outputKey]: computed,
          result: computed,
        },
        warnings: resolved.warnings,
      };
    }
  }
}

function executeTransformStep(
  config: TransformStepConfig,
  context: ExpressionContext,
): { readonly input: unknown; readonly output: Record<string, unknown>; readonly warnings: readonly string[] } {
  const warnings: string[] = [];
  const base: Record<string, unknown> =
    config.mode === 'merge' &&
    context.prev?.output &&
    typeof context.prev.output === 'object' &&
    !Array.isArray(context.prev.output)
      ? { ...(context.prev.output as Record<string, unknown>) }
      : {};

  const resolvedMappings: Record<string, unknown> = {};
  for (const row of config.mappings) {
    const key = row.key.trim();
    if (!key) continue;
    const res = interpolateValue(row.value, context);
    warnings.push(...res.warnings);
    base[key] = res.value;
    resolvedMappings[key] = res.value;
  }

  return {
    input: { mode: config.mode, mappingsCount: config.mappings.length },
    output: base,
    warnings,
  };
}

function executeHttpStep(
  config: HttpStepConfig,
  context: ExpressionContext,
): { readonly input: unknown; readonly output: Record<string, unknown>; readonly warnings: readonly string[] } {
  const warnings: string[] = [];
  const urlRes = interpolateValue(config.url, context);
  warnings.push(...urlRes.warnings);

  const headers: Record<string, string> = {};
  for (const h of config.headers) {
    if (!h.key.trim()) continue;
    const hv = interpolateValue(h.value, context);
    warnings.push(...hv.warnings);
    headers[h.key.trim()] = String(hv.value ?? '');
  }

  let body: unknown = null;
  if (config.bodyTemplate.trim()) {
    const bodyStrRes = interpolateValue(config.bodyTemplate, context);
    warnings.push(...bodyStrRes.warnings);
    const rawBody = bodyStrRes.value;
    if (typeof rawBody === 'string') {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = rawBody;
      }
    } else {
      body = rawBody;
    }
  }

  let mockBody: unknown = { ok: true, simulated: true };
  if (config.mockResponseJson.trim()) {
    try {
      mockBody = JSON.parse(config.mockResponseJson);
    } catch {
      mockBody = { raw: config.mockResponseJson };
      warnings.push('Mock HTTP response JSON is invalid; returned raw text.');
    }
  }

  const request = {
    method: config.method,
    url: String(urlRes.value ?? config.url),
    headers,
    body,
  };

  return {
    input: request,
    output: {
      simulated: true,
      status: config.mockStatus || 200,
      ok: (config.mockStatus || 200) >= 200 && (config.mockStatus || 200) < 300,
      request,
      body: mockBody,
    },
    warnings,
  };
}

function executeAiPromptStep(
  config: AiPromptStepConfig,
  context: ExpressionContext,
): { readonly input: unknown; readonly output: Record<string, unknown>; readonly warnings: readonly string[] } {
  const promptRes = interpolateValue(config.promptTemplate, context);
  const renderedPrompt = String(promptRes.value ?? '');
  const compact = renderedPrompt.replace(/\s+/g, ' ').trim();
  const excerpt = compact.length > 160 ? `${compact.slice(0, 157)}...` : compact;

  const summary =
    config.outputFormat === 'json'
      ? `Structured AI preview synthesized from ${renderedPrompt.length} chars of workflow context.`
      : `AI Summary: ${excerpt || 'Processed workflow context successfully.'}`;

  return {
    input: {
      renderedPrompt,
      outputFormat: config.outputFormat,
      mode: 'local-deterministic-simulation',
    },
    output: {
      simulated: true,
      summary,
      response:
        config.outputFormat === 'json'
          ? {
              status: 'ready',
              headline: excerpt.slice(0, 72) || 'Workflow digest ready',
              recommendedAction: 'Proceed with downstream notification step',
            }
          : `${summary}\n\n[Simulated locally in Activepieces — open AI Flow Architect to design or debug workflows with your Nimi model.]`,
      promptCharacters: renderedPrompt.length,
    },
    warnings: promptRes.warnings,
  };
}

function executeOutputStep(
  config: OutputStepConfig,
  context: ExpressionContext,
): { readonly input: unknown; readonly output: Record<string, unknown>; readonly warnings: readonly string[] } {
  const warnings: string[] = [];
  const targetRes = interpolateValue(config.target, context);
  const messageRes = interpolateValue(config.messageTemplate, context);
  warnings.push(...targetRes.warnings, ...messageRes.warnings);

  const fields: Record<string, unknown> = {};
  for (const field of config.payloadFields) {
    if (!field.key.trim()) continue;
    const fr = interpolateValue(field.value, context);
    warnings.push(...fr.warnings);
    fields[field.key.trim()] = fr.value;
  }

  return {
    input: { channel: config.channel, target: String(targetRes.value ?? config.target) },
    output: {
      delivered: true,
      simulated: true,
      channel: config.channel,
      target: String(targetRes.value ?? config.target),
      message: String(messageRes.value ?? ''),
      payload: fields,
    },
    warnings,
  };
}

function markStepsSkipped(steps: readonly FlowStep[], reason: string, traces: StepRunTrace[]): void {
  for (const step of steps) {
    traces.push({
      stepId: step.id,
      stepName: step.name,
      kind: step.kind,
      status: 'skipped',
      durationMs: 0,
      input: null,
      output: { skippedReason: reason },
      warnings: [],
    });
    if (step.kind === 'branch') {
      if (step.trueSteps?.length) {
        markStepsSkipped(step.trueSteps, reason, traces);
      }
      if (step.falseSteps?.length) {
        markStepsSkipped(step.falseSteps, reason, traces);
      }
    }
  }
}

/**
 * Deterministically executes a flow step-by-step in-browser, supporting
 * expression interpolation, filter gating, true/false branching, per-step timing,
 * and structured JSON input/output traces.
 */
export function runFlowLocally(
  flow: AutomationFlow,
  overridePayload?: Record<string, unknown>,
): FlowRunRecord {
  const runStart = nowMs();
  const startedAt = new Date().toISOString();
  const triggerPayload = overridePayload ?? flow.trigger.samplePayload;
  const traces: StepRunTrace[] = [];
  const stepOutputs: Record<string, { readonly output: unknown }> = {};

  // Trigger trace
  const trigStart = nowMs();
  const normalizedTrigger =
    'body' in triggerPayload
      ? triggerPayload
      : { body: triggerPayload, triggeredAt: startedAt };

  traces.push({
    stepId: flow.trigger.id,
    stepName: flow.trigger.name,
    kind: 'trigger',
    status: 'succeeded',
    durationMs: roundMs(nowMs() - trigStart),
    input: { kind: flow.trigger.kind },
    output: normalizedTrigger,
    warnings: [],
  });

  let prevOutput: { readonly output: unknown } = { output: normalizedTrigger };
  let haltedStatus: FlowRunStatus | null = null;
  let errorSummary: string | null = null;

  const executeSequence = (steps: readonly FlowStep[]): void => {
    for (let i = 0; i < steps.length; i += 1) {
      const step = steps[i];
      if (haltedStatus) {
        markStepsSkipped(
          steps.slice(i),
          haltedStatus === 'filtered' ? 'Upstream filter did not match' : 'Upstream step failed',
          traces,
        );
        return;
      }

      const stepStart = nowMs();
      const context: ExpressionContext = {
        trigger: normalizedTrigger,
        steps: stepOutputs,
        prev: prevOutput,
      };

      try {
        if (step.kind === 'transform' && step.transform) {
          const res = executeTransformStep(step.transform, context);
          stepOutputs[step.id] = { output: res.output };
          prevOutput = { output: res.output };
          traces.push({
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: 'succeeded',
            durationMs: roundMs(nowMs() - stepStart),
            input: res.input,
            output: res.output,
            warnings: res.warnings,
          });
        } else if (step.kind === 'code' && step.code) {
          const res = executeCodeStep(step.code, context);
          stepOutputs[step.id] = { output: res.output };
          prevOutput = { output: res.output };
          traces.push({
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: 'succeeded',
            durationMs: roundMs(nowMs() - stepStart),
            input: res.input,
            output: res.output,
            warnings: res.warnings,
          });
        } else if (step.kind === 'filter' && step.filter) {
          const evalRes = evaluateConditionGroup(
            step.filter.conditions,
            step.filter.matchMode,
            context,
          );
          const output = {
            passed: evalRes.passed,
            matchMode: step.filter.matchMode,
            evaluations: evalRes.details,
          };
          stepOutputs[step.id] = { output };
          prevOutput = { output };
          traces.push({
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: evalRes.passed ? 'succeeded' : 'filtered',
            durationMs: roundMs(nowMs() - stepStart),
            input: { matchMode: step.filter.matchMode, conditions: step.filter.conditions },
            output,
            warnings: evalRes.warnings,
          });
          if (!evalRes.passed) {
            haltedStatus = 'filtered';
            if (i + 1 < steps.length) {
              markStepsSkipped(
                steps.slice(i + 1),
                `Filter "${step.name}" condition not met`,
                traces,
              );
            }
            return;
          }
        } else if (step.kind === 'branch' && step.branch) {
          const evalRes = evaluateConditionGroup(
            step.branch.conditions,
            step.branch.matchMode,
            context,
          );
          const branchTaken: 'true' | 'false' = evalRes.passed ? 'true' : 'false';
          const output = {
            conditionMatched: evalRes.passed,
            branchTaken,
            branchLabel: evalRes.passed ? step.branch.trueLabel : step.branch.falseLabel,
            evaluations: evalRes.details,
          };
          stepOutputs[step.id] = { output };
          prevOutput = { output };
          traces.push({
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: 'succeeded',
            durationMs: roundMs(nowMs() - stepStart),
            input: { matchMode: step.branch.matchMode, conditions: step.branch.conditions },
            output,
            branchTaken,
            warnings: evalRes.warnings,
          });

          const chosen = evalRes.passed ? (step.trueSteps ?? []) : (step.falseSteps ?? []);
          const skipped = evalRes.passed ? (step.falseSteps ?? []) : (step.trueSteps ?? []);
          if (chosen.length > 0) {
            executeSequence(chosen);
          }
          if (skipped.length > 0) {
            markStepsSkipped(
              skipped,
              `Branch "${step.name}" routed to ${branchTaken.toUpperCase()} path`,
              traces,
            );
          }
        } else if (step.kind === 'http' && step.http) {
          const res = executeHttpStep(step.http, context);
          const ok = Boolean(res.output.ok);
          stepOutputs[step.id] = { output: res.output };
          prevOutput = { output: res.output };
          traces.push({
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: ok ? 'succeeded' : 'failed',
            durationMs: roundMs(nowMs() - stepStart),
            input: res.input,
            output: res.output,
            warnings: res.warnings,
            error: ok ? undefined : `Simulated HTTP ${String(res.output.status)} error`,
          });
          if (!ok) {
            haltedStatus = 'failed';
            errorSummary = `Step "${step.name}" returned simulated HTTP ${String(res.output.status)}`;
            if (i + 1 < steps.length) {
              markStepsSkipped(steps.slice(i + 1), errorSummary, traces);
            }
            return;
          }
        } else if (step.kind === 'ai_prompt' && step.aiPrompt) {
          const res = executeAiPromptStep(step.aiPrompt, context);
          stepOutputs[step.id] = { output: res.output };
          prevOutput = { output: res.output };
          traces.push({
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: 'succeeded',
            durationMs: roundMs(nowMs() - stepStart),
            input: res.input,
            output: res.output,
            warnings: res.warnings,
          });
        } else if (step.kind === 'delay' && step.delay) {
          const output = {
            simulated: true,
            configuredDelay: `${step.delay.amount}${step.delay.unit}`,
            waitedMs: 0,
          };
          stepOutputs[step.id] = { output };
          prevOutput = { output };
          traces.push({
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: 'succeeded',
            durationMs: roundMs(nowMs() - stepStart),
            input: step.delay,
            output,
            warnings: [],
          });
        } else if (step.kind === 'output' && step.output) {
          const res = executeOutputStep(step.output, context);
          stepOutputs[step.id] = { output: res.output };
          prevOutput = { output: res.output };
          traces.push({
            stepId: step.id,
            stepName: step.name,
            kind: step.kind,
            status: 'succeeded',
            durationMs: roundMs(nowMs() - stepStart),
            input: res.input,
            output: res.output,
            warnings: res.warnings,
          });
        } else {
          throw new Error(`Incomplete configuration for step "${step.name}" (${step.kind})`);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        haltedStatus = 'failed';
        errorSummary = message;
        traces.push({
          stepId: step.id,
          stepName: step.name,
          kind: step.kind,
          status: 'failed',
          durationMs: roundMs(nowMs() - stepStart),
          input: null,
          output: null,
          warnings: [],
          error: message,
        });
        if (i + 1 < steps.length) {
          markStepsSkipped(steps.slice(i + 1), message, traces);
        }
        return;
      }
    }
  };

  executeSequence(flow.steps);

  const actionTraces = traces.filter((t) => t.kind !== 'trigger');
  const stepsPassed = actionTraces.filter((t) => t.status === 'succeeded').length;
  const stepsFailed = actionTraces.filter((t) => t.status === 'failed').length;
  const stepsSkipped = actionTraces.filter((t) => t.status === 'skipped').length;
  const stepsExecuted = actionTraces.filter((t) => t.status !== 'skipped').length;
  const finalStatus: FlowRunStatus = haltedStatus ?? 'succeeded';

  return {
    id: createId('run'),
    flowId: flow.id,
    flowName: flow.name,
    status: finalStatus,
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: roundMs(nowMs() - runStart),
    triggerPayload,
    stepsExecuted,
    stepsPassed,
    stepsFailed,
    stepsSkipped,
    errorSummary,
    traces,
  };
}

/**
 * Counts all action steps recursively across branches.
 */
export function countFlowSteps(steps: readonly FlowStep[]): number {
  let total = 0;
  for (const step of steps) {
    total += 1;
    if (step.trueSteps) total += countFlowSteps(step.trueSteps);
    if (step.falseSteps) total += countFlowSteps(step.falseSteps);
  }
  return total;
}

export function findStepById(
  steps: readonly FlowStep[],
  stepId: string,
): FlowStep | null {
  for (const step of steps) {
    if (step.id === stepId) return step;
    if (step.trueSteps) {
      const found = findStepById(step.trueSteps, stepId);
      if (found) return found;
    }
    if (step.falseSteps) {
      const found = findStepById(step.falseSteps, stepId);
      if (found) return found;
    }
  }
  return null;
}

export function createDefaultStep(kind: StepKind): FlowStep {
  const id = createId(kind);
  switch (kind) {
    case 'transform':
      return {
        id,
        name: 'Transform JSON',
        kind: 'transform',
        description: 'Map and shape structured fields with expressions',
        transform: {
          mode: 'pick',
          mappings: [
            { key: 'summary', value: 'Event from {{trigger.body.email}}' },
          ],
        },
      };
    case 'code':
      return {
        id,
        name: 'Code Helper',
        kind: 'code',
        description: 'Run a deterministic helper transform',
        code: {
          operation: 'classify_urgency',
          inputExpression: '{{trigger.body.message}}',
          outputKey: 'urgency',
        },
      };
    case 'filter':
      return {
        id,
        name: 'Continue If',
        kind: 'filter',
        description: 'Only continue execution when conditions pass',
        filter: {
          matchMode: 'all',
          conditions: [
            {
              id: createId('cond'),
              left: '{{trigger.body.priority}}',
              operator: 'equals',
              right: 'high',
            },
          ],
        },
      };
    case 'branch':
      return {
        id,
        name: 'Route Branch',
        kind: 'branch',
        description: 'Split flow into True and False execution paths',
        branch: {
          matchMode: 'all',
          conditions: [
            {
              id: createId('cond'),
              left: '{{trigger.body.priority}}',
              operator: 'equals',
              right: 'high',
            },
          ],
          trueLabel: 'Match (True)',
          falseLabel: 'Otherwise (False)',
        },
        trueSteps: [],
        falseSteps: [],
      };
    case 'http':
      return {
        id,
        name: 'HTTP Request',
        kind: 'http',
        description: 'Simulated outbound webhook / REST API call',
        http: {
          method: 'POST',
          url: 'https://hooks.example.local/v1/events',
          headers: [{ key: 'Content-Type', value: 'application/json' }],
          bodyTemplate: JSON.stringify(
            { source: 'activepieces', payload: '{{prev.output}}' },
            null,
            2,
          ),
          mockStatus: 200,
          mockResponseJson: JSON.stringify({ ok: true, id: 'evt_2048' }, null, 2),
        },
      };
    case 'ai_prompt':
      return {
        id,
        name: 'AI Prompt',
        kind: 'ai_prompt',
        description: 'Draft or classify text from upstream data',
        aiPrompt: {
          promptTemplate: 'Summarize the incoming event for {{trigger.body.email}}.',
          outputFormat: 'text',
        },
      };
    case 'delay':
      return {
        id,
        name: 'Delay',
        kind: 'delay',
        description: 'Pause execution for a configured duration',
        delay: { amount: 5, unit: 'm' },
      };
    case 'output':
      return {
        id,
        name: 'Send Notification',
        kind: 'output',
        description: 'Emit formatted output to a destination channel',
        output: {
          channel: 'Slack Alert',
          target: '#ops-alerts',
          messageTemplate: 'Processed event from {{trigger.body.email}}',
          payloadFields: [{ key: 'status', value: 'dispatched' }],
        },
      };
  }
}

export interface InsertLocation {
  readonly parentBranchId?: string;
  readonly branchSide?: 'true' | 'false';
  readonly index: number;
}

export function insertStepInFlow(
  steps: readonly FlowStep[],
  newStep: FlowStep,
  location: InsertLocation,
): readonly FlowStep[] {
  if (!location.parentBranchId) {
    const next = [...steps];
    next.splice(Math.max(0, Math.min(location.index, next.length)), 0, newStep);
    return next;
  }

  return steps.map((step) => {
    if (step.id === location.parentBranchId && step.kind === 'branch') {
      if (location.branchSide === 'true') {
        const list = [...(step.trueSteps ?? [])];
        list.splice(Math.max(0, Math.min(location.index, list.length)), 0, newStep);
        return { ...step, trueSteps: list };
      }
      const list = [...(step.falseSteps ?? [])];
      list.splice(Math.max(0, Math.min(location.index, list.length)), 0, newStep);
      return { ...step, falseSteps: list };
    }
    if (step.kind === 'branch') {
      return {
        ...step,
        trueSteps: step.trueSteps
          ? insertStepInFlow(step.trueSteps, newStep, location)
          : undefined,
        falseSteps: step.falseSteps
          ? insertStepInFlow(step.falseSteps, newStep, location)
          : undefined,
      };
    }
    return step;
  });
}

export function updateStepInFlow(
  steps: readonly FlowStep[],
  stepId: string,
  updater: (step: FlowStep) => FlowStep,
): readonly FlowStep[] {
  return steps.map((step) => {
    if (step.id === stepId) {
      return updater(step);
    }
    if (step.kind === 'branch') {
      return {
        ...step,
        trueSteps: step.trueSteps
          ? updateStepInFlow(step.trueSteps, stepId, updater)
          : undefined,
        falseSteps: step.falseSteps
          ? updateStepInFlow(step.falseSteps, stepId, updater)
          : undefined,
      };
    }
    return step;
  });
}

export function deleteStepFromFlow(
  steps: readonly FlowStep[],
  stepId: string,
): readonly FlowStep[] {
  return steps
    .filter((s) => s.id !== stepId)
    .map((step) => {
      if (step.kind === 'branch') {
        return {
          ...step,
          trueSteps: step.trueSteps
            ? deleteStepFromFlow(step.trueSteps, stepId)
            : undefined,
          falseSteps: step.falseSteps
            ? deleteStepFromFlow(step.falseSteps, stepId)
            : undefined,
        };
      }
      return step;
    });
}

export function moveStepInSequence(
  steps: readonly FlowStep[],
  stepId: string,
  direction: 'up' | 'down',
): readonly FlowStep[] {
  const idx = steps.findIndex((s) => s.id === stepId);
  if (idx !== -1) {
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= steps.length) return steps;
    const next = [...steps];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    return next;
  }

  return steps.map((step) => {
    if (step.kind === 'branch') {
      return {
        ...step,
        trueSteps: step.trueSteps
          ? moveStepInSequence(step.trueSteps, stepId, direction)
          : undefined,
        falseSteps: step.falseSteps
          ? moveStepInSequence(step.falseSteps, stepId, direction)
          : undefined,
      };
    }
    return step;
  });
}

export function cloneFlowWithNewIds(
  flow: AutomationFlow,
  nameOverride?: string,
): AutomationFlow {
  const now = new Date().toISOString();
  return {
    ...structuredClone(flow),
    id: createId('flow'),
    name: nameOverride ?? `${flow.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Serializes a flow into the portable `activepieces.nimi.flow.v1` JSON format.
 */
export function exportFlowToJson(flow: AutomationFlow): string {
  const envelope: ExportedFlowEnvelope = {
    format: 'activepieces.nimi.flow.v1',
    exportedAt: new Date().toISOString(),
    flow: {
      name: flow.name,
      description: flow.description,
      enabled: flow.enabled,
      category: flow.category,
      trigger: flow.trigger,
      steps: flow.steps,
    },
  };
  return JSON.stringify(envelope, null, 2);
}

const VALID_TRIGGER_KINDS = new Set(['webhook', 'schedule', 'manual']);
const VALID_STEP_KINDS = new Set<StepKind>([
  'transform',
  'code',
  'filter',
  'branch',
  'http',
  'ai_prompt',
  'delay',
  'output',
]);

function normalizeImportedStep(raw: unknown, idx: number): FlowStep | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawKind = typeof obj.kind === 'string' ? obj.kind.trim().toLowerCase() : '';
  const kind = VALID_STEP_KINDS.has(rawKind as StepKind) ? (rawKind as StepKind) : null;
  if (!kind) return null;

  const defaults = createDefaultStep(kind);
  const id =
    typeof obj.id === 'string' && /^[a-zA-Z0-9_-]{2,48}$/.test(obj.id.trim())
      ? obj.id.trim()
      : `${kind}_${idx + 1}`;
  const name =
    typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : defaults.name;
  const description =
    typeof obj.description === 'string' ? obj.description.trim() : defaults.description;

  const base: FlowStep = {
    ...defaults,
    id,
    name,
    description,
  };

  if (kind === 'transform' && obj.transform && typeof obj.transform === 'object') {
    const t = obj.transform as Record<string, unknown>;
    const mappings = Array.isArray(t.mappings)
      ? t.mappings
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => ({
            key: String(m.key ?? '').trim(),
            value: String(m.value ?? ''),
          }))
          .filter((m) => m.key.length > 0)
      : defaults.transform!.mappings;
    return {
      ...base,
      transform: {
        mode: t.mode === 'merge' ? 'merge' : 'pick',
        mappings,
      },
    };
  }

  if (kind === 'code' && obj.code && typeof obj.code === 'object') {
    const c = obj.code as Record<string, unknown>;
    const validOps = new Set([
      'classify_urgency',
      'score_sentiment',
      'sum_items',
      'extract_domain',
      'format_digest',
      'categorize_expense',
      'custom_formula',
    ]);
    const op =
      typeof c.operation === 'string' && validOps.has(c.operation)
        ? (c.operation as CodeStepConfig['operation'])
        : defaults.code!.operation;
    return {
      ...base,
      code: {
        operation: op,
        inputExpression:
          typeof c.inputExpression === 'string' && c.inputExpression.trim()
            ? c.inputExpression.trim()
            : defaults.code!.inputExpression,
        formula: typeof c.formula === 'string' ? c.formula : undefined,
        outputKey:
          typeof c.outputKey === 'string' && c.outputKey.trim()
            ? c.outputKey.trim()
            : 'result',
      },
    };
  }

  if (kind === 'filter' && obj.filter && typeof obj.filter === 'object') {
    const f = obj.filter as Record<string, unknown>;
    const conditions = normalizeConditions(f.conditions);
    return {
      ...base,
      filter: {
        matchMode: f.matchMode === 'any' ? 'any' : 'all',
        conditions: conditions.length > 0 ? conditions : defaults.filter!.conditions,
      },
    };
  }

  if (kind === 'branch' && obj.branch && typeof obj.branch === 'object') {
    const b = obj.branch as Record<string, unknown>;
    const conditions = normalizeConditions(b.conditions);
    const trueSteps = Array.isArray(obj.trueSteps)
      ? obj.trueSteps
          .map((s, i) => normalizeImportedStep(s, i))
          .filter((s): s is FlowStep => s !== null)
      : [];
    const falseSteps = Array.isArray(obj.falseSteps)
      ? obj.falseSteps
          .map((s, i) => normalizeImportedStep(s, i))
          .filter((s): s is FlowStep => s !== null)
      : [];
    return {
      ...base,
      branch: {
        matchMode: b.matchMode === 'any' ? 'any' : 'all',
        conditions: conditions.length > 0 ? conditions : defaults.branch!.conditions,
        trueLabel:
          typeof b.trueLabel === 'string' && b.trueLabel.trim()
            ? b.trueLabel.trim()
            : 'True',
        falseLabel:
          typeof b.falseLabel === 'string' && b.falseLabel.trim()
            ? b.falseLabel.trim()
            : 'False',
      },
      trueSteps,
      falseSteps,
    };
  }

  if (kind === 'http' && obj.http && typeof obj.http === 'object') {
    const h = obj.http as Record<string, unknown>;
    const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
    const method =
      typeof h.method === 'string' && methods.has(h.method.toUpperCase())
        ? (h.method.toUpperCase() as HttpStepConfig['method'])
        : 'POST';
    const headers = Array.isArray(h.headers)
      ? h.headers
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((x) => ({ key: String(x.key ?? ''), value: String(x.value ?? '') }))
          .filter((x) => x.key.trim().length > 0)
      : defaults.http!.headers;
    return {
      ...base,
      http: {
        method,
        url: typeof h.url === 'string' && h.url.trim() ? h.url.trim() : defaults.http!.url,
        headers,
        bodyTemplate:
          typeof h.bodyTemplate === 'string'
            ? h.bodyTemplate
            : h.bodyTemplate && typeof h.bodyTemplate === 'object'
              ? JSON.stringify(h.bodyTemplate, null, 2)
              : defaults.http!.bodyTemplate,
        mockStatus:
          typeof h.mockStatus === 'number' && Number.isFinite(h.mockStatus)
            ? h.mockStatus
            : 200,
        mockResponseJson:
          typeof h.mockResponseJson === 'string'
            ? h.mockResponseJson
            : defaults.http!.mockResponseJson,
      },
    };
  }

  if (kind === 'ai_prompt' && obj.aiPrompt && typeof obj.aiPrompt === 'object') {
    const a = obj.aiPrompt as Record<string, unknown>;
    return {
      ...base,
      aiPrompt: {
        promptTemplate:
          typeof a.promptTemplate === 'string' && a.promptTemplate.trim()
            ? a.promptTemplate.trim()
            : defaults.aiPrompt!.promptTemplate,
        outputFormat: a.outputFormat === 'json' ? 'json' : 'text',
        systemRole: typeof a.systemRole === 'string' ? a.systemRole : undefined,
      },
    };
  }

  if (kind === 'delay' && obj.delay && typeof obj.delay === 'object') {
    const d = obj.delay as Record<string, unknown>;
    const units = new Set(['ms', 's', 'm', 'h']);
    return {
      ...base,
      delay: {
        amount:
          typeof d.amount === 'number' && Number.isFinite(d.amount) && d.amount >= 0
            ? d.amount
            : 5,
        unit:
          typeof d.unit === 'string' && units.has(d.unit)
            ? (d.unit as 'ms' | 's' | 'm' | 'h')
            : 'm',
      },
    };
  }

  if (kind === 'output' && obj.output && typeof obj.output === 'object') {
    const o = obj.output as Record<string, unknown>;
    const channels = new Set<OutputStepConfig['channel']>([
      'Slack Alert',
      'CRM Log',
      'Email Digest',
      'Accounting Ledger',
      'Webhook Response',
      'Console Output',
    ]);
    const channel =
      typeof o.channel === 'string' && channels.has(o.channel as OutputStepConfig['channel'])
        ? (o.channel as OutputStepConfig['channel'])
        : 'Slack Alert';
    const payloadFields = Array.isArray(o.payloadFields)
      ? o.payloadFields
          .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
          .map((x) => ({ key: String(x.key ?? ''), value: String(x.value ?? '') }))
          .filter((x) => x.key.trim().length > 0)
      : defaults.output!.payloadFields;
    return {
      ...base,
      output: {
        channel,
        target:
          typeof o.target === 'string' && o.target.trim()
            ? o.target.trim()
            : defaults.output!.target,
        messageTemplate:
          typeof o.messageTemplate === 'string' && o.messageTemplate.trim()
            ? o.messageTemplate.trim()
            : defaults.output!.messageTemplate,
        payloadFields,
      },
    };
  }

  return base;
}

function normalizeConditions(raw: unknown): FlowCondition[] {
  if (!Array.isArray(raw)) return [];
  const validOps = new Set([
    'equals',
    'not_equals',
    'contains',
    'not_contains',
    'gt',
    'gte',
    'lt',
    'lte',
    'exists',
    'is_empty',
    'regex',
  ]);
  const out: FlowCondition[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const c = item as Record<string, unknown>;
    const left = typeof c.left === 'string' ? c.left.trim() : '';
    if (!left) continue;
    const op =
      typeof c.operator === 'string' && validOps.has(c.operator)
        ? (c.operator as FlowCondition['operator'])
        : 'equals';
    out.push({
      id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : createId('cond'),
      left,
      operator: op,
      right: c.right === undefined || c.right === null ? '' : String(c.right),
    });
  }
  return out;
}

/**
 * Validates and imports a portable Activepieces flow JSON (either envelope or bare flow object).
 */
export function importFlowFromJson(
  jsonText: string,
): { readonly ok: true; readonly flow: AutomationFlow } | { readonly ok: false; readonly error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax. Please check commas, quotes, and braces.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Flow JSON must be an object.' };
  }

  const root = parsed as Record<string, unknown>;
  const rawFlow =
    root.flow && typeof root.flow === 'object' && !Array.isArray(root.flow)
      ? (root.flow as Record<string, unknown>)
      : root;

  const name = typeof rawFlow.name === 'string' ? rawFlow.name.trim() : '';
  if (!name) {
    return { ok: false, error: 'Flow JSON is missing a non-empty "name" field.' };
  }

  const rawTrigger = rawFlow.trigger;
  if (!rawTrigger || typeof rawTrigger !== 'object' || Array.isArray(rawTrigger)) {
    return { ok: false, error: 'Flow JSON is missing a valid "trigger" object.' };
  }
  const trigObj = rawTrigger as Record<string, unknown>;
  const rawTrigKind =
    typeof trigObj.kind === 'string' ? trigObj.kind.trim().toLowerCase() : 'webhook';
  const trigKind = VALID_TRIGGER_KINDS.has(rawTrigKind)
    ? (rawTrigKind as 'webhook' | 'schedule' | 'manual')
    : 'webhook';

  const samplePayload =
    trigObj.samplePayload &&
    typeof trigObj.samplePayload === 'object' &&
    !Array.isArray(trigObj.samplePayload)
      ? (trigObj.samplePayload as Record<string, unknown>)
      : { body: { event: 'sample_event' } };

  const rawSteps = Array.isArray(rawFlow.steps) ? rawFlow.steps : [];
  const normalizedSteps = rawSteps
    .map((s, idx) => normalizeImportedStep(s, idx))
    .filter((s): s is FlowStep => s !== null);

  if (normalizedSteps.length === 0) {
    return {
      ok: false,
      error: 'Flow JSON must contain at least one valid step (transform, code, filter, branch, http, ai_prompt, delay, or output).',
    };
  }

  const now = new Date().toISOString();
  return {
    ok: true,
    flow: {
      id: createId('flow'),
      name,
      description:
        typeof rawFlow.description === 'string'
          ? rawFlow.description.trim()
          : 'Imported Activepieces automation workflow',
      enabled: typeof rawFlow.enabled === 'boolean' ? rawFlow.enabled : true,
      category:
        typeof rawFlow.category === 'string' && rawFlow.category.trim()
          ? rawFlow.category.trim()
          : 'Custom',
      createdAt: now,
      updatedAt: now,
      trigger: {
        id:
          typeof trigObj.id === 'string' && trigObj.id.trim()
            ? trigObj.id.trim()
            : 'trigger_1',
        name:
          typeof trigObj.name === 'string' && trigObj.name.trim()
            ? trigObj.name.trim()
            : trigKind === 'schedule'
              ? 'Schedule Trigger'
              : trigKind === 'manual'
                ? 'Manual Trigger'
                : 'Webhook Trigger',
        kind: trigKind,
        webhookMethod:
          trigObj.webhookMethod === 'GET' || trigObj.webhookMethod === 'PUT'
            ? trigObj.webhookMethod
            : 'POST',
        webhookPath:
          typeof trigObj.webhookPath === 'string' && trigObj.webhookPath.trim()
            ? trigObj.webhookPath.trim()
            : '/webhooks/inbound',
        cronExpression:
          typeof trigObj.cronExpression === 'string' && trigObj.cronExpression.trim()
            ? trigObj.cronExpression.trim()
            : '0 9 * * *',
        timezone:
          typeof trigObj.timezone === 'string' && trigObj.timezone.trim()
            ? trigObj.timezone.trim()
            : 'UTC',
        samplePayload,
      },
      steps: normalizedSteps,
    },
  };
}
