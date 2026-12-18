import { forwardRef, useCallback, useRef } from 'react';
import { ChevronDown, CalendarDays } from 'lucide-react';
import { cn } from '../../lib/utils';

const controlClass =
  'w-full rounded-control border border-line bg-surface px-3 text-sm text-ink shadow-[inset_0_1px_2px_rgba(16,35,31,0.03)] placeholder:text-inkmuted transition-colors duration-150 ease-out hover:border-ink/25 disabled:cursor-not-allowed disabled:bg-surfacemuted disabled:text-inkmuted';

export const Label = forwardRef(function Label({ className, children, required, ...props }, ref) {
  return (
    <label ref={ref} className={cn('mb-1.5 block text-sm font-medium text-ink', className)} {...props}>
      {children}
      {required ? <span className="ml-0.5 text-danger" aria-hidden="true"> *</span> : null}
    </label>
  );
});

export function FormField({ label, htmlFor, error, description, required, className, children }) {
  return (
    <div className={className}>
      {label ? (
        <Label htmlFor={htmlFor} required={required}>
          {label}
        </Label>
      ) : null}
      {children}
      {error ? (
        <p id={`${htmlFor ?? 'field'}-error`} role="alert" className="mt-1.5 text-[13px] text-danger">
          {error}
        </p>
      ) : description ? (
        <p className="mt-1.5 text-xs leading-4 text-inkmuted">{description}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef(function Input({ className, hasError, ...props }, ref) {
  return (
    <input
      ref={ref}
      aria-invalid={hasError || undefined}
      className={cn(
        controlClass,
        'h-10',
        hasError && 'border-danger hover:border-danger',
        className
      )}
      {...props}
    />
  );
});

export const Textarea = forwardRef(function Textarea({ className, hasError, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      aria-invalid={hasError || undefined}
      rows={props.rows ?? 3}
      className={cn(controlClass, 'py-2 leading-5', hasError && 'border-danger hover:border-danger', className)}
      {...props}
    />
  );
});

export const Select = forwardRef(function Select({ className, hasError, children, ...props }, ref) {
  return (
    <div className="relative">
      <select
        ref={ref}
        aria-invalid={hasError || undefined}
        className={cn(
          controlClass,
          'h-10 appearance-none pr-9',
          hasError && 'border-danger hover:border-danger',
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-inkmuted"
        aria-hidden="true"
      />
    </div>
  );
});

export const Checkbox = forwardRef(function Checkbox({ label, className, ...props }, ref) {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-sm text-ink', className)}>
      <input
        ref={ref}
        type="checkbox"
        className="h-4 w-4 rounded border-line accent-primary disabled:cursor-not-allowed"
        {...props}
      />
      {label}
    </label>
  );
});

// Native date input with a single custom calendar icon. The browser's own
// picker indicator is hidden in index.css; the icon is a button that opens
// the native picker via showPicker().
export const DateField = forwardRef(function DateField({ className, ...props }, ref) {
  const inputRef = useRef(null);

  const setRefs = useCallback(
    (node) => {
      inputRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref]
  );

  const openPicker = () => {
    try {
      inputRef.current?.showPicker?.();
    } catch {
      inputRef.current?.focus();
    }
  };

  return (
    <div className="relative">
      <Input ref={setRefs} type="date" className={cn('pr-9 [color-scheme:light] dark:[color-scheme:dark]', className)} {...props} />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Ouvrir le calendrier"
        onClick={openPicker}
        className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-inkmuted transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-ink"
      >
        <CalendarDays className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
});
