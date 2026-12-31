import {
  productMetricsRangeSchema,
  type ProductMetricsResponse,
} from '@repo/product-metrics-contract';
import { PageHeader } from '@/ui/PageHeader';
import { StatusFilter } from '@/ui/StatusFilter';
import { ActiveMembersCard } from './ActiveMembersCard';
import { ChannelsCard } from './ChannelsCard';
import { CohortsCard } from './CohortsCard';
import { HowCounted } from './HowCounted';
import { CAMPUS_NAMES, RANGE_NAMES, type Campus } from './metric-text';
import { coverageText, tilesOf } from './metric-tiles';
import { Tiles } from './MetricParts';
import { metricsHref, type MetricsAddress } from './metrics-address';
import { StepsCard } from './StepsCard';
import { WatchedCountsCard } from './WatchedCountsCard';
import { WeeklyValues } from './WeeklyValues';

const CAMPUSES = [undefined, ...(Object.keys(CAMPUS_NAMES) as Campus[])];

/** 제품 분석: where visitors come from, how many sign up and how many stay. Counts only, never a member. */
export function MetricsScreen({
  report,
  address,
}: {
  readonly report: ProductMetricsResponse;
  readonly address: MetricsAddress;
}) {
  return (
    <>
      <PageHeader title="제품 분석" meta={coverageText(report)} />
      <div className="flex flex-wrap gap-3">
        <StatusFilter
          label="기간"
          items={productMetricsRangeSchema.options.map((range) => ({
            key: range,
            label: RANGE_NAMES[range],
            href: metricsHref({ ...address, range }),
            current: address.range === range,
          }))}
        />
        <StatusFilter
          label="캠퍼스"
          items={CAMPUSES.map((campus) => ({
            key: campus ?? 'ALL',
            label: campus ? CAMPUS_NAMES[campus] : '전체',
            href: metricsHref({ ...address, campus }),
            current: address.campus === campus,
          }))}
        />
      </div>
      <Tiles tiles={tilesOf(report)} />
      <WeeklyValues report={report} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <ActiveMembersCard report={report} />
        <StepsCard report={report} />
      </div>
      <ChannelsCard report={report} />
      <CohortsCard report={report} address={address} />
      <WatchedCountsCard report={report} />
      <HowCounted />
    </>
  );
}
