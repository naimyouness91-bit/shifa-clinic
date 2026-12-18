import { formatDateFr } from '../../lib/format';
import { cn } from '../../lib/utils';
import { TableCell, TableRow } from './Table';

// Shared day-grouping helpers + header (used by Rendez-vous list and
// admin Consultations list — grouped client-side on the current page).

export function isSameLocalDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

// "mercredi 16 décembre" (year omitted when it is the current year).
function longDateNoYear(dateStr, now) {
  const d = new Date(`${dateStr}T12:00:00`);
  const s = formatDateFr(d);
  const noYear = d.getFullYear() === now.getFullYear() ? s.replace(/\s+\d{4}$/, '') : s;
  return noYear.charAt(0).toLowerCase() + noYear.slice(1);
}

// "Aujourd'hui · mercredi 16 décembre", "Demain · …", "Hier · …" (when
// yesterdayLabel is provided), otherwise the plain long date.
export function dayGroupLabel(dateStr, now = new Date(), { tomorrowLabel = 'Demain', yesterdayLabel = null } = {}) {
  const d = new Date(`${dateStr}T12:00:00`);
  const dateOnly = dateStr.slice(0, 10);
  if (isSameLocalDay(d, now)) return `Aujourd'hui · ${longDateNoYear(dateOnly, now)}`;
  if (tomorrowLabel) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (isSameLocalDay(d, tomorrow)) return `${tomorrowLabel} · ${longDateNoYear(dateOnly, now)}`;
  }
  if (yesterdayLabel) {
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (isSameLocalDay(d, yesterday)) return `${yesterdayLabel} · ${longDateNoYear(dateOnly, now)}`;
  }
  return longDateNoYear(dateOnly, now);
}

// Groups rows by local day (first-seen order preserved — the server
// already sorted them), each group carrying its day header label.
export function groupRowsByDay(rows, now = new Date(), getDate = (r) => r.date_debut, labelOptions) {
  const groups = [];
  const byKey = new Map();
  for (const row of rows) {
    const key = String(getDate(row)).slice(0, 10);
    if (!byKey.has(key)) {
      const g = {
        key,
        label: dayGroupLabel(key, now, labelOptions),
        isToday: isSameLocalDay(new Date(`${key}T12:00:00`), now),
        rows: [],
      };
      byKey.set(key, g);
      groups.push(g);
    }
    byKey.get(key).rows.push(row);
  }
  return groups;
}

// Day separator. variant="table": a full-width TableRow (colSpan).
// variant="mobile": a plain tinted div (today uses the brand tint).
export function DayGroupHeader({ label, count, countLabel = 'rendez-vous', isToday = false, colSpan = 6, variant = 'table' }) {
  const tintClass = isToday ? 'bg-primary-soft dark:bg-primary-softdark' : 'bg-surfacemuted/60';
  const countText = `${count} ${countLabel}`;
  if (variant === 'mobile') {
    return (
      <div className={cn('flex items-center justify-between gap-3 px-4 py-2', tintClass)}>
        <span className="text-sm font-semibold text-ink">{label}</span>
        <span className="shrink-0 text-xs tabular-nums text-inkmuted">{countText}</span>
      </div>
    );
  }
  return (
    <TableRow className={cn('hover:bg-transparent', tintClass)} style={{ height: 'auto' }}>
      <TableCell colSpan={colSpan} className="py-2">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-ink">{label}</span>
          <span className="shrink-0 text-xs tabular-nums text-inkmuted">{countText}</span>
        </div>
      </TableCell>
    </TableRow>
  );
}
