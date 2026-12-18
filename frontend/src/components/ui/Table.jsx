import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '../../lib/utils';

export function Table({ className, wrapperClassName, children }) {
  return (
    <div className={cn('overflow-x-auto nice-scroll', wrapperClassName)}>
      <table className={cn('w-full border-collapse text-left text-sm', className)}>{children}</table>
    </div>
  );
}

export function TableHead({ className, children }) {
  return (
    <thead className={cn('sticky top-0 bg-surfacemuted/80 backdrop-blur', className)}>
      {children}
    </thead>
  );
}

export function TableBody({ className, children }) {
  return <tbody className={className}>{children}</tbody>;
}

export function TableRow({ className, children, ...props }) {
  return (
    <tr
      className={cn('h-14 border-b border-line transition-colors duration-150 ease-out last:border-0 hover:bg-surfacemuted/70', className)}
      {...props}
    >
      {children}
    </tr>
  );
}

export function TableCell({ className, children, numeric, ...props }) {
  return (
    <td
      className={cn('px-4 py-3.5 align-middle text-ink', numeric && 'text-right tabular-nums', className)}
      {...props}
    >
      {children}
    </td>
  );
}

// Sortable header cell: pass sortDirection ('asc' | 'desc' | undefined) and onSort.
export function TableHeaderCell({ children, sortDirection, onSort, numeric, className }) {
  const content = (
    <>
      <span>{children}</span>
      {onSort ? (
        sortDirection === 'asc' ? (
          <ArrowUp className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={2} aria-hidden="true" />
        ) : sortDirection === 'desc' ? (
          <ArrowDown className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={2} aria-hidden="true" />
        ) : (
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-inkmuted opacity-70" aria-hidden="true" />
        )
      ) : null}
    </>
  );

  return (
    <th
      scope="col"
      aria-sort={sortDirection === 'asc' ? 'ascending' : sortDirection === 'desc' ? 'descending' : undefined}
      className={cn(
        'whitespace-nowrap px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary',
        numeric && 'text-right',
        className
      )}
    >
      {onSort ? (
        <button
          type="button"
          onClick={onSort}
          className={cn(
            // Buttons do not inherit text-transform/font from the th, so
            // restate the header style here to keep sortable headers
            // visually identical (uppercase 11px, same tracking).
            'inline-flex items-center gap-1 rounded text-[11px] font-semibold uppercase tracking-[0.08em] transition-colors duration-150 ease-out hover:text-ink',
            numeric && 'flex-row-reverse'
          )}
        >
          {content}
        </button>
      ) : (
        content
      )}
    </th>
  );
}

export const Th = TableHeaderCell;
export const Td = TableCell;
