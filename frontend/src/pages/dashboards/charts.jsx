import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale/fr';
import { CHART_COLORS, RDV_STATUS_COLORS } from '../../lib/chartPalette';
import { formatMoney } from '../../lib/format';

export function monthShortLabel(mois) {
  const [y, m] = String(mois).split('-').map(Number);
  if (!y || !m) return mois;
  return format(new Date(y, m - 1, 15), 'MMM yy', { locale: fr });
}

export function ChartTooltip({ active, payload, label, money = false }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-control border border-line bg-surface px-3 py-2 shadow-pop">
      {label ? <p className="mb-1 text-xs font-medium text-inkmuted">{label}</p> : null}
      {payload.map((entry) => (
        <p key={entry.dataKey ?? entry.name} className="flex items-center gap-2 text-sm text-ink">
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: entry.payload?.fill ?? entry.color ?? entry.stroke ?? CHART_COLORS.teal }}
            aria-hidden="true"
          />
          <span className="tabular-nums font-medium">
            {money ? formatMoney(entry.value) : entry.value}
          </span>
          {entry.name && !money ? <span className="text-inkmuted">{entry.name}</span> : null}
        </p>
      ))}
    </div>
  );
}

function currentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// Compact axis ticks: "12 k", "9,5 k", "800" — the MAD unit is shown once
// (YAxis title + tooltip), never repeated on every tick.
function compactMoneyAxis(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  if (Math.abs(n) >= 1000) {
    const k = n / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace('.', ',')} k`;
  }
  return `${n}`;
}

function RevenueTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const entry = payload.find((e) => e.value !== null && e.value !== undefined) ?? payload[0];
  const isCurrentMonth = entry?.payload?.mois === currentMonthKey();
  return (
    <div className="rounded-control border border-line bg-surface px-3 py-2 shadow-pop">
      <p className="mb-1 flex items-center gap-2 text-xs font-medium text-inkmuted">
        {label ? monthShortLabel(label) : ''}
        {isCurrentMonth ? (
          <span className="inline-flex items-center rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary-hover dark:text-teal-200">
            mois en cours
          </span>
        ) : null}
      </p>
      <p className="flex items-center gap-2 text-sm text-ink">
        <span className="h-2 w-2 rounded-full" style={{ background: CHART_COLORS.teal }} aria-hidden="true" />
        <span className="tabular-nums font-medium">{formatMoney(entry.value)}</span>
      </p>
    </div>
  );
}

export function RevenueAreaChart({ data, className }) {
  const lastIndex = data.length - 1;
  const markCurrent = lastIndex >= 1 && data[lastIndex]?.mois === currentMonthKey() && data[lastIndex]?.total != null;
  // Solid series stops at the previous month; the dashed "current" series
  // covers previous -> current so the in-progress month reads as partial.
  const chartData = data.map((d, i) => ({
    ...d,
    solid: !markCurrent || i < lastIndex ? d.total : null,
    current: markCurrent && i >= lastIndex - 1 ? d.total : null,
  }));

  return (
    <div className={className ?? 'h-[260px] w-full'} role="img" aria-label="Graphique des revenus mensuels">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 18, right: 8, bottom: 0, left: 4 }}>
          <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} strokeOpacity={0.4} />
          <XAxis
            dataKey="mois"
            tickFormatter={monthShortLabel}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: CHART_COLORS.axis }}
            dy={6}
          />
          <YAxis
            width={52}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 11, fill: CHART_COLORS.axis }}
            tickFormatter={compactMoneyAxis}
            label={{ value: 'MAD', position: 'insideTopLeft', offset: 8, style: { fontSize: 11, fill: CHART_COLORS.axis } }}
          />
          <Tooltip content={<RevenueTooltip />} cursor={{ stroke: CHART_COLORS.teal, strokeOpacity: 0.25 }} />
          <Area
            type="monotone"
            dataKey="solid"
            name="Revenus"
            stroke={CHART_COLORS.teal}
            strokeWidth={2}
            fill={CHART_COLORS.teal}
            fillOpacity={0.12}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0 }}
            isAnimationActive={false}
          />
          {markCurrent ? (
            <Area
              type="monotone"
              dataKey="current"
              name="Revenus"
              stroke={CHART_COLORS.teal}
              strokeOpacity={0.65}
              strokeWidth={2}
              strokeDasharray="6 4"
              fill={CHART_COLORS.teal}
              fillOpacity={0.05}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 0 }}
              isAnimationActive={false}
            />
          ) : null}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const STATUS_LABELS = {
  en_attente: 'En attente',
  confirme: 'Confirmé',
  termine: 'Terminé',
  annule: 'Annulé',
  absent: 'Absent',
};

export function RdvStatusDonut({ data }) {
  const total = data.reduce((acc, x) => acc + Number(x.total || 0), 0);
  const chartData = data.map((x) => ({
    ...x,
    name: STATUS_LABELS[x.statut] ?? x.statut,
    fill: RDV_STATUS_COLORS[x.statut] ?? CHART_COLORS.slate,
  }));

  return (
    <div>
      <div className="relative h-[190px] w-full" role="img" aria-label="Répartition des rendez-vous par statut">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <defs>
              {/* Absent is hatched so it cannot be confused with the
                  similarly warm-toned En attente segment. */}
              <pattern id="rdv-absent-hatch" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)">
                <rect width="7" height="7" fill={RDV_STATUS_COLORS.absent} />
                <line x1="0" y1="0" x2="0" y2="7" stroke={CHART_COLORS.tealDark} strokeWidth="2" />
              </pattern>
            </defs>
            <Tooltip content={<ChartTooltip />} />
            <Pie
              data={chartData}
              dataKey="total"
              nameKey="name"
              innerRadius={62}
              outerRadius={88}
              paddingAngle={2}
              cornerRadius={6}
              stroke="none"
              isAnimationActive={false}
            >
              {chartData.map((entry) => (
                <Cell key={entry.statut} fill={entry.statut === 'absent' ? 'url(#rdv-absent-hatch)' : entry.fill} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-3xl font-semibold leading-8 tabular-nums text-ink">{total}</span>
          <span className="text-xs text-inkmuted">rendez-vous</span>
        </div>
      </div>
      <ul className="mt-3 space-y-1.5">
        {chartData.map((entry) => {
          const pct = total ? Math.round((Number(entry.total || 0) / total) * 1000) / 10 : 0;
          const pctLabel = `${String(pct).replace('.', ',')} %`;
          return (
            <li key={entry.statut} className="flex items-center gap-2 text-sm">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={
                  entry.statut === 'absent'
                    ? { background: `repeating-linear-gradient(45deg, ${entry.fill} 0 2px, transparent 2px 4px)` }
                    : { background: entry.fill }
                }
                aria-hidden="true"
              />
              <span className="flex-1 text-inksecondary">{entry.name}</span>
              <span className="tabular-nums text-inkmuted">{pctLabel}</span>
              <span className="min-w-8 text-right font-medium tabular-nums text-ink">{entry.total}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ConsultationsTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-control border border-line bg-surface px-3 py-2 shadow-pop">
      <p className="mb-1 text-xs font-medium text-inkmuted">{d.label}</p>
      <p className="flex items-center gap-2 text-sm text-ink">
        <span className="h-2 w-2 rounded-full" style={{ background: CHART_COLORS.teal }} aria-hidden="true" />
        <span className="text-inkmuted">Consultations</span>
        <span className="tabular-nums font-medium">{d.consultations}</span>
      </p>
      {d.revenue !== null && d.revenue !== undefined ? (
        <p className="flex items-center gap-2 text-sm text-ink">
          <span className="h-2 w-2 rounded-full" style={{ background: CHART_COLORS.sand }} aria-hidden="true" />
          <span className="text-inkmuted">Revenus</span>
          <span className="tabular-nums font-medium">{formatMoney(d.revenue)}</span>
        </p>
      ) : null}
    </div>
  );
}

export function ConsultationsBar({ data }) {
  const sorted = [...data].sort(
    (a, b) => Number(b.consultations || 0) - Number(a.consultations || 0) || String(a.label).localeCompare(String(b.label))
  );
  // Size the name column to the longest label so names are never truncated.
  const longest = sorted.reduce((max, d) => Math.max(max, String(d.label ?? '').length), 0);
  const nameWidth = Math.min(220, Math.max(120, longest * 8.5 + 12));

  return (
    <div className="h-[240px] w-full" role="img" aria-label="Consultations par médecin">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={sorted} layout="vertical" margin={{ top: 4, right: 40, bottom: 0, left: 8 }}>
          <XAxis type="number" hide />
          <YAxis
            type="category"
            dataKey="label"
            width={nameWidth}
            axisLine={false}
            tickLine={false}
            tick={{ fontSize: 12, fill: CHART_COLORS.axis }}
          />
          <Tooltip content={<ConsultationsTooltip />} cursor={{ fill: CHART_COLORS.tealSoft, fillOpacity: 0.5 }} />
          <Bar
            dataKey="consultations"
            name="Consultations"
            fill={CHART_COLORS.teal}
            radius={[0, 6, 6, 0]}
            barSize={16}
            isAnimationActive={false}
          >
            <LabelList
              dataKey="consultations"
              position="right"
              formatter={(v) => v}
              style={{ fontSize: 12, fill: CHART_COLORS.axis }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
