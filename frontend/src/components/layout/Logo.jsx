import { cn } from '../../lib/utils';

// Shifa mark: rounded teal square, white medical cross whose upper-right
// arm carries a small leaf in teal-300. Solid colors only (no gradient).
export function LogoMark({ className }) {
  return (
    <svg viewBox="0 0 64 64" className={cn('h-9 w-9 shrink-0', className)} role="img" aria-label="Shifa">
      <rect width="64" height="64" rx="14" fill="#0f766e" />
      <path d="M28 18h8v10h10v8H36v10h-8V36H18v-8h10V18z" fill="#ffffff" />
      <path d="M47 11c4.5 1 7.5 4.5 8 9-4-.5-7.5-4-8-9z" fill="#5eead4" />
    </svg>
  );
}

export function Logo({ collapsed = false, light = false, className }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      {!collapsed ? (
        <span className="leading-tight">
          <span className={cn('block font-display text-lg font-bold tracking-tight', light ? 'text-white' : 'text-ink')}>Shifa</span>
          <span className={cn('block text-[11px] leading-4', light ? 'text-teal-100/80' : 'text-inkmuted')}>Votre santé, simplifiée</span>
        </span>
      ) : null}
    </span>
  );
}
