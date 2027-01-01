'use client';

import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useInBrowser } from './useInBrowser';
import { WeekTooltip, type WeekRow, type WeekSeries } from './WeekTooltip';

/** Fewer weeks than this keep the width of a column, so a first week is not one wide block. */
const FEWEST_SLOTS = 6;
/** The height of a week that was counted and had none. A week that was not counted has no column. */
const ZERO_HEIGHT = 2;
/** The scale never ends below this, so one or two do not look like many. */
const LEAST_TOP = 4;

/**
 * A small column per week, the last one in the color of its number above and the weeks before it in gray. The pointer and
 * the arrow keys show the count of a week. The screen that shows it has the same counts in a table, and says what a week
 * without a column means.
 */
export function WeekColumns({
  name,
  weeks,
  unit,
}: {
  /** What is counted. */
  readonly name: string;
  readonly weeks: readonly { readonly week: string; readonly value: number | null }[];
  readonly unit: string;
}) {
  const inBrowser = useInBrowser();
  const rows: WeekRow[] = weeks.map(({ week, value }, index) => ({
    week,
    value,
    [index === weeks.length - 1 ? 'last' : 'before']: value,
  }));
  const top = Math.max(LEAST_TOP, ...weeks.map(({ value }) => value ?? 0));
  const empty = Array.from({ length: Math.max(FEWEST_SLOTS - weeks.length, 0) }, (_, index) => ({
    week: ' '.repeat(index + 1),
  }));
  const series: WeekSeries[] = [
    { key: 'value', label: name, color: 'var(--color-chart-member)', mark: 'bg-chart-member' },
  ];
  return (
    <div className="h-28">
      {inBrowser ? (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            title={`주마다 ${name}`}
            data={[...rows, ...empty]}
            barCategoryGap={4}
            margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
          >
            <XAxis
              dataKey="week"
              ticks={[...new Set([weeks[0]?.week ?? '', weeks.at(-1)?.week ?? ''])]}
              interval={0}
              height={20}
              tickLine={false}
              axisLine={{ stroke: 'var(--color-stroke-neutral)' }}
              tick={{ fill: 'var(--color-fg-muted)', fontSize: 11 }}
            />
            <YAxis hide domain={[0, top]} />
            <Tooltip
              cursor={{ fill: 'var(--color-tint-neutral)' }}
              content={(props) =>
                String(props.label ?? '').trim() ? (
                  <WeekTooltip {...props} series={series} unit={unit} />
                ) : null
              }
              isAnimationActive={false}
            />
            {(['before', 'last'] as const).map((key) => (
              <Bar
                key={key}
                dataKey={key}
                stackId="week"
                fill={key === 'last' ? 'var(--color-chart-member)' : 'var(--color-chart-compare)'}
                radius={[4, 4, 0, 0]}
                maxBarSize={24}
                minPointSize={(_, index) =>
                  typeof rows[index]?.[key] === 'number' ? ZERO_HEIGHT : 0
                }
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      ) : null}
    </div>
  );
}
