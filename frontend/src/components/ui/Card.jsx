import { cn } from '../../lib/utils';

export function Card({ className, interactive = false, children, ...props }) {
  return (
    <section
      className={cn(
        'rounded-card border border-line bg-surface shadow-card',
        interactive &&
          'transition duration-150 ease-out hover:-translate-y-px hover:shadow-pop',
        className
      )}
      {...props}
    >
      {children}
    </section>
  );
}

export function CardHeader({ className, children }) {
  return <div className={cn('border-b border-line px-5 py-4', className)}>{children}</div>;
}

export function CardTitle({ className, children }) {
  return (
    <h3 className={cn('font-display text-base font-semibold leading-6 text-ink', className)}>
      {children}
    </h3>
  );
}

export function CardContent({ className, children }) {
  return <div className={cn('px-5 py-4', className)}>{children}</div>;
}

export function CardFooter({ className, children }) {
  return (
    <div className={cn('border-t border-line px-5 py-3', className)}>{children}</div>
  );
}
