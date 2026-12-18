import { RotateCcw } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './Button';

// Shared filter bar: one-line responsive layout (1 col mobile, 2 cols
// tablet, auto flow desktop) with aligned labels/controls (all h-10).
// State lives in the URL (owned by the page); this component only renders.
export function FilterBar({
  children,
  onReset,
  showReset = false,
  resetLabel = 'Réinitialiser',
  className,
}) {
  return (
    <div className={cn('mb-4 flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end', className)}>
      <div className="grid w-full min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:flex lg:flex-1 lg:flex-wrap">
        {children}
      </div>
      {showReset ? (
        <Button
          variant="ghost"
          size="sm"
          icon={RotateCcw}
          onClick={onReset}
          className="h-10 shrink-0 self-start lg:self-auto"
        >
          {resetLabel}
        </Button>
      ) : null}
    </div>
  );
}

// One labelled filter control. Label is rendered consistently above the
// control so every field shares the same baseline/height.
export function FilterField({ label, htmlFor, className, children }) {
  return (
    <div className={cn('min-w-0', className)}>
      <label
        htmlFor={htmlFor}
        className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted"
      >
        {label}
      </label>
      {children}
    </div>
  );
}
