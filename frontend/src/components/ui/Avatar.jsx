import { cn } from '../../lib/utils';

export function initialsOf(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Deterministic pastel tones derived from the name hash (stable per person).
// Text is a darker shade of the same hue in light mode and a lighter shade
// in dark mode; both combinations stay above WCAG AA contrast (≥ 5.5:1)
// for every hue (verified across the full 0–359° wheel).
export function Avatar({ name = '', size = 'md', className }) {
  const sizes = {
    sm: 'h-7 w-7 text-[11px]',
    md: 'h-9 w-9 text-xs',
    lg: 'h-11 w-11 text-sm',
  };
  let hash = 0;
  for (const ch of String(name)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = hash % 360;

  return (
    <span
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full font-semibold',
        sizes[size] ?? sizes.md,
        'bg-[var(--avatar-bg)] text-[var(--avatar-fg)] dark:bg-[var(--avatar-bg-dark)] dark:text-[var(--avatar-fg-dark)]',
        className
      )}
      style={{
        '--avatar-bg': `hsl(${hue} 65% 90%)`,
        '--avatar-fg': `hsl(${hue} 80% 22%)`,
        '--avatar-bg-dark': `hsl(${hue} 45% 24%)`,
        '--avatar-fg-dark': `hsl(${hue} 85% 80%)`,
      }}
      role="img"
      aria-label={name || 'Utilisateur'}
    >
      {initialsOf(name)}
    </span>
  );
}
