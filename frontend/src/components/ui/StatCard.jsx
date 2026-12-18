import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { cn } from '../../lib/utils';
import { useCountUp } from '../../hooks/useCountUp';
import { CHART_COLORS } from '../../lib/chartPalette';
import { Card } from './Card';
import { Skeleton } from './Feedback';

function StatSparkline({ trend }) {
  if (!Array.isArray(trend) || trend.length < 2) return null;
  const data = trend.map((v, i) => ({ i, v: Number(v) || 0 }));
  return (
    <div className="h-full w-full" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <Area
            type="monotone"
            dataKey="v"
            stroke={CHART_COLORS.teal}
            strokeWidth={1.75}
            fill={CHART_COLORS.teal}
            fillOpacity={0.12}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function StatCard({
  label,
  value,
  formatValue,
  delta,
  deltaLabel,
  deltaInfo,
  subtext,
  footerText,
  icon: Icon,
  loading = false,
  trend,
  className,
}) {
  const animated = useCountUp(value);
  const isNumeric = typeof value === 'number' && Number.isFinite(value);
  const rawDisplay = isNumeric
    ? formatValue
      ? formatValue(animated)
      : Math.round(animated).toLocaleString('fr-FR')
    : value;
  // KPI serif figures: regular thin space (U+2009) reads better than U+202F here.
  const displayValue = typeof rawDisplay === 'string' ? rawDisplay.replaceAll('\u202F', '\u2009') : rawDisplay;

  if (loading) {
    return (
      <Card className={cn('p-4', className)} aria-busy="true">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-2 h-7 w-24" />
        <Skeleton className="mt-2 h-3 w-16" />
      </Card>
    );
  }

  const deltaValue = delta !== undefined && delta !== null ? parseFloat(String(delta).replace(',', '.')) : null;
  const positive = deltaValue !== null && !Number.isNaN(deltaValue) ? deltaValue >= 0 : null;
  // deltaInfo (from computeTrendDelta) takes precedence; null hides the chip.
  const hasDeltaInfo = deltaInfo !== undefined;
  const infoToneStyles = {
    positive: 'bg-success-soft text-success',
    negative: 'bg-danger-soft text-danger',
    neutral: 'bg-surfacemuted text-inksecondary',
  };

  const hasTrend = Array.isArray(trend) && trend.length >= 2;

  return (
    <Card className={cn('flex flex-col p-4', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-inkmuted">{label}</p>
        {Icon ? (
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary dark:bg-teal-900/40 dark:text-teal-300">
            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <p className="mt-1 font-display text-[34px] font-semibold leading-10 tabular-nums text-ink">{displayValue}</p>
      <div className="mt-1 flex min-h-5 flex-wrap items-center gap-1.5">
        {hasDeltaInfo ? (
          deltaInfo ? (
            <>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums',
                  infoToneStyles[deltaInfo.tone] ?? infoToneStyles.neutral
                )}
              >
                {(() => {
                  // Optional icon override (e.g. inverted-tone rate deltas).
                  const ChipIcon =
                    deltaInfo.icon === 'down'
                      ? TrendingDown
                      : deltaInfo.icon === 'up'
                        ? TrendingUp
                        : deltaInfo.tone === 'positive'
                          ? TrendingUp
                          : deltaInfo.tone === 'negative'
                            ? TrendingDown
                            : null;
                  return ChipIcon ? <ChipIcon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" /> : null;
                })()}
                {deltaInfo.text}
              </span>
              {deltaInfo.label ? <span className="text-xs leading-4 text-inkmuted">{deltaInfo.label}</span> : null}
            </>
          ) : null
        ) : delta !== undefined && delta !== null ? (
          <>
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular-nums',
                positive === null ? 'bg-surfacemuted text-inksecondary' : positive ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'
              )}
            >
              {positive === true ? (
                <TrendingUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              ) : positive === false ? (
                <TrendingDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              ) : null}
              {delta}
            </span>
            {deltaLabel ? <span className="text-xs leading-4 text-inkmuted">{deltaLabel}</span> : null}
          </>
        ) : subtext ? (
          <span className="text-xs leading-4 text-inkmuted">{subtext}</span>
        ) : null}
      </div>
      {footerText || hasTrend ? (
        <div className="mt-auto pt-3">
          {footerText ? <p className="truncate text-xs leading-4 text-inkmuted">{footerText}</p> : null}
          {hasTrend ? (
            <div className={footerText ? 'mt-1.5 h-8' : 'h-9'}>
              <StatSparkline trend={trend} />
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}
