import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export function PageHeader({ title, description, breadcrumbs = [], actions }) {
  return (
    <div className="mb-6">
      {breadcrumbs.length > 0 ? (
        <nav aria-label="Fil d'Ariane" className="mb-2 flex items-center gap-1 text-xs text-inkmuted">
          {breadcrumbs.map((crumb, i) => (
            <span key={`${crumb.label}-${i}`} className="inline-flex items-center gap-1">
              {i > 0 ? <ChevronRight className="h-3 w-3" aria-hidden="true" /> : null}
              {crumb.href && i < breadcrumbs.length - 1 ? (
                <Link to={crumb.href} className="rounded transition-colors duration-150 ease-out hover:text-ink">
                  {crumb.label}
                </Link>
              ) : (
                <span aria-current={i === breadcrumbs.length - 1 ? 'page' : undefined} className={i === breadcrumbs.length - 1 ? 'text-inksecondary' : undefined}>
                  {crumb.label}
                </span>
              )}
            </span>
          ))}
        </nav>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[30px] font-semibold leading-[38px] text-ink">{title}</h1>
          {description ? <p className="mt-1 max-w-2xl text-sm leading-[22px] text-inksecondary">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
