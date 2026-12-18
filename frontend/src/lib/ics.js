// Client-side .ics generation for a rendez-vous.
function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatIcsDateTime(wall) {
  // "2026-12-16T09:00:00" / "2026-12-16 09:00:00" -> "20261216T090000"
  const [datePart, timePart = '00:00:00'] = wall.split(/[T ]/);
  const [y, mo, d] = datePart.split('-');
  const [h, mi, s = '00'] = timePart.split(':');
  return `${y}${pad2(Number(mo))}${pad2(Number(d))}T${pad2(Number(h))}${pad2(Number(mi))}${pad2(Number(s))}`;
}

function escapeIcs(text) {
  return String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

export function buildIcsContent(rendezVous, medecinNom) {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;
  const summary = `Rendez-vous avec ${medecinNom ?? 'votre médecin'} — Shifa`;
  const description = rendezVous.motif
    ? `Motif : ${rendezVous.motif}`
    : 'Consultation à la clinique Shifa.';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Shifa//Rendez-vous//FR',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:rdv-${rendezVous.id}@shifa`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${formatIcsDateTime(rendezVous.date_debut)}`,
    `DTEND:${formatIcsDateTime(rendezVous.date_fin)}`,
    `SUMMARY:${escapeIcs(summary)}`,
    `DESCRIPTION:${escapeIcs(description)}`,
    'LOCATION:Shifa',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

export function downloadIcs(rendezVous, medecinNom) {
  const content = buildIcsContent(rendezVous, medecinNom);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `rendez-vous-shifa-${rendezVous.id}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}
