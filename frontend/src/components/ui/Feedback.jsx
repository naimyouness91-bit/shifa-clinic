import { cn } from '../../lib/utils';
import { EmptyIllustration } from './EmptyIllustration';

export function Skeleton({ className }) {
  return (
    <div
      className={cn('skeleton-shimmer rounded-control bg-surfacemuted', className)}
      aria-hidden="true"
    />
  );
}

export function EmptyState({ icon: Icon, title, description, action, className, illustrated = false }) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-card border border-dashed border-line bg-surface px-6 py-12 text-center',
        className
      )}
    >
      {illustrated ? (
        <EmptyIllustration className="mb-4 h-24 w-40" />
      ) : Icon ? (
        <span className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-full bg-primary-soft text-primary dark:bg-teal-900/40 dark:text-teal-300">
          <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </span>
      ) : null}
      <h3 className="font-display text-base font-semibold text-ink">{title}</h3>
      {description ? <p className="mt-1 max-w-md text-sm leading-5 text-inksecondary">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
