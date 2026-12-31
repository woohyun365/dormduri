import type { ProductMetricsResponse } from '@repo/product-metrics-contract';
import { ValuesTable } from '@/ui/chart/ValuesTable';
import {
  allCampusName,
  countOrNot,
  METRIC_TEXT,
  monthDay,
  NO_SHARE,
  NOT_COUNTED,
  stayedText,
  type MemberShare,
} from './metric-text';

/** The values of the small lines in the four cards above it, week by week. */
export function WeeklyValues({ report }: { readonly report: ProductMetricsResponse }) {
  const { weeks, campus } = report;
  // One week draws no line.
  if (weeks.length < 2) return null;
  return (
    <div className="rounded-card border border-stroke-subtle bg-layer-default px-card py-3">
      <ValuesTable
        label="주마다의 값"
        head={[
          '주 시작',
          allCampusName(METRIC_TEXT.visited.name, campus),
          allCampusName('가입', campus),
          METRIC_TEXT.member_active.name,
          '4주 뒤 남은 회원',
        ]}
        rows={weeks.map(({ startsOn, visited, signedUp, active, stayedAfterFourWeeks }) => ({
          key: startsOn,
          name: monthDay(startsOn),
          values: [
            countOrNot(visited, '번'),
            countOrNot(signedUp, '명'),
            countOrNot(active, '명'),
            stayed(stayedAfterFourWeeks, active !== null),
          ],
        }))}
      />
    </div>
  );
}

/** The members who stayed are read from the same week as the active ones, so both are counted or neither is. */
function stayed(share: MemberShare | null, counted: boolean): string {
  if (!counted) return NOT_COUNTED;
  return share === null ? NO_SHARE : stayedText(share);
}
