import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale/fr';
import { getISOWeek } from 'date-fns';
import {
  ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, CalendarX, Download, Info,
  ReceiptText, Stethoscope, TriangleAlert, UserPlus, UserX, Users, Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import api from '../../api/axios';
import { cn } from '../../lib/utils';
import { computeTrendDelta, formatDateFr, formatDateShortFr, formatMoney } from '../../lib/format';
import { formatDisplayName } from '../../lib/roles';
import { CHART_COLORS } from '../../lib/chartPalette';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Badge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { DateField } from '../../components/ui/Form';
import { Skeleton, EmptyState } from '../../components/ui/Feedback';
import { StatCard } from '../../components/ui/StatCard';
import { Tooltip as UiTooltip } from '../../components/ui/Tooltip';
import { ChartTooltip, RevenueAreaChart, RdvStatusDonut } from '../dashboards/charts';

const PRESETS = [
  { id: '30j', label: '30 jours', months: 1, days: 30 },
  { id: '3m', label: '3 mois', months: 3, days: 90 },
  { id: '6m', label: '6 mois', months: 6, days: 180 },
  { id: '12m', label: '12 mois', months: 12, days: 365 },
  { id: 'custom', label: 'Personnalisée' },
];

const WEEKDAYS_FR = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

function pad2(n) { return String(n).padStart(2, '0'); }
function toDateString(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function shiftDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}
function monthsBetween(fromStr, toStr) {
  const from = new Date(`${fromStr}T12:00:00`);
  const to = new Date(`${toStr}T12:00:00`);
  const diff = (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth()) + 1;
  return Math.min(60, Math.max(1, diff));
}
function daysBetween(fromStr, toStr) {
  const from = new Date(`${fromStr}T12:00:00`);
  const to = new Date(`${toStr}T12:00:00`);
  const ms = to.getTime() - from.getTime();
  return Math.min(366, Math.max(1, Math.round(ms / 86400000) + 1));
}

// "20 juin → 16 déc. 2026" (year repeated only when the range spans years).
function fmtRange(fromStr, toStr) {
  const withYear = (s) => formatDateShortFr(`${s}T12:00:00`);
  const noYear = (s) => withYear(s).replace(/\s+\d{4}$/, '');
  return `${fromStr.slice(0, 4) === toStr.slice(0, 4) ? noYear(fromStr) : withYear(fromStr)} → ${withYear(toStr)}`;
}

function ratePercent(num, den) {
  return den > 0 ? Math.round((num / den) * 1000) / 10 : null;
}
function fmtPct(v) {
  return v === null || v === undefined ? '—' : `${String(v).replace('.', ',')} %`;
}
// Delta chip for a rate: same >= 5 base rule as other KPIs, tone inverted
// (a rising absence/cancellation rate is bad, falling is good) while the
// arrow keeps following the sign of the change.
function rateDelta(currentRate, previousRate) {
  const d = computeTrendDelta(currentRate, previousRate, { baseLabel: 'vs période précédente' });
  if (!d) return null;
  if (d.tone === 'positive') { d.tone = 'negative'; d.icon = 'up'; }
  else if (d.tone === 'negative') { d.tone = 'positive'; d.icon = 'down'; }
  return d;
}

function mondayOf(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

// Daily rows (non-cancelled counts) -> ISO-week rows, label "S51 · 14-20 déc."
function aggregateByWeek(rows) {
  const byMonday = new Map();
  for (const r of rows) {
    const monday = mondayOf(r.date);
    const key = toDateString(monday);
    const cur = byMonday.get(key) ?? { monday, total: 0 };
    cur.total += Number(r.total || 0);
    byMonday.set(key, cur);
  }
  return [...byMonday.values()]
    .sort((a, b) => a.monday - b.monday)
    .map((w) => {
      const sunday = new Date(w.monday);
      sunday.setDate(sunday.getDate() + 6);
      const sameMonth = w.monday.getMonth() === sunday.getMonth();
      const rangeLabel = sameMonth
        ? `${w.monday.getDate()}-${sunday.getDate()} ${format(sunday, 'MMM', { locale: fr })}`
        : `${format(w.monday, 'd MMM', { locale: fr })}–${format(sunday, 'd MMM', { locale: fr })}`;
      const weekNo = getISOWeek(w.monday);
      return {
        label: `S${weekNo} · ${rangeLabel}`,
        tooltipTitle: `Semaine ${weekNo} · ${rangeLabel} ${sunday.getFullYear()}`,
        total: w.total,
      };
    });
}

function RdvPeriodTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-control border border-line bg-surface px-3 py-2 shadow-pop">
      <p className="mb-1 text-xs font-medium text-inkmuted">{d.tooltipTitle ?? d.label}</p>
      <p className="flex items-center gap-2 text-sm text-ink">
        <span className="h-2 w-2 rounded-full" style={{ background: CHART_COLORS.teal }} aria-hidden="true" />
        <span className="tabular-nums font-medium">{d.total}</span>
        <span className="text-inkmuted">rendez-vous</span>
      </p>
    </div>
  );
}

function RdvParJourChart({ data, mode }) {
  return (
    <div className="h-[240px] w-full" role="img" aria-label="Graphique des rendez-vous par jour ou par semaine">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -14 }}>
          <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} strokeOpacity={0.4} />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
            dy={6}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: CHART_COLORS.axis }} />
          <Tooltip content={<RdvPeriodTooltip />} cursor={{ fill: CHART_COLORS.tealSoft, fillOpacity: 0.5 }} />
          <Bar dataKey="total" name="Rendez-vous" fill={CHART_COLORS.teal} radius={[5, 5, 0, 0]} barSize={mode === 'semaine' ? 26 : 14} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function SegmentedControl({ value, onChange, options, ariaLabel }) {
  return (
    <div className="inline-flex rounded-control border border-line bg-surfacemuted p-1" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'min-h-8 rounded-control px-3 text-sm font-medium transition-colors duration-150 ease-out',
            value === o.id ? 'bg-surface text-ink shadow-card' : 'text-inksecondary hover:text-ink'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SortTh({ label, sortKey, currentKey, dir, onSort, className }) {
  const active = currentKey === sortKey;
  const Icon = active ? (dir === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cn('px-3 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-inksecondary', className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        aria-label={`Trier par ${label}`}
        className="inline-flex items-center gap-1 hover:text-ink"
      >
        {label}
        <Icon className={cn('h-3.5 w-3.5', active ? 'text-primary' : 'opacity-40')} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </th>
  );
}

function InlineBar({ value, max, barClass, className }) {
  const pct = max > 0 ? Math.max(2, (Number(value || 0) / max) * 100) : 0;
  return (
    <span className={cn('block h-1.5 overflow-hidden rounded-full bg-surfacemuted', className ?? 'w-full max-w-[150px]')} aria-hidden="true">
      <span className={cn('block h-full rounded-full transition-[width] duration-150 ease-out', barClass)} style={{ width: `${pct}%` }} />
    </span>
  );
}

function FrequentationHeatmap({ data }) {
  const cells = data?.frequentation ?? [];
  const heures = data?.heures ?? [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  const joursNom = data?.jours ?? WEEKDAYS_FR;
  let max = 0;
  let peak = null;
  for (const c of cells) {
    if (c.total > max) { max = c.total; peak = c; }
  }
  const cellAt = (jour, heure) => cells.find((c) => c.jour === jour && c.heure === heure)?.total ?? 0;
  const alphaFor = (v) => (v === 0 || max === 0 ? 0.06 : 0.18 + 0.82 * (v / max));
  const legendSteps = [0.06, 0.3, 0.55, 0.8, 1];

  return (
    <div>
      <p className="mb-3 text-sm text-inksecondary" role="status">
        {peak && max > 0 ? (
          <>
            Heure de pointe :{' '}
            <span className="font-medium text-ink">
              {peak.jour_nom} {pad2(peak.heure)}:00
            </span>{' '}
            ({max} rendez-vous)
          </>
        ) : (
          'Aucun rendez-vous sur la période.'
        )}
      </p>
      <div className="overflow-x-auto nice-scroll">
        <div
          className="grid w-full gap-1"
          style={{ gridTemplateColumns: `3.5rem repeat(${heures.length}, minmax(0, 1fr))` }}
          role="table"
          aria-label="Fréquentation par jour de semaine et heure de début"
        >
          <span aria-hidden="true" />
          {heures.map((h) => (
            <span key={h} className="pb-1 text-center text-[10px] font-medium tabular-nums text-inkmuted sm:text-[11px]">
              {h}h
            </span>
          ))}
          {joursNom.map((jourNom, jour) => (
            <Fragment key={jour}>
              <span
                className="flex items-center pr-1 text-[11px] font-medium capitalize text-inksecondary sm:text-xs"
                role="rowheader"
              >
                {jourNom}
              </span>
              {heures.map((heure) => {
                const total = cellAt(jour, heure);
                const alpha = alphaFor(total);
                const label = `${jourNom} ${pad2(heure)}:00 · ${total} rendez-vous`;
                return (
                  <div
                    key={`${jour}-${heure}`}
                    role="cell"
                    tabIndex={0}
                    title={label}
                    aria-label={label}
                    className={cn(
                      'flex h-9 items-center justify-center rounded-md text-[11px] font-medium tabular-nums',
                      alpha >= 0.6 ? 'text-white' : 'text-ink'
                    )}
                    style={{ backgroundColor: `rgba(15, 118, 110, ${alpha})` }}
                  >
                    {total > 0 ? total : ''}
                  </div>
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-inkmuted">
        <span>Moins</span>
        {legendSteps.map((a) => (
          <span
            key={a}
            className="h-3 w-3 rounded-sm border border-line/60"
            style={{ backgroundColor: `rgba(15, 118, 110, ${a})` }}
            aria-hidden="true"
          />
        ))}
        <span>Plus</span>
        {max > 0 ? <span className="tabular-nums">(max. {max})</span> : null}
      </div>
    </div>
  );
}

export function StatistiquesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);
  const [freqMode, setFreqMode] = useState(null);
  const [perfSortKey, setPerfSortKey] = useState('revenue');
  const [perfSortDir, setPerfSortDir] = useState('desc');

  const preset = searchParams.get('periode') ?? '6m';
  const isCustom = preset === 'custom';
  const today = toDateString(new Date());
  const customFrom = searchParams.get('date_debut') ?? shiftDays(today, -89);
  const customTo = searchParams.get('date_fin') ?? today;

  const presetDef = PRESETS.find((p) => p.id === preset) ?? PRESETS[2];

  const range = useMemo(() => {
    if (isCustom) {
      return {
        fromDate: customFrom,
        toDate: customTo,
        date_debut: `${customFrom}T00:00:00`,
        date_fin: `${customTo}T23:59:59`,
        months: monthsBetween(customFrom, customTo),
        days: daysBetween(customFrom, customTo),
      };
    }
    const fromDate = shiftDays(today, -(presetDef.days - 1));
    return {
      fromDate,
      toDate: today,
      date_debut: `${fromDate}T00:00:00`,
      date_fin: `${today}T23:59:59`,
      months: presetDef.months,
      days: presetDef.days,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, customFrom, customTo]);

  // Previous period of equal length (for the range line).
  const prevToDate = shiftDays(range.fromDate, -1);
  const prevFromDate = shiftDays(prevToDate, -(range.days - 1));
  const rangeLabel = `${fmtRange(range.fromDate, range.toDate)} · comparé à la période précédente (${fmtRange(prevFromDate, prevToDate)})`;

  // Jour/Semaine defaults to Semaine beyond 60 days; reset on period change.
  useEffect(() => {
    setFreqMode(null);
  }, [range.fromDate, range.toDate]);
  const freqChartMode = freqMode ?? (range.days > 60 ? 'semaine' : 'jour');

  const setPreset = (id) => {
    const next = new URLSearchParams(searchParams);
    if (id === '6m') next.delete('periode');
    else next.set('periode', id);
    setSearchParams(next, { replace: true });
  };

  const overviewQ = useQuery({
    queryKey: ['stats', 'overview'],
    queryFn: async () => (await api.get('/stats/overview')).data.data,
  });
  const periodeQ = useQuery({
    queryKey: ['stats', 'periode', range.date_debut, range.date_fin],
    queryFn: async () =>
      (await api.get('/stats/periode', { params: { date_debut: range.date_debut, date_fin: range.date_fin } })).data.data,
  });
  const frequentationQ = useQuery({
    queryKey: ['stats', 'frequentation', range.date_debut, range.date_fin],
    queryFn: async () =>
      (await api.get('/stats/frequentation', { params: { date_debut: range.date_debut, date_fin: range.date_fin } })).data.data,
  });
  const revenusQ = useQuery({
    queryKey: ['stats', 'revenus-mensuels', range.months],
    queryFn: async () => (await api.get('/stats/revenus-mensuels', { params: { mois: range.months } })).data.data,
  });
  const parMedecinQ = useQuery({
    queryKey: ['stats', 'consultations-par-medecin', range.date_debut, range.date_fin],
    queryFn: async () =>
      (await api.get('/stats/consultations-par-medecin', { params: { date_debut: range.date_debut, date_fin: range.date_fin } })).data.data,
  });
  const parStatutQ = useQuery({
    queryKey: ['stats', 'rdv-par-statut', range.date_debut, range.date_fin],
    queryFn: async () =>
      (await api.get('/stats/rdv-par-statut', { params: { date_debut: range.date_debut, date_fin: range.date_fin } })).data.data,
  });
  const parJourQ = useQuery({
    queryKey: ['stats', 'rdv-par-jour', range.days, range.date_fin],
    queryFn: async () => (await api.get('/stats/rdv-par-jour', { params: { jours: range.days } })).data.data,
  });
  const topQ = useQuery({
    queryKey: ['stats', 'top-specialites', range.date_debut, range.date_fin],
    queryFn: async () =>
      (await api.get('/stats/top-specialites', { params: { date_debut: range.date_debut, date_fin: range.date_fin } })).data.data,
  });

  const revenus = useMemo(() => {
    const all = revenusQ.data?.revenus_mensuels ?? [];
    if (!isCustom) return all;
    const fromKey = customFrom.slice(0, 7);
    const toKey = customTo.slice(0, 7);
    return all.filter((r) => r.mois >= fromKey && r.mois <= toKey);
  }, [revenusQ.data, isCustom, customFrom, customTo]);

  const parJourAll = parJourQ.data?.rdv_par_jour ?? [];
  const parJour = isCustom
    ? parJourAll.filter((d) => d.date >= customFrom && d.date <= customTo)
    : parJourAll;
  const parJourTotal = parJour.reduce((acc, d) => acc + Number(d.total || 0), 0);
  const jourChartData = parJour.map((d) => ({
    label: formatDateShortFr(`${d.date}T12:00:00`),
    tooltipTitle: formatDateFr(`${d.date}T12:00:00`),
    total: d.total,
  }));
  const semaineChartData = useMemo(() => aggregateByWeek(parJour), [parJour]);
  const parJourChartData = freqChartMode === 'semaine' ? semaineChartData : jourChartData;

  const statutRows = parStatutQ.data?.rdv_par_statut ?? [];

  // Period KPIs + previous period, rates (bornes exclues : futur/en attente).
  const cur = periodeQ.data?.periode_actuelle;
  const prev = periodeQ.data?.periode_precedente;
  const absDen = cur ? cur.rdv_termines + cur.rdv_absents : 0;
  const annDen = cur ? cur.rdv_termines + cur.rdv_absents + cur.rdv_annules : 0;
  const prevAbsDen = prev ? prev.rdv_termines + prev.rdv_absents : 0;
  const prevAnnDen = prev ? prev.rdv_termines + prev.rdv_absents + prev.rdv_annules : 0;
  const tauxAbsence = cur ? ratePercent(cur.rdv_absents, absDen) : null;
  const tauxAnnulation = cur ? ratePercent(cur.rdv_annules, annDen) : null;
  const prevTauxAbsence = prev ? ratePercent(prev.rdv_absents, prevAbsDen) : null;
  const prevTauxAnnulation = prev ? ratePercent(prev.rdv_annules, prevAnnDen) : null;
  const absenceSufficient = absDen >= 10;
  const annulationSufficient = annDen >= 10;
  const absenceTooltip = absenceSufficient
    ? `${cur.rdv_absents} absents sur ${absDen} rendez-vous honorés ou manqués`
    : `Données insuffisantes : seulement ${absDen} rendez-vous honorés ou manqués sur la période (minimum 10 requis).`;
  const annulationTooltip = annulationSufficient
    ? `${cur.rdv_annules} annulés sur ${annDen} rendez-vous terminés, manqués ou annulés`
    : `Données insuffisantes : seulement ${annDen} rendez-vous terminés, manqués ou annulés sur la période (minimum 10 requis).`;

  const periodeDelta = (field, opts) =>
    periodeQ.data ? computeTrendDelta(cur?.[field], prev?.[field], { baseLabel: 'vs période précédente', ...opts }) : null;

  const noData =
    Boolean(periodeQ.data) &&
    cur &&
    Number(cur.revenus || 0) === 0 &&
    Number(cur.consultations || 0) === 0 &&
    Number(cur.nouveaux_patients || 0) === 0 &&
    Number(cur.rdv_total || 0) === 0;

  // Performance par médecin (sorted, sortable).
  const perfRows = (parMedecinQ.data?.medecins ?? []).map((m) => ({
    medecin_id: m.medecin_id,
    name: formatDisplayName({ ...m, role: 'medecin' }),
    plainName: `${m.prenom} ${m.nom}`,
    specialite: m.specialite ?? '',
    consultations: Number(m.consultations || 0),
    revenue: Number(m.revenue || 0),
    revenuMoyen: Number(m.consultations || 0) > 0 ? Number(m.revenue || 0) / Number(m.consultations) : null,
  }));
  const sortedPerfRows = [...perfRows].sort((a, b) => {
    const dirMul = perfSortDir === 'asc' ? 1 : -1;
    if (perfSortKey === 'name') return dirMul * a.name.localeCompare(b.name, 'fr');
    const av = a[perfSortKey] ?? -1;
    const bv = b[perfSortKey] ?? -1;
    return dirMul * (av - bv) || a.name.localeCompare(b.name, 'fr');
  });
  const onPerfSort = (key) => {
    if (key === perfSortKey) {
      setPerfSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setPerfSortKey(key);
      setPerfSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };
  const perfTotals = perfRows.reduce(
    (acc, r) => ({ consultations: acc.consultations + r.consultations, revenue: acc.revenue + r.revenue }),
    { consultations: 0, revenue: 0 }
  );
  const perfAvgTotal = perfTotals.consultations > 0 ? perfTotals.revenue / perfTotals.consultations : null;
  const maxConsultations = Math.max(1, ...perfRows.map((r) => r.consultations));
  const maxRevenue = Math.max(1, ...perfRows.map((r) => r.revenue));

  const topSpecialites = topQ.data?.specialites ?? [];
  const topTotal = topSpecialites.reduce((acc, s) => acc + Number(s.consultations || 0), 0);
  const maxTop = Math.max(1, ...topSpecialites.map((s) => Number(s.consultations || 0)));

  const frequentationTotal = (frequentationQ.data?.frequentation ?? []).reduce((acc, c) => acc + Number(c.total || 0), 0);

  const exportCsv = () => {
    setExporting(true);
    try {
      const esc = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
      const section = (title, header, rows) => [
        esc(title),
        header.map(esc).join(';'),
        ...rows.map((r) => r.map(esc).join(';')),
        '',
      ];
      const moneyCsv = (v) => String(Number(v || 0).toFixed(2)).replace('.', ',');
      const freqHeures = frequentationQ.data?.heures ?? [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
      const freqCells = frequentationQ.data?.frequentation ?? [];
      const freqRow = (jour) => [
        WEEKDAYS_FR[jour],
        ...freqHeures.map((h) => freqCells.find((c) => c.jour === jour && c.heure === h)?.total ?? 0),
      ];
      const lines = [
        ...section('Indicateurs de période', ['Indicateur', 'Période', 'Période précédente'], [
          ...(cur
            ? [
                ['Revenus (MAD)', moneyCsv(cur.revenus), moneyCsv(prev?.revenus)],
                ['Consultations', cur.consultations, prev?.consultations],
                ['Nouveaux patients', cur.nouveaux_patients, prev?.nouveaux_patients],
                ['Rendez-vous (total)', cur.rdv_total, prev?.rdv_total],
                ['Rendez-vous terminés', cur.rdv_termines, prev?.rdv_termines],
                ['Rendez-vous absents', cur.rdv_absents, prev?.rdv_absents],
                ['Rendez-vous annulés', cur.rdv_annules, prev?.rdv_annules],
                ['Taux d’absence', absenceSufficient ? fmtPct(tauxAbsence) : '— (données insuffisantes)', prevAbsDen >= 10 ? fmtPct(prevTauxAbsence) : '— (données insuffisantes)'],
                ['Taux d’annulation', annulationSufficient ? fmtPct(tauxAnnulation) : '— (données insuffisantes)', prevAnnDen >= 10 ? fmtPct(prevTauxAnnulation) : '— (données insuffisantes)'],
              ]
            : []),
        ]),
        ...section('Revenus mensuels (MAD)', ['Mois', 'Total'], revenus.map((r) => [r.mois, moneyCsv(r.total)])),
        ...section('Rendez-vous par statut', ['Statut', 'Total'], statutRows.map((r) => [r.statut, r.total])),
        ...section('Performance par médecin', ['Médecin', 'Spécialité', 'Consultations', 'Revenus (MAD)', 'Revenu moyen par consultation (MAD)'],
          sortedPerfRows.map((m) => [m.name, m.specialite, m.consultations, moneyCsv(m.revenue), m.revenuMoyen === null ? '' : moneyCsv(m.revenuMoyen)])),
        ...section('Rendez-vous par jour', ['Date', 'Total'], parJour.map((d) => [d.date, d.total])),
        ...section('Fréquentation (par jour et heure de début)', ['Jour', ...freqHeures.map((h) => `${pad2(h)}:00`)],
          WEEKDAYS_FR.map((_j, jour) => freqRow(jour))),
        ...section('Top spécialités', ['Spécialité', 'Consultations', 'Part (%)'], topSpecialites.map((s) => [
          s.specialite,
          s.consultations,
          topTotal > 0 ? fmtPct(ratePercent(Number(s.consultations || 0), topTotal)) : '0 %',
        ])),
      ];
      const csv = `﻿${lines.join('\n')}`;
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `statistiques-${range.date_debut.slice(0, 10)}-${range.date_fin.slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Export CSV généré.');
    } catch {
      toast.error("L'export CSV a échoué.");
    } finally {
      setExporting(false);
    }
  };

  const anyPending =
    overviewQ.isPending || periodeQ.isPending || revenusQ.isPending || parMedecinQ.isPending ||
    parStatutQ.isPending || parJourQ.isPending || topQ.isPending || frequentationQ.isPending;
  const anyError = overviewQ.isError && periodeQ.isError && revenusQ.isError;

  const rateLabel = (text, tooltipText) => (
    <UiTooltip label={tooltipText}>
      <span className="inline-flex cursor-help items-center gap-1">
        {text} <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </span>
    </UiTooltip>
  );

  return (
    <div>
      <PageHeader
        title="Statistiques"
        description="Revenus, activité des médecins et rendez-vous sur la période sélectionnée."
        actions={
          <Button variant="secondary" icon={Download} onClick={exportCsv} loading={exporting}>
            Exporter
          </Button>
        }
      />

      {/* Period selector */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap rounded-control border border-line bg-surfacemuted p-1" role="group" aria-label="Période">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset === p.id}
              onClick={() => setPreset(p.id)}
              className={cn(
                'min-h-9 rounded-control px-3 text-sm font-medium transition-colors duration-150 ease-out',
                preset === p.id ? 'bg-surface text-ink shadow-card' : 'text-inksecondary hover:text-ink'
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        {isCustom ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-40">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Du</span>
              <DateField aria-label="Date de début de période" value={customFrom} onChange={(e) => e.target.value && setSearchParams((prev) => { const n = new URLSearchParams(prev); n.set('date_debut', e.target.value); return n; }, { replace: true })} />
            </div>
            <div className="w-40">
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-inkmuted">Au</span>
              <DateField aria-label="Date de fin de période" value={customTo} onChange={(e) => e.target.value && setSearchParams((prev) => { const n = new URLSearchParams(prev); n.set('date_fin', e.target.value); return n; }, { replace: true })} />
            </div>
          </div>
        ) : null}
      </div>
      <p className="mb-5 mt-2.5 text-sm tabular-nums text-inksecondary">{rangeLabel}</p>

      {anyError ? (
        <EmptyState icon={TriangleAlert} title="Impossible de charger les statistiques" description="Une erreur est survenue. Vérifiez votre connexion, puis réessayez." action={<Button variant="secondary" onClick={() => { overviewQ.refetch(); periodeQ.refetch(); revenusQ.refetch(); parStatutQ.refetch(); frequentationQ.refetch(); }}>Réessayer</Button>} />
      ) : (
        <>
          {/* Cumulative strip — independent of the selected period */}
          <Card className="mb-4 px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-ink">Situation actuelle</span>
                <Badge variant="slate">Cumulé</Badge>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <Users className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-inksecondary">Patients</span>
                {overviewQ.isPending ? (
                  <Skeleton className="h-5 w-10" aria-label="Chargement" />
                ) : (
                  <span className="font-display text-lg font-semibold leading-6 tabular-nums text-ink">
                    {Number(overviewQ.data?.total_patients ?? 0).toLocaleString('fr-FR')}
                  </span>
                )}
              </div>
              <Link
                to="/paiements?tab=a-encaisser"
                className="flex items-center gap-2 text-sm transition-colors duration-150 ease-out hover:text-primary-hover"
                aria-label="Total impayé — voir les paiements à encaisser"
              >
                <ReceiptText className="h-4 w-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-inksecondary">Total impayé</span>
                {overviewQ.isPending ? (
                  <Skeleton className="h-5 w-24" aria-label="Chargement" />
                ) : (
                  <span className="font-display text-lg font-semibold leading-6 tabular-nums text-ink">
                    {formatMoney(overviewQ.data?.total_impaye)}
                  </span>
                )}
              </Link>
            </div>
          </Card>

          {noData ? (
            <EmptyState
              illustrated
              title="Aucun résultat sur la période"
              description="Aucun revenu, consultation, nouveau patient ou rendez-vous sur cette période. Élargissez la période pour voir des statistiques."
              action={<Button variant="secondary" onClick={() => setPreset('6m')}>Afficher les 6 derniers mois</Button>}
            />
          ) : (
            <>
              {/* Period KPIs */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <StatCard label="Revenus" value={cur?.revenus} formatValue={formatMoney} icon={Wallet}
                  loading={periodeQ.isPending}
                  deltaInfo={periodeQ.data ? periodeDelta('revenus', { formatPrevious: formatMoney }) : undefined} />
                <StatCard label="Consultations" value={cur?.consultations} icon={Stethoscope}
                  loading={periodeQ.isPending}
                  deltaInfo={periodeQ.data ? periodeDelta('consultations') : undefined} />
                <StatCard label="Nouveaux patients" value={cur?.nouveaux_patients} icon={UserPlus}
                  loading={periodeQ.isPending}
                  deltaInfo={periodeQ.data ? periodeDelta('nouveaux_patients') : undefined} />
                <StatCard label="Rendez-vous" value={cur?.rdv_total} icon={CalendarDays}
                  loading={periodeQ.isPending}
                  deltaInfo={periodeQ.data ? periodeDelta('rdv_total') : undefined} />
                <StatCard
                  label={rateLabel("Taux d'absence", periodeQ.data ? absenceTooltip : 'Chargement…')}
                  value={periodeQ.data ? (absenceSufficient ? fmtPct(tauxAbsence) : '—') : undefined}
                  icon={UserX}
                  loading={periodeQ.isPending}
                  deltaInfo={periodeQ.data && absenceSufficient && prevAbsDen >= 10 ? rateDelta(tauxAbsence, prevTauxAbsence) : null}
                />
                <StatCard
                  label={rateLabel("Taux d'annulation", periodeQ.data ? annulationTooltip : 'Chargement…')}
                  value={periodeQ.data ? (annulationSufficient ? fmtPct(tauxAnnulation) : '—') : undefined}
                  icon={CalendarX}
                  loading={periodeQ.isPending}
                  deltaInfo={periodeQ.data && annulationSufficient && prevAnnDen >= 10 ? rateDelta(tauxAnnulation, prevTauxAnnulation) : null}
                />
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-3">
                <Card className="flex h-full flex-col lg:col-span-2">
                  <CardHeader><CardTitle>Revenus mensuels</CardTitle></CardHeader>
                  <div className="flex min-h-0 flex-1 flex-col px-5 py-4">
                    {revenusQ.isPending ? <Skeleton className="min-h-[260px] w-full flex-1" /> : revenus.length === 0 ? (
                      <EmptyState illustrated title="Aucun revenu sur la période" description="Aucun paiement encaissé sur la période sélectionnée." />
                    ) : (
                      <RevenueAreaChart data={revenus} className="min-h-[260px] w-full flex-1" />
                    )}
                  </div>
                </Card>
                <Card>
                  <CardHeader><CardTitle>Rendez-vous par statut</CardTitle></CardHeader>
                  <CardContent>
                    {parStatutQ.isPending ? <Skeleton className="h-[260px] w-full" /> : <RdvStatusDonut data={statutRows} />}
                  </CardContent>
                </Card>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle>Rendez-vous par jour</CardTitle>
                    <SegmentedControl
                      ariaLabel="Granularité"
                      value={freqChartMode}
                      onChange={setFreqMode}
                      options={[
                        { id: 'jour', label: 'Jour' },
                        { id: 'semaine', label: 'Semaine' },
                      ]}
                    />
                  </CardHeader>
                  <CardContent>
                    {parJourQ.isPending ? <Skeleton className="h-[240px] w-full" /> : parJourTotal === 0 ? (
                      <EmptyState illustrated title="Aucun rendez-vous sur la période" description="Aucun rendez-vous (hors annulés) n'a été enregistré sur cette période." />
                    ) : (
                      <RdvParJourChart data={parJourChartData} mode={freqChartMode} />
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle>Top spécialités</CardTitle></CardHeader>
                  <CardContent>
                    {topQ.isPending ? (
                      <div className="space-y-3"><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /><Skeleton className="h-8 w-full" /></div>
                    ) : topTotal === 0 ? (
                      <EmptyState illustrated title="Aucune donnée" description="Aucune consultation sur la période sélectionnée." />
                    ) : (
                      <ul className="space-y-3">
                        {topSpecialites.map((s) => (
                          <li key={s.specialite_id ?? s.specialite}>
                            <div className="mb-1 flex items-baseline gap-3 text-sm">
                              <span className="min-w-0 flex-1 truncate font-medium text-ink">{s.specialite}</span>
                              <span className="shrink-0 tabular-nums text-inksecondary">{s.consultations}</span>
                              <span className="w-16 shrink-0 text-right tabular-nums text-inkmuted">
                                {fmtPct(ratePercent(Number(s.consultations || 0), topTotal))}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-surfacemuted" aria-hidden="true">
                              <div
                                className="h-full rounded-full bg-primary transition-[width] duration-150 ease-out"
                                style={{ width: `${Math.max(3, (Number(s.consultations || 0) / maxTop) * 100)}%` }}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Performance par médecin */}
              <Card className="mt-4">
                <CardHeader><CardTitle>Performance par médecin</CardTitle></CardHeader>
                {parMedecinQ.isPending ? (
                  <div className="space-y-3 px-5 py-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
                ) : (
                  <>
                    <div className="hidden overflow-x-auto px-2 pb-2 md:block nice-scroll">
                      <table className="w-full min-w-[680px] border-collapse text-left text-sm">
                        <thead>
                          <tr className="border-b border-line">
                            <SortTh label="Médecin" sortKey="name" currentKey={perfSortKey} dir={perfSortDir} onSort={onPerfSort} className="min-w-[220px]" />
                            <SortTh label="Consultations" sortKey="consultations" currentKey={perfSortKey} dir={perfSortDir} onSort={onPerfSort} />
                            <SortTh label="Revenus" sortKey="revenue" currentKey={perfSortKey} dir={perfSortDir} onSort={onPerfSort} />
                            <SortTh label="Revenu moyen / consultation" sortKey="revenuMoyen" currentKey={perfSortKey} dir={perfSortDir} onSort={onPerfSort} className="text-right" />
                          </tr>
                        </thead>
                        <tbody>
                          {sortedPerfRows.map((m) => (
                            <tr key={m.medecin_id} className="border-b border-line transition-colors duration-150 ease-out last:border-0 hover:bg-surfacemuted/70">
                              <td className="px-3 py-3">
                                <span className="flex items-center gap-2.5">
                                  <Avatar name={m.plainName} size="sm" />
                                  <span className="leading-tight">
                                    <span className="block font-medium text-ink">{m.name}</span>
                                    <span className="block text-xs text-inkmuted">{m.specialite}</span>
                                  </span>
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <span className="flex flex-col gap-1.5">
                                  <span className="font-medium tabular-nums text-ink">{m.consultations}</span>
                                  <InlineBar value={m.consultations} max={maxConsultations} barClass="bg-primary" />
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <span className="flex flex-col gap-1.5">
                                  <span className="font-medium tabular-nums text-ink">{formatMoney(m.revenue)}</span>
                                  <InlineBar value={m.revenue} max={maxRevenue} barClass="bg-accent" />
                                </span>
                              </td>
                              <td className="px-3 py-3 text-right tabular-nums text-inksecondary">
                                {m.revenuMoyen === null ? '—' : formatMoney(m.revenuMoyen)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t-2 border-line bg-surfacemuted/60 font-semibold">
                            <td className="px-3 py-3 text-ink">Total</td>
                            <td className="px-3 py-3 tabular-nums text-ink">{perfTotals.consultations}</td>
                            <td className="px-3 py-3 tabular-nums text-ink">{formatMoney(perfTotals.revenue)}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-ink">
                              {perfAvgTotal === null ? '—' : formatMoney(perfAvgTotal)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                    <div className="divide-y divide-line md:hidden">
                      {sortedPerfRows.map((m) => (
                        <div key={m.medecin_id} className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={m.plainName} size="sm" />
                            <span className="min-w-0 leading-tight">
                              <span className="block text-sm font-medium text-ink">{m.name}</span>
                              <span className="block text-xs text-inkmuted">{m.specialite}</span>
                            </span>
                          </div>
                          <dl className="mt-2.5 space-y-1.5 text-sm">
                            <div className="flex items-center justify-between gap-3">
                              <dt className="text-inkmuted">Consultations</dt>
                              <dd className="flex items-center gap-2">
                                <InlineBar value={m.consultations} max={maxConsultations} barClass="bg-primary" className="w-20 shrink-0" />
                                <span className="w-8 shrink-0 text-right font-medium tabular-nums text-ink">{m.consultations}</span>
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <dt className="text-inkmuted">Revenus</dt>
                              <dd className="flex items-center gap-2">
                                <InlineBar value={m.revenue} max={maxRevenue} barClass="bg-accent" className="w-20 shrink-0" />
                                <span className="shrink-0 whitespace-nowrap font-medium tabular-nums text-ink">{formatMoney(m.revenue)}</span>
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <dt className="text-inkmuted">Revenu moyen / consultation</dt>
                              <dd className="tabular-nums text-inksecondary">{m.revenuMoyen === null ? '—' : formatMoney(m.revenuMoyen)}</dd>
                            </div>
                          </dl>
                        </div>
                      ))}
                      <div className="border-t-2 border-line bg-surfacemuted/60 px-5 py-3 text-sm font-semibold text-ink">
                        Total · {perfTotals.consultations} consultations · {formatMoney(perfTotals.revenue)}
                      </div>
                    </div>
                  </>
                )}
              </Card>

              {/* Fréquentation */}
              <Card className="mt-4">
                <CardHeader><CardTitle>Fréquentation</CardTitle></CardHeader>
                <CardContent>
                  {frequentationQ.isPending ? <Skeleton className="h-[300px] w-full" /> : frequentationTotal === 0 ? (
                    <EmptyState illustrated title="Aucune donnée de fréquentation" description="Aucun rendez-vous (hors annulés) entre 08:00 et 18:00 sur la période sélectionnée." />
                  ) : (
                    <FrequentationHeatmap data={frequentationQ.data} />
                  )}
                </CardContent>
              </Card>
            </>
          )}

          {anyPending ? <p className="sr-only" role="status">Chargement des statistiques…</p> : null}
        </>
      )}
    </div>
  );
}
