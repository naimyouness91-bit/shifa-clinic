import { useEffect, useId } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

export function Drawer({ open, onClose, title, children, side = 'right', className }) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50" role="presentation">
      <button type="button" aria-label="Fermer" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          'absolute top-0 flex h-full w-full max-w-sm flex-col bg-surface shadow-pop transition-transform duration-150 ease-out',
          side === 'right' ? 'right-0 border-l border-line' : 'left-0 border-r border-line',
          className
        )}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 id={titleId} className="font-display text-base font-semibold text-ink">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le panneau"
            className="rounded-control p-1.5 text-inksecondary transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 nice-scroll">{children}</div>
      </aside>
    </div>
  );
}
