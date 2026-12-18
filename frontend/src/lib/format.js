import { format } from 'date-fns';
import { fr } from 'date-fns/locale/fr';

// Single money formatter used everywhere: "11 207,35 MAD"
// (narrow no-break space U+202F as thousands separator, comma decimal).
export function formatMoney(value) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const [intPart, decPart] = Math.abs(safe).toFixed(2).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${grouped},${decPart} MAD`;
}

function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function capitalizeFirst(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

// Same grouping/decimal rules as formatMoney, without the "MAD" unit
// (for tables whose header already carries "(MAD)").
export function formatMoneyAmount(value) {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  const sign = safe < 0 ? '-' : '';
  const [intPart, decPart] = Math.abs(safe).toFixed(2).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${grouped},${decPart}`;
}

// "mardi 16 décembre 2026"
export function formatDateFr(value) {
  const date = toDate(value);
  if (!date) return '—';
  return capitalizeFirst(format(date, 'EEEE d MMMM yyyy', { locale: fr }));
}

// "16 déc. 2026" (compact, for tables)
export function formatDateShortFr(value) {
  const date = toDate(value);
  if (!date) return '—';
  return format(date, 'd MMM yyyy', { locale: fr });
}

// "14:30"
export function formatTimeFr(value) {
  const date = toDate(value);
  if (!date) return '—';
  return format(date, 'HH:mm');
}

export function formatDateTimeFr(value) {
  const date = toDate(value);
  if (!date) return '—';
  return `${formatDateShortFr(date)} · ${formatTimeFr(date)}`;
}

// Trend comparison for KPI chips.
// - No base (null/undefined/0/non-finite) -> null (chip hidden, never NaN/Infinity).
// - Base < 5 -> neutral absolute comparison (no percentage, no arrow/color).
// - Base >= 5 -> percentage chip with positive/negative tone.
export function computeTrendDelta(current, previous, { baseLabel = 'vs hier', formatPrevious } = {}) {
  if (previous === null || previous === undefined) return null;
  const prev = Number(previous);
  const curr = Number(current);
  if (!Number.isFinite(prev) || !Number.isFinite(curr) || prev === 0) return null;

  if (Math.abs(prev) < 5) {
    return {
      text: formatPrevious ? formatPrevious(prev) : String(prev),
      tone: 'neutral',
      label: baseLabel,
    };
  }

  const pct = ((curr - prev) / Math.abs(prev)) * 100;
  if (!Number.isFinite(pct)) return null;
  const rounded = Math.round(pct * 10) / 10;
  return {
    text: `${rounded > 0 ? '+' : ''}${String(rounded).replace('.', ',')} %`,
    tone: rounded >= 0 ? 'positive' : 'negative',
    label: baseLabel,
  };
}

// Age in years from a birth date (Date object or "YYYY-MM-DD" string).
export function computeAge(dateNaissance, at = new Date()) {
  if (!dateNaissance) return null;
  const raw = dateNaissance instanceof Date ? dateNaissance : new Date(`${String(dateNaissance).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(raw.getTime())) return null;
  let age = at.getFullYear() - raw.getFullYear();
  const monthDiff = at.getMonth() - raw.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && at.getDate() < raw.getDate())) age -= 1;
  return age >= 0 ? age : null;
}

// "0612345678" -> "06 12 34 56 78" (Moroccan numbers); other inputs untouched.
export function formatPhone(value) {
  if (!value) return '—';
  const digits = String(value).replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) {
    return digits.match(/.{1,2}/g).join(' ');
  }
  if (digits.length === 12 && digits.startsWith('212')) {
    return `+212 ${digits.slice(3).match(/.{1,2}/g).join(' ')}`;
  }
  return String(value);
}
