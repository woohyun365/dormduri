import type { ProductMetricsResponse } from '@repo/product-metrics-contract';
import { Card } from '@/ui/Card';
import { ValuesTable } from '@/ui/chart/ValuesTable';
import { WeekColumns } from '@/ui/chart/WeekColumns';
import { count, countOrNot, METRIC_TEXT, monthDay, NONE_YET, shortDay } from './metric-text';
import { waitingText } from './metric-tiles';
import { EveryCampus } from './StepsCard';

const WATCHED = [
  { key: 'withdrew', name: METRIC_TEXT.member_withdrew.name, unit: '명' },
  { key: 'reportsReceived', name: METRIC_TEXT.report_received.name, unit: '건' },
  { key: 'blocked', name: METRIC_TEXT.member_blocked.name, unit: '건' },
] as const;

/** Counts that say when something is wrong: the last week beside the week before it. */
export function WatchedCountsCard({ report }: { readonly report: ProductMetricsResponse }) {
  const { weeks } = report;
  const [last, before] = [weeks.at(-1), weeks.at(-2)];
  const has = (found: (value: number | null) => boolean) =>
    weeks.some((week) => WATCHED.some(({ key }) => found(week[key])));
  // All three or none, so a count without a drawing is not taken for one that was not counted.
  const drawn = weeks.length > 1 && has((value) => value !== null && value > 0);
  return (
    <Card id="watched" title="함께 살필 수" action={<EveryCampus report={report} />}>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {WATCHED.map(({ key, name, unit }) => (
          <section
            key={key}
            aria-labelledby={`watched-${key}`}
            className="flex min-w-0 flex-col gap-1"
          >
            <h3 id={`watched-${key}`} className="text-label font-semibold text-fg-label">
              {name}
            </h3>
            <p className="flex flex-wrap items-baseline gap-x-2">
              <strong className="text-title-2 text-fg-neutral">
                {last ? countOrNot(last[key], unit) : NONE_YET}
              </strong>
              <span className="text-caption text-fg-muted">
                {last ? weekBefore(before?.[key], unit) : waitingText(report)}
              </span>
            </p>
            {drawn ? (
              <WeekColumns
                name={name}
                weeks={weeks.map((week) => ({ week: shortDay(week.startsOn), value: week[key] }))}
                unit={unit}
              />
            ) : null}
          </section>
        ))}
      </div>
      {drawn && has((value) => value === null) ? (
        <p className="text-caption text-fg-muted">막대가 없는 주는 세지 않았습니다.</p>
      ) : null}
      {weeks.length > 1 ? (
        <ValuesTable
          label="함께 살필 수 값"
          head={['주 시작', ...WATCHED.map(({ name }) => name)]}
          rows={weeks.map((week) => ({
            key: week.startsOn,
            name: monthDay(week.startsOn),
            values: WATCHED.map(({ key, unit }) => countOrNot(week[key], unit)),
          }))}
        />
      ) : null}
    </Card>
  );
}

function weekBefore(before: number | null | undefined, unit: string): string {
  if (before === undefined) return '앞주 없음';
  return before === null ? '그 앞주는 세지 않음' : `그 앞주 ${count(before, unit)}`;
}
