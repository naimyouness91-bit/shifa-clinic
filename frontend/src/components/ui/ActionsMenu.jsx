import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { MoreHorizontal } from 'lucide-react';
import { cn } from '../../lib/utils';

const MENU_WIDTH = 224; // w-56
const ITEM_HEIGHT = 36;
const REASON_LINE_HEIGHT = 16;

function estimateMenuHeight(items) {
  const content = items.reduce((total, item) => {
    const reasonHeight = item.reason
      ? Math.ceil(String(item.reason).length / 30) * REASON_LINE_HEIGHT + 10
      : 0;
    return total + ITEM_HEIGHT + reasonHeight;
  }, 12);
  return Math.min(content, 400);
}

// Row actions dropdown: items = [{ label, icon: Icon, onClick, to, danger, disabled, title, reason }].
// `reason` renders a visible explanatory note under the item (never
// tooltip-only), used for disabled destructive actions.
// Rendered in a portal with fixed positioning so scroll containers never clip
// it. Clicks stop propagating so clickable table rows don't navigate.
export function ActionsMenu({ items, label = 'Actions' }) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const visibleItems = (items ?? []).filter((item) => !item.hidden);

  useEffect(() => {
    if (!open) return undefined;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const estimatedHeight = estimateMenuHeight(visibleItems);
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < estimatedHeight + 8 && rect.top > spaceBelow;
      const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
      const top = openUp
        ? Math.max(8, rect.top - estimatedHeight - 4)
        : Math.min(rect.bottom + 4, window.innerHeight - 8);
      setPosition({ top, left });
    };

    const onMouseDown = (e) => {
      if (triggerRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    updatePosition();
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, visibleItems.length]);

  if (visibleItems.length === 0) return null;

  const openMenu = (e) => {
    e.stopPropagation();
    if (open) {
      setOpen(false);
      return;
    }
    const trigger = triggerRef.current;
    if (trigger) {
      const rect = trigger.getBoundingClientRect();
      const estimatedHeight = estimateMenuHeight(visibleItems);
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < estimatedHeight + 8 && rect.top > spaceBelow;
      const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
      const top = openUp
        ? Math.max(8, rect.top - estimatedHeight - 4)
        : Math.min(rect.bottom + 4, window.innerHeight - 8);
      setPosition({ top, left });
    }
    setOpen(true);
  };

  const itemClass = (item) =>
    cn(
      'flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm transition-colors duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-50',
      item.danger
        ? 'text-danger hover:bg-danger-soft'
        : 'text-ink hover:bg-surfacemuted'
    );

  return (
    <div
      className="relative inline-block"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setOpen(false);
          triggerRef.current?.focus();
        }
        e.stopPropagation();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={openMenu}
        className="inline-flex h-9 w-9 items-center justify-center rounded-control text-ink transition-colors duration-150 ease-out hover:bg-surfacemuted hover:text-primary-hover dark:hover:text-teal-300"
      >
        <MoreHorizontal className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
      </button>
      {open && position
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="nice-scroll fixed z-50 overflow-y-auto rounded-card border border-line bg-surface py-1.5 shadow-pop"
              style={{
                top: position.top,
                left: position.left,
                width: MENU_WIDTH,
                maxHeight: 'min(75vh, 400px)',
              }}
            >
              {visibleItems.map((item, index) => {
                const reasonId = item.reason ? `${menuId}-reason-${index}` : undefined;
                const content = (
                  <>
                    {item.icon ? <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" /> : null}
                    {item.label}
                  </>
                );
                return (
                  <div key={item.label} className={cn(item.reason && 'pb-1')}>
                    {item.to ? (
                      <Link
                        to={item.to}
                        role="menuitem"
                        onClick={() => setOpen(false)}
                        className={itemClass(item)}
                      >
                        {content}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={item.disabled}
                        title={item.title}
                        aria-describedby={reasonId}
                        onClick={() => {
                          setOpen(false);
                          item.onClick?.();
                        }}
                        className={itemClass(item)}
                      >
                        {content}
                      </button>
                    )}
                    {item.reason ? (
                      <p
                        id={reasonId}
                        className="px-3.5 pb-0.5 pt-0.5 text-xs leading-4 text-inkmuted"
                      >
                        {item.reason}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
