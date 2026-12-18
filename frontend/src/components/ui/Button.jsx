import { forwardRef } from 'react';
import { cn } from '../../lib/utils';
import { Spinner } from './Spinner';

const VARIANTS = {
  primary:
    'bg-primary text-white shadow-buttonprimary hover:bg-primary-hover dark:bg-primary dark:text-white dark:hover:bg-primary-hover disabled:bg-surfacemuted disabled:text-inkmuted',
  secondary:
    'bg-surface text-ink border border-line shadow-card hover:bg-surfacemuted disabled:text-inkmuted',
  ghost: 'text-inksecondary hover:bg-surfacemuted hover:text-ink disabled:text-inkmuted',
  danger: 'bg-danger text-white shadow-buttonprimary hover:brightness-95 disabled:bg-danger-soft disabled:text-danger',
};

const SIZES = {
  sm: 'h-8 px-3 text-[13px] gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
  icon: 'h-10 w-10 justify-center',
};

export const Button = forwardRef(function Button(
  { variant = 'primary', size = 'md', loading = false, icon: Icon, iconOnlyLabel, className, children, disabled, ...props },
  ref
) {
  const isIconOnly = size === 'icon';
  return (
    <button
      ref={ref}
      type={props.type ?? 'button'}
      disabled={disabled || loading}
      aria-label={isIconOnly ? iconOnlyLabel : undefined}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex select-none items-center justify-center rounded-control font-medium transition-colors duration-150 ease-out',
        'disabled:cursor-not-allowed disabled:opacity-70',
        VARIANTS[variant],
        SIZES[size],
        className
      )}
      {...props}
    >
      {loading ? <Spinner /> : Icon ? <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" /> : null}
      {!isIconOnly && children}
    </button>
  );
});
