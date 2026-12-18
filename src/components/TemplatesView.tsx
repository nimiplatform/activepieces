import { useMemo, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { countFlowSteps } from '@/flow/engine';
import { STARTER_TEMPLATES } from '@/flow/templates';
import type { FlowTemplate } from '@/flow/types';
import { STEP_META, getTriggerMeta } from './stepMeta';

interface TemplatesViewProps {
  readonly onUseTemplate: (template: FlowTemplate) => void;
}

export function TemplatesView({ onUseTemplate }: TemplatesViewProps) {
  const [category, setCategory] = useState<string>('All');

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const tpl of STARTER_TEMPLATES) {
      set.add(tpl.category);
    }
    return Array.from(set);
  }, []);

  const visibleTemplates = useMemo(
    () =>
      category === 'All'
        ? STARTER_TEMPLATES
        : STARTER_TEMPLATES.filter((t) => t.category === category),
    [category],
  );

  return (
    <div className="ap-scrollbar flex-1 overflow-y-auto px-6 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Automation Templates</h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--ap-text-secondary)' }}>
              Launch pre-configured, locally runnable Activepieces workflows in one click.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className="cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors"
                style={
                  category === cat
                    ? {
                        backgroundColor: 'var(--ap-violet)',
                        borderColor: 'var(--ap-violet)',
                        color: '#ffffff',
                      }
                    : {
                        backgroundColor: 'var(--ap-surface)',
                        borderColor: 'var(--ap-border)',
                        color: 'var(--ap-text-secondary)',
                      }
                }
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {visibleTemplates.map((tpl) => {
            const trigMeta = getTriggerMeta(tpl.trigger.kind);
            const TrigIcon = trigMeta.icon;
            const totalSteps = countFlowSteps(tpl.steps);

            return (
              <article
                key={tpl.id}
                className="flex flex-col justify-between rounded-2xl border p-5 transition-shadow hover:shadow-md"
                style={{
                  backgroundColor: 'var(--ap-surface)',
                  borderColor: 'var(--ap-border)',
                }}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--ap-violet-soft)',
                        color: 'var(--ap-violet)',
                      }}
                    >
                      {tpl.category}
                    </span>
                    <span className="text-xs" style={{ color: 'var(--ap-text-muted)' }}>
                      {totalSteps} steps
                    </span>
                  </div>

                  <h2 className="mt-3 text-[15px] font-semibold leading-snug">
                    {tpl.name}
                  </h2>
                  <p
                    className="mt-1.5 text-xs leading-relaxed"
                    style={{ color: 'var(--ap-text-secondary)' }}
                  >
                    {tpl.description}
                  </p>

                  {/* Visual Step Chain Preview */}
                  <div className="mt-4 flex flex-wrap items-center gap-1.5">
                    <span
                      title={tpl.trigger.name}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border"
                      style={{
                        backgroundColor: 'var(--ap-violet-soft)',
                        borderColor: 'var(--ap-violet-border)',
                        color: 'var(--ap-violet)',
                      }}
                    >
                      <TrigIcon className="h-3.5 w-3.5" />
                    </span>
                    {tpl.steps.map((step) => {
                      const meta = STEP_META[step.kind];
                      const Icon = meta.icon;
                      return (
                        <div key={step.id} className="flex items-center gap-1.5">
                          <ArrowRight
                            className="h-3 w-3"
                            style={{ color: 'var(--ap-text-muted)' }}
                          />
                          <span
                            title={`${step.name} (${meta.label})`}
                            className={`flex h-7 w-7 items-center justify-center rounded-lg border ${meta.bgClass} ${meta.textClass} ${meta.borderClass}`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="mt-5 flex items-center justify-between border-t pt-3.5"
                  style={{ borderColor: 'var(--ap-border)' }}
                >
                  <div className="flex flex-wrap gap-1">
                    {tpl.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: 'var(--ap-surface-subtle)',
                          color: 'var(--ap-text-muted)',
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onUseTemplate(tpl)}
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-95"
                    style={{ backgroundColor: 'var(--ap-violet)' }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Use Template</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
