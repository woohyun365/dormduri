import type { TooltipContentProps } from 'recharts';

export type WeekSeries = {
  readonly key: string;
  readonly label: string;
  /** The series' color token (`globals.css`), as the line's color and as the legend's mark. */
  readonly color: string;
  readonly mark: string;
  /** What a week without a count says when it is not that the week was not counted, as the table under it does. */
  readonly without?: string;
};

/** One week by its Monday (`3/1`): a count per series key, or null when it has none. */
export type WeekRow = { readonly week: string } & Readonly<Record<string, string | number | null>>;

export const countWith = (unit: string) => (value: number) =>
  `${value.toLocaleString('ko-KR')}${unit}`;

/** The counts of the week the pointer or the arrow keys are on. A week that has none says why. */
export function WeekTooltip({
  active,
  payload,
  label,
  series,
  unit,
}: Pick<TooltipContentProps, 'active' | 'payload' | 'label'> & {
  readonly series: readonly WeekSeries[];
  readonly unit: string;
}) {
  const row = active ? (payload?.[0]?.payload as WeekRow | undefined) : undefined;
  if (!row) return null;
  return (
    <div className="flex flex-col gap-1 rounded-control border border-stroke-subtle bg-layer-default px-3 py-2 text-caption text-fg-neutral shadow-overlay">
      <p className="font-semibold tabular-nums">{String(label)} 주</p>
      {series.map((item) => {
        const value = row[item.key];
        return (
          <p key={item.key} className="flex items-center gap-2">
            <span aria-hidden="true" className={`h-0.5 w-3 shrink-0 rounded-full ${item.mark}`} />
            <strong className="tabular-nums">
              {typeof value === 'number' ? countWith(unit)(value) : (item.without ?? '세지 않음')}
            </strong>
            <span className="text-fg-description">{item.label}</span>
          </p>
        );
      })}
    </div>
  );
}
