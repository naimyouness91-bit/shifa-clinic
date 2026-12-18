// Local wall-clock helpers for the rendez-vous module.
// Dates/datetimes are handled as strings ("YYYY-MM-DD", "YYYY-MM-DD HH:mm:ss")
// to avoid timezone shifts between JS and MariaDB DATETIME columns.

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatDateOnlyParts(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function todayLocalString(date = new Date()) {
  return formatDateOnlyParts(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

export function nowLocalString(date = new Date()) {
  return `${todayLocalString(date)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

// Exact "YYYY-MM-DD" and a real calendar date (2026-02-30 is rejected).
export function isValidDateOnly(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return (
    date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
  );
}

const JOUR_BY_UTC_DAY = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

export function weekdayFrFromDateOnly(dateOnly) {
  const [y, m, d] = dateOnly.split('-').map(Number);
  return JOUR_BY_UTC_DAY[new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay()];
}

export function addDaysToDateOnly(dateOnly, days) {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  date.setUTCDate(date.getUTCDate() + days);
  return formatDateOnlyParts(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

export function timeToMinutes(time) {
  const [h, m] = String(time).split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes) {
  return `${pad2(Math.floor(totalMinutes / 60))}:${pad2(totalMinutes % 60)}`;
}

// Parses an appointment datetime sent by clients:
//  - naive wall time "2026-12-16T09:00:00" / "2026-12-16 09:00" (kept as-is)
//  - ISO with timezone "2026-12-16T09:00:00Z" / "+01:00" (converted to local wall time)
// Returns { wall: 'YYYY-MM-DD HH:mm:ss', date: 'YYYY-MM-DD', time: 'HH:mm', seconds }
// or null when unparseable / not a real calendar datetime.
export function parseAppointmentDateTime(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim();

  const naive = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (naive) {
    const [, y, mo, d, h, mi, s = '00'] = naive;
    const dateOnly = `${y}-${mo}-${d}`;
    if (!isValidDateOnly(dateOnly)) return null;
    if (Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return null;
    return {
      wall: `${dateOnly} ${h}:${mi}:${s}`,
      date: dateOnly,
      time: `${h}:${mi}`,
      seconds: Number(s),
    };
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  // Must look like a datetime carrying a timezone designator.
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
  const date = todayLocalString(parsed);
  const time = `${pad2(parsed.getHours())}:${pad2(parsed.getMinutes())}`;
  return {
    wall: `${date} ${time}:${pad2(parsed.getSeconds())}`,
    date,
    time,
    seconds: parsed.getSeconds(),
  };
}

export function isValidAppointmentDateTime(input) {
  return parseAppointmentDateTime(input) !== null;
}

// Window of the previous month matching the current month for the same
// day-of-month: [first day of previous month, min(prev start + dayOfMonth, current month start)).
// Returns wall-clock bounds ("YYYY-MM-DD 00:00:00" ... "YYYY-MM-DD 00:00:00").
export function previousMonthSamePeriodBounds() {
  const now = new Date();
  const dayOfMonth = now.getDate();
  const prevStartUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1, 12));
  const currentStartUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1, 12));
  const prevEndUtc = new Date(prevStartUtc);
  prevEndUtc.setUTCDate(prevEndUtc.getUTCDate() + dayOfMonth);
  const clampedEnd = prevEndUtc > currentStartUtc ? currentStartUtc : prevEndUtc;
  const wall = (d) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} 00:00:00`;
  return { start: wall(prevStartUtc), endExclusive: wall(clampedEnd) };
}
