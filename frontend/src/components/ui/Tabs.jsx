import { cn } from '../../lib/utils';

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div role="tablist" aria-label="Onglets" className={cn('flex gap-1 border-b border-line', className)}>
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              '-mb-px border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors duration-150 ease-out',
              active
                ? 'border-primary text-primary dark:text-teal-300'
                : 'border-transparent text-inksecondary hover:border-ink/25 hover:text-ink'
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
