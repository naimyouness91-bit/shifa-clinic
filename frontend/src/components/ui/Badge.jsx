import { cn } from '../../lib/utils';

// Each variant pairs a soft background with a text color that meets
// WCAG AA (>= 4.5:1) in BOTH themes (dark: softdark/dark token pairs).
// Verify with frontend/scripts/check-contrast.mjs.
const VARIANTS = {
  slate: 'bg-surfacemuted text-inksecondary',
  teal: 'bg-primary-soft text-primary-hover dark:bg-primary-softdark dark:text-primary-ring',
  green: 'bg-success-soft text-success dark:bg-success-softdark dark:text-success-dark',
  amber: 'bg-warning-soft text-warning dark:bg-warning-softdark dark:text-warning-dark',
  orange: 'bg-accent-soft text-accent-strong dark:bg-accent-softdark dark:text-accent-dark',
  red: 'bg-danger-soft text-danger dark:bg-danger-softdark dark:text-danger-dark',
  sky: 'bg-info-soft text-info dark:bg-info-softdark dark:text-info-dark',
};

export function Badge({ variant = 'slate', className, children, hideDot = false }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium leading-5',
        VARIANTS[variant] ?? VARIANTS.slate,
        className
      )}
    >
      {hideDot ? null : (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
      )}
      {children}
    </span>
  );
}

const RDV_STATUS = {
  en_attente: { variant: 'amber', label: 'En attente' },
  confirme: { variant: 'teal', label: 'Confirmé' },
  termine: { variant: 'slate', label: 'Terminé' },
  annule: { variant: 'red', label: 'Annulé' },
  absent: { variant: 'orange', label: 'Absent' },
};

const PAIEMENT_STATUS = {
  paye: { variant: 'green', label: 'Payé' },
  partiel: { variant: 'amber', label: 'Partiel' },
  impaye: { variant: 'red', label: 'Impayé' },
};

// Maps domain statuses to Badge variants with French labels.
export function StatusBadge({ status, kind = 'rendez_vous', className }) {
  const map = kind === 'paiement' ? PAIEMENT_STATUS : RDV_STATUS;
  const entry = map[status] ?? { variant: 'slate', label: status ?? '—' };
  return (
    <Badge variant={entry.variant} className={className}>
      {entry.label}
    </Badge>
  );
}
