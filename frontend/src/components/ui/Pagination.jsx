import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';

function pageRange(page, totalPages) {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const pages = [1, 2, page - 1, page, page + 1, totalPages - 1, totalPages]
    .filter((p, idx, arr) => p >= 1 && p <= totalPages && arr.indexOf(p) === idx)
    .sort((a, b) => a - b);
  const result = [];
  for (let i = 0; i < pages.length; i++) {
    result.push(pages[i]);
    if (i + 1 < pages.length && pages[i + 1] - pages[i] > 1) result.push('…');
  }
  return result;
}

export function Pagination({ page, totalPages, onChange, className }) {
  if (!totalPages || totalPages < 1) return null;

  const btnBase =
    'inline-flex h-8 min-w-8 items-center justify-center rounded-control px-2 text-sm transition-colors duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <nav aria-label="Pagination" className={cn('flex items-center gap-1', className)}>
      <button
        type="button"
        className={cn(btnBase, 'text-inksecondary hover:bg-surfacemuted')}
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        aria-label="Page précédente"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>

      {pageRange(page, totalPages).map((p, i) =>
        p === '…' ? (
          <span key={`gap-${i}`} className="px-1 text-inkmuted" aria-hidden="true">
            …
          </span>
        ) : (
          <button
            key={p}
            type="button"
            aria-current={p === page ? 'page' : undefined}
            onClick={() => onChange(p)}
            className={cn(
              btnBase,
              'tabular-nums',
              p === page
                ? 'bg-primary text-white hover:bg-primary-hover'
                : 'text-inksecondary hover:bg-surfacemuted hover:text-ink'
            )}
          >
            {p}
          </button>
        )
      )}

      <button
        type="button"
        className={cn(btnBase, 'text-inksecondary hover:bg-surfacemuted')}
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        aria-label="Page suivante"
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </nav>
  );
}
