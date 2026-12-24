'use client';

import { useSyncExternalStore } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';

export type BarSeries = {
  readonly key: string;
  readonly label: string;
  /** The series' color token (`globals.css`), as the bar's fill and as the legend's mark. */
  readonly fill: string;
  readonly mark: string;
};

/** One day: its date and one count per series key. */
export type DailyRow = { readonly date: string } & Readonly<Record<string, number | string>>;

const never = () => () => undefined;
/** The server's HTML has no chart: its inline sizes would break the page's content security policy. */
const useInBrowser = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

/** `2026-12-23` as `12-23`: the period above the chart says the year. */
const shortDay = (date: string) => date.slice(5);

function DayTooltip({
  active,
  payload,
  label,
  series,
}: Pick<TooltipContentProps, 'active' | 'payload' | 'label'> & {
  readonly series: readonly BarSeries[];
}) {
  if (!active || !payload?.length) return null;
  const counts = new Map(payload.map((item) => [String(item.dataKey), Number(item.value ?? 0)]));
  return (
    <div className="flex flex-col gap-1 rounded-control border border-stroke-subtle bg-layer-default px-3 py-2 text-caption text-fg-neutral shadow-overlay">
      <p className="font-semibold tabular-nums">{String(label)}</p>
      {series.map((item) => (
        <p key={item.key} className="flex items-center gap-2">
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${item.mark}`} />
          <span className="flex-1 text-fg-description">{item.label}</span>
          <span className="tabular-nums">
            {(counts.get(item.key) ?? 0).toLocaleString('ko-KR')}
          </span>
        </p>
      ))}
    </div>
  );
}

/** What each color of the charts below it stands for. */
export function SeriesLegend({ series }: { readonly series: readonly BarSeries[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {series.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5 text-label text-fg-description">
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${item.mark}`} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Counts per day as stacked bars, drawn in the browser only. It is a picture for the eye: the screen that shows it has the
 * same counts in a table, so assistive technology skips it.
 */
export function DailyBars({
  rows,
  series,
}: {
  readonly rows: readonly DailyRow[];
  readonly series: readonly BarSeries[];
}) {
  const inBrowser = useInBrowser();
  return (
    <div aria-hidden="true" className="h-44">
      {inBrowser ? (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={[...rows]}
            accessibilityLayer={false}
            barCategoryGap="20%"
            margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--color-chart-grid)" />
            <XAxis
              dataKey="date"
              tickFormatter={shortDay}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-stroke-neutral)' }}
              tick={{ fill: 'var(--color-fg-muted)', fontSize: 11 }}
              minTickGap={24}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--color-fg-muted)', fontSize: 11 }}
              width={36}
            />
            <Tooltip
              cursor={{ fill: 'var(--color-tint-neutral)' }}
              content={(props) => <DayTooltip {...props} series={series} />}
              isAnimationActive={false}
            />
            {series.map((item) => (
              <Bar
                key={item.key}
                dataKey={item.key}
                stackId="day"
                fill={item.fill}
                stroke="var(--color-layer-default)"
                strokeWidth={1}
                maxBarSize={24}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      ) : null}
    </div>
  );
}
