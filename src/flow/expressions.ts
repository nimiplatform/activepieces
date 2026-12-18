import type { AutomationFlow, FlowStep } from './types';

export interface ExpressionContext {
  readonly trigger: Record<string, unknown>;
  readonly steps: Readonly<Record<string, { readonly output: unknown }>>;
  readonly prev: { readonly output: unknown } | null;
}

export interface InterpolationResult {
  readonly value: unknown;
  readonly warnings: readonly string[];
}

const SINGLE_EXPR_RE = /^\{\{\s*([^{}]+?)\s*\}\}$/;
const INLINE_EXPR_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/**
 * Tokenizes a dotted/bracketed path such as `trigger.body.items[0].price`
 * or `steps.step_1.output['user-email']`.
 */
export function parseExpressionPath(path: string): readonly string[] {
  const segments: string[] = [];
  const trimmed = path.trim();
  if (!trimmed) return segments;

  const tokenRe = /[^.[\]]+|\[(?:'([^']*)'|"([^"]*)"|(\d+))\]/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(trimmed)) !== null) {
    const token = match[1] ?? match[2] ?? match[3] ?? match[0];
    if (token !== '') {
      segments.push(token);
    }
  }
  return segments;
}

/**
 * Resolves a single expression path (without `{{ }}`) against the execution context.
 * Supports `trigger.body.email`, `trigger.email` (shorthand fallback into `trigger.body`),
 * `steps.<stepId>.output...`, and `prev.output...`.
 */
export function resolveExpressionPath(
  path: string,
  context: ExpressionContext,
): { readonly found: boolean; readonly value: unknown } {
  const segments = parseExpressionPath(path);
  if (segments.length === 0) {
    return { found: false, value: undefined };
  }

  const root: Record<string, unknown> = {
    trigger: context.trigger,
    steps: context.steps,
    prev: context.prev ?? {},
  };

  const walk = (start: unknown, keys: readonly string[]) => {
    let cursor: unknown = start;
    for (const key of keys) {
      if (cursor === null || cursor === undefined) {
        return { found: false, value: undefined };
      }
      if (Array.isArray(cursor)) {
        const idx = Number(key);
        if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) {
          return { found: false, value: undefined };
        }
        cursor = cursor[idx];
      } else if (typeof cursor === 'object') {
        const record = cursor as Record<string, unknown>;
        if (!(key in record)) {
          return { found: false, value: undefined };
        }
        cursor = record[key];
      } else {
        return { found: false, value: undefined };
      }
    }
    return { found: true, value: cursor };
  };

  const direct = walk(root, segments);
  if (direct.found) {
    return direct;
  }

  // Convenience fallback: `trigger.email` resolves `trigger.body.email` if `body` exists
  if (
    segments[0] === 'trigger' &&
    segments.length >= 2 &&
    segments[1] !== 'body' &&
    typeof context.trigger.body === 'object' &&
    context.trigger.body !== null
  ) {
    return walk(context.trigger.body, segments.slice(1));
  }

  // Convenience fallback: `steps.<id>.<field>` resolves `steps.<id>.output.<field>`
  if (
    segments[0] === 'steps' &&
    segments.length >= 3 &&
    segments[2] !== 'output' &&
    context.steps[segments[1]]
  ) {
    return walk(context.steps[segments[1]].output, segments.slice(2));
  }

  return { found: false, value: undefined };
}

function formatInterpolatedPiece(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

/**
 * Interpolates `{{...}}` expressions inside strings, arrays, or nested objects.
 * A standalone `"{{path}}"` preserves its native JSON type (number, boolean, array, object).
 */
export function interpolateValue(
  input: unknown,
  context: ExpressionContext,
): InterpolationResult {
  const warnings: string[] = [];

  const visit = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const exact = node.trim().match(SINGLE_EXPR_RE);
      if (exact && node === node.trim()) {
        const expr = exact[1];
        const resolved = resolveExpressionPath(expr, context);
        if (!resolved.found) {
          warnings.push(`Unresolved expression "{{${expr}}}"`);
          return undefined;
        }
        return resolved.value;
      }

      return node.replace(INLINE_EXPR_RE, (_full, expr: string) => {
        const resolved = resolveExpressionPath(expr, context);
        if (!resolved.found) {
          warnings.push(`Unresolved expression "{{${expr}}}"`);
          return '';
        }
        return formatInterpolatedPiece(resolved.value);
      });
    }

    if (Array.isArray(node)) {
      return node.map((item) => visit(item));
    }

    if (node !== null && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = visit(v);
      }
      return out;
    }

    return node;
  };

  return {
    value: visit(input),
    warnings,
  };
}

/**
 * Extracts clickable variable expression chips from a flow's trigger payload
 * and upstream step IDs to assist authors inside the Step Config panel.
 */
export function collectAvailableExpressions(
  flow: AutomationFlow,
  targetStepId?: string,
): readonly string[] {
  const suggestions = new Set<string>();

  const collectObjectPaths = (prefix: string, obj: unknown, depth: number) => {
    if (depth > 3 || obj === null || obj === undefined) return;
    if (Array.isArray(obj)) {
      if (obj.length > 0 && typeof obj[0] === 'object' && obj[0] !== null) {
        collectObjectPaths(`${prefix}[0]`, obj[0], depth + 1);
      }
      return;
    }
    if (typeof obj === 'object') {
      for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
        const next = `${prefix}.${key}`;
        if (val !== null && typeof val === 'object' && !Array.isArray(val) && depth < 3) {
          collectObjectPaths(next, val, depth + 1);
        } else {
          suggestions.add(`{{${next}}}`);
        }
      }
    }
  };

  collectObjectPaths('trigger', flow.trigger.samplePayload, 0);

  const collectSteps = (steps: readonly FlowStep[]): boolean => {
    for (const step of steps) {
      if (step.id === targetStepId) {
        return true;
      }
      if (step.kind === 'transform' && step.transform) {
        for (const m of step.transform.mappings) {
          if (m.key.trim()) {
            suggestions.add(`{{steps.${step.id}.output.${m.key.trim()}}}`);
          }
        }
      } else if (step.kind === 'code') {
        const outKey = step.code?.outputKey?.trim() || 'result';
        suggestions.add(`{{steps.${step.id}.output.${outKey}}}`);
      } else if (step.kind === 'http') {
        suggestions.add(`{{steps.${step.id}.output.status}}`);
        suggestions.add(`{{steps.${step.id}.output.body}}`);
      } else if (step.kind === 'ai_prompt') {
        suggestions.add(`{{steps.${step.id}.output.summary}}`);
        suggestions.add(`{{steps.${step.id}.output.response}}`);
      }
      if (step.trueSteps && collectSteps(step.trueSteps)) return true;
      if (step.falseSteps && collectSteps(step.falseSteps)) return true;
    }
    return false;
  };

  collectSteps(flow.steps);
  suggestions.add('{{prev.output}}');

  return Array.from(suggestions).slice(0, 18);
}
