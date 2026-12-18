import {
  FileUp,
  History,
  LayoutTemplate,
  Sparkles,
  Workflow,
} from 'lucide-react';

export type StudioTab = 'flows' | 'runs' | 'templates';

interface TopStudioBarProps {
  readonly activeTab: StudioTab;
  readonly flowCount: number;
  readonly runCount: number;
  readonly onSelectTab: (tab: StudioTab) => void;
  readonly onImportClick: () => void;
  readonly onOpenAiDrawer: () => void;
}

export function TopStudioBar({
  activeTab,
  flowCount,
  runCount,
  onSelectTab,
  onImportClick,
  onOpenAiDrawer,
}: TopStudioBarProps) {
  return (
    <header
      className="flex h-14 shrink-0 items-center justify-between border-b px-4"
      style={{
        backgroundColor: 'var(--ap-surface)',
        borderColor: 'var(--ap-border)',
      }}
    >
      <div className="flex items-center gap-6">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-8 w-8 items-center justify-center rounded-lg border"
            style={{
              backgroundColor: 'var(--ap-violet-soft)',
              borderColor: 'var(--ap-violet-border)',
            }}
          >
            <svg
              width="18"
              height="16"
              viewBox="0 0 22 19"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M6.46013 5.81759C5.30809 4.10962 5.75876 1.79113 7.46672 0.639093C9.17469 -0.512944 11.4932 -0.0622757 12.6452 1.64569L20.4261 13.1813C21.5781 14.8893 21.1274 17.2077 19.4195 18.3598C17.7115 19.5118 15.393 19.0611 14.241 17.3532L10.8676 12.3519C10.4339 11.8054 9.55114 11.8905 9.02108 12.4205C8.58152 12.8601 8.43761 13.9846 8.31301 14.9582C8.29474 15.1009 8.27689 15.2405 8.25858 15.3741C8.19097 16.0114 7.97092 16.6418 7.58762 17.2101C6.33511 19.067 3.81375 19.5565 1.95682 18.304C0.0998936 17.0515 -0.390738 14.5304 0.861776 12.6734C1.51136 11.7104 2.50224 11.1151 3.56472 10.9399L3.56322 10.9384C6.63307 10.4932 7.20222 7.02864 6.64041 6.08487L6.46013 5.81759Z"
                fill="#8142E3"
              />
            </svg>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[15px] font-semibold tracking-tight">
              Activepieces
            </span>
            <span
              className="hidden rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider sm:inline-block"
              style={{
                backgroundColor: 'var(--ap-surface-subtle)',
                color: 'var(--ap-text-muted)',
              }}
            >
              Studio
            </span>
          </div>
        </div>

        <nav className="flex items-center gap-1" aria-label="Workspace views">
          <button
            type="button"
            data-testid="ap-nav-flows"
            onClick={() => onSelectTab('flows')}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
            style={
              activeTab === 'flows'
                ? {
                    backgroundColor: 'var(--ap-violet-soft)',
                    color: 'var(--ap-violet)',
                  }
                : {
                    color: 'var(--ap-text-secondary)',
                  }
            }
          >
            <Workflow className="h-4 w-4" />
            <span>Flows</span>
            <span
              data-testid="ap-flow-count"
              className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none"
              style={
                activeTab === 'flows'
                  ? {
                      backgroundColor: 'var(--ap-violet)',
                      color: '#ffffff',
                    }
                  : {
                      backgroundColor: 'var(--ap-surface-subtle)',
                      color: 'var(--ap-text-secondary)',
                    }
              }
            >
              {flowCount}
            </span>
          </button>

          <button
            type="button"
            data-testid="ap-nav-runs"
            onClick={() => onSelectTab('runs')}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
            style={
              activeTab === 'runs'
                ? {
                    backgroundColor: 'var(--ap-violet-soft)',
                    color: 'var(--ap-violet)',
                  }
                : {
                    color: 'var(--ap-text-secondary)',
                  }
            }
          >
            <History className="h-4 w-4" />
            <span>Runs</span>
            <span
              className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none"
              style={{
                backgroundColor: 'var(--ap-surface-subtle)',
                color: 'var(--ap-text-secondary)',
              }}
            >
              {runCount}
            </span>
          </button>

          <button
            type="button"
            data-testid="ap-nav-templates"
            onClick={() => onSelectTab('templates')}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
            style={
              activeTab === 'templates'
                ? {
                    backgroundColor: 'var(--ap-violet-soft)',
                    color: 'var(--ap-violet)',
                  }
                : {
                    color: 'var(--ap-text-secondary)',
                  }
            }
          >
            <LayoutTemplate className="h-4 w-4" />
            <span>Templates</span>
          </button>
        </nav>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onImportClick}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:opacity-90"
          style={{
            backgroundColor: 'var(--ap-surface)',
            borderColor: 'var(--ap-border)',
            color: 'var(--ap-text-secondary)',
          }}
        >
          <FileUp className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Import JSON</span>
        </button>

        <button
          type="button"
          data-testid="ap-open-ai-btn"
          onClick={onOpenAiDrawer}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors"
          style={{
            backgroundColor: 'var(--ap-violet-soft)',
            borderColor: 'var(--ap-violet-border)',
            color: 'var(--ap-violet)',
          }}
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>AI Flow Architect</span>
        </button>
      </div>
    </header>
  );
}
