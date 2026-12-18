import { cn } from '../../lib/utils';

// CSS-only tooltip (hover + keyboard focus), positioned above the trigger.
export function Tooltip({ label, children, className }) {
  return (
    <span className={cn('group relative inline-flex', className)} tabIndex={0} aria-label={label}>
      {children}
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-2 -translate-x-1/2 whitespace-nowrap rounded-control bg-ink px-2.5 py-1 text-xs text-page opacity-0 shadow-pop transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {label}
      </span>
    </span>
  );
}
