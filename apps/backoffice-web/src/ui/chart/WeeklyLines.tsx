'use client';

import {
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useInBrowser } from './useInBrowser';
import { countWith, WeekTooltip, type WeekRow, type WeekSeries } from './WeekTooltip';

const AXIS_TEXT = { fill: 'var(--color-fg-muted)', fontSize: 11 };

/** What each line stands for. One line needs none: the title of its card names it. */
export function LineLegend({ series }: { readonly series: readonly WeekSeries[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {series.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5 text-label text-fg-description">
          <span aria-hidden="true" className={`h-0.5 w-4 shrink-0 rounded-full ${item.mark}`} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * Counts per week as lines, the first series on top and the last count of each written at its end. The pointer and the
 * arrow keys show the counts of a week; a week that was not counted leaves a gap. The screen that shows it has the same
 * counts in a table.
 */
export function WeeklyLines({
  title,
  rows,
  series,
  unit,
}: {
  readonly title: string;
  readonly rows: readonly WeekRow[];
  readonly series: readonly WeekSeries[];
  readonly unit: string;
}) {
  const inBrowser = useInBrowser();
  const count = countWith(unit);
  return (
    <div className="h-64">
      {inBrowser ? (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            title={title}
            data={[...rows]}
            margin={{ top: 16, right: 52, bottom: 0, left: 0 }}
          >
            <CartesianGrid vertical={false} stroke="var(--color-chart-grid)" />
            <XAxis
              dataKey="week"
              tickLine={false}
              axisLine={{ stroke: 'var(--color-stroke-neutral)' }}
              tick={AXIS_TEXT}
              interval="equidistantPreserveStart"
              minTickGap={16}
              padding={{ left: 12, right: 4 }}
            />
            <YAxis
              allowDecimals={false}
              domain={[0, 'auto']}
              tickLine={false}
              axisLine={false}
              tick={AXIS_TEXT}
              width={40}
            />
            <Tooltip
              cursor={{ stroke: 'var(--color-stroke-neutral)' }}
              content={(props) => <WeekTooltip {...props} series={series} unit={unit} />}
              isAnimationActive={false}
            />
            {[...series].reverse().map((item) => {
              const last = rows.findLastIndex((row) => typeof row[item.key] === 'number');
              return (
                <Line
                  key={item.key}
                  dataKey={item.key}
                  stroke={item.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  isAnimationActive={false}
                  activeDot={{ r: 5, stroke: 'var(--color-layer-default)', strokeWidth: 2 }}
                  dot={({ cx, cy, index }: { cx?: number; cy?: number; index?: number }) =>
                    // The last count, and a week between two gaps, which no line reaches.
                    typeof cy === 'number' &&
                    (index === last || standsAlone(rows, item.key, index ?? 0)) ? (
                      <circle
                        key={index}
                        cx={cx}
                        cy={cy}
                        r={index === last ? 5 : 3}
                        fill={item.color}
                        stroke="var(--color-layer-default)"
                        strokeWidth={2}
                      />
                    ) : (
                      <g key={index} />
                    )
                  }
                >
                  <LabelList
                    dataKey={item.key}
                    content={({ x, y, value, index }) =>
                      index === last ? (
                        <text
                          x={Number(x) + 10}
                          y={Number(y) + 4}
                          fontSize={12}
                          fontWeight={600}
                          fill="var(--color-fg-neutral)"
                        >
                          {count(Number(value))}
                        </text>
                      ) : null
                    }
                  />
                </Line>
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      ) : null}
    </div>
  );
}

function standsAlone(rows: readonly WeekRow[], key: string, index: number): boolean {
  return typeof rows[index - 1]?.[key] !== 'number' && typeof rows[index + 1]?.[key] !== 'number';
}
