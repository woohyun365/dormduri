import type { ProductMetricsResponse } from '@repo/product-metrics-contract';
import { Card } from '@/ui/Card';
import { ValuesTable } from '@/ui/chart/ValuesTable';
import { LineLegend, WeeklyLines } from '@/ui/chart/WeeklyLines';
import type { WeekSeries } from '@/ui/chart/WeekTooltip';
import { EmptyPlot } from './MetricParts';
import { count, countOrNot, METRIC_TEXT, monthDay, shortDay } from './metric-text';

const { name: TITLE } = METRIC_TEXT.member_active;

/** A week the season before did not have. */
const NO_WEEK = '없음';
const LAST_SEASON = {
  key: 'lastSeason',
  label: '지난 시즌 같은 주',
  color: 'var(--color-chart-compare)',
  mark: 'bg-chart-compare',
  without: NO_WEEK,
} satisfies WeekSeries;
const thisSeason = (label: string): WeekSeries => ({
  key: 'active',
  label,
  color: 'var(--color-chart-member)',
  mark: 'bg-chart-member',
});

export function ActiveMembersCard({ report }: { readonly report: ProductMetricsResponse }) {
  const { weeks } = report;
  const compared = weeks.some(({ previousSeasonActive }) => previousSeasonActive !== null);
  const series = compared ? [thisSeason('이번 시즌'), LAST_SEASON] : [thisSeason('활성 회원')];
  return (
    <Card
      id="active"
      title={TITLE}
      className="xl:col-span-3"
      action={compared && weeks.length > 1 ? <LineLegend series={series} /> : undefined}
    >
      <Plot weeks={weeks} series={series} />
    </Card>
  );
}

function Plot({
  weeks,
  series,
}: {
  readonly weeks: ProductMetricsResponse['weeks'];
  readonly series: readonly WeekSeries[];
}) {
  const [first, second] = weeks;
  if (!first) return <EmptyPlot>첫 주가 끝나면 보입니다.</EmptyPlot>;
  if (!second) {
    // One point is not a line: the count and what comes next.
    return (
      <div className="flex min-h-40 flex-1 flex-col items-center justify-center gap-1 rounded-control bg-layer-muted px-4 text-center">
        <p className="text-title-1 font-bold text-fg-neutral">{countOrNot(first.active, '명')}</p>
        <p className="text-body text-fg-description">
          {monthDay(first.startsOn)} 주. 다음 주가 끝나면 그래프로 보입니다.
        </p>
      </div>
    );
  }
  const compared = series.length > 1;
  return (
    <>
      <WeeklyLines
        title={TITLE}
        rows={weeks.map(({ startsOn, active, previousSeasonActive }) => ({
          week: shortDay(startsOn),
          active,
          lastSeason: previousSeasonActive,
        }))}
        series={series}
        unit="명"
      />
      <ValuesTable
        label={`${TITLE} 수`}
        head={['주 시작', ...series.map(({ label }) => label)]}
        rows={weeks.map(({ startsOn, active, previousSeasonActive }) => ({
          key: startsOn,
          name: monthDay(startsOn),
          values: [
            countOrNot(active, '명'),
            ...(compared
              ? [previousSeasonActive === null ? NO_WEEK : count(previousSeasonActive, '명')]
              : []),
          ],
        }))}
      />
    </>
  );
}
