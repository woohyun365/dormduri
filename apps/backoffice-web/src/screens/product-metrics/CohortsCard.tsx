import type { ProductMetricsResponse } from '@repo/product-metrics-contract';
import { Card } from '@/ui/Card';
import { StatusFilter } from '@/ui/StatusFilter';
import { TableRegion } from '@/ui/table';
import { LEVELS, levelOf, seasonTable, signupWeekTable } from './cohort-rows';
import { EmptyPlot } from './MetricParts';
import { count, NOT_COUNTED, percent, type MemberShare } from './metric-text';
import { metricsHref, type MetricsAddress } from './metrics-address';

const HEAD = 'px-2 py-1 text-label font-semibold whitespace-nowrap text-fg-muted';
/** The name of a row stays in view while the weeks scroll under it. */
const STUCK = 'sticky left-0 z-10 bg-layer-default';

export function CohortsCard({
  report,
  address,
}: {
  readonly report: ProductMetricsResponse;
  readonly address: MetricsAddress;
}) {
  const bySeason = address.cohort === 'SEASON';
  const table = bySeason ? seasonTable(report) : signupWeekTable(report);
  const waits = table.rows.every(({ weeks }) => weeks.every((share) => share === undefined));
  return (
    <Card
      id="cohorts"
      title="가입한 뒤 계속 쓰는 회원"
      flush
      action={
        <StatusFilter
          label="묶음"
          items={(['WEEK', 'SEASON'] as const).map((cohort) => ({
            key: cohort,
            label: cohort === 'WEEK' ? '가입한 주' : '시즌',
            href: metricsHref({ ...address, cohort }),
            current: address.cohort === cohort,
          }))}
        />
      }
    >
      {table.rows.length ? (
        <>
          <div className="px-card">
            <TableRegion label={`${table.first}별 남은 회원`}>
              <table className="w-full border-separate border-spacing-0.5">
                <thead>
                  <tr>
                    <th scope="col" className={`${HEAD} ${STUCK} text-left`}>
                      {table.first}
                    </th>
                    <th scope="col" className={`${HEAD} text-right`}>
                      {table.members}
                    </th>
                    {table.columns.map((name) => (
                      <th key={name} scope="col" className={`${HEAD} text-center`}>
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row) => (
                    <tr key={row.key}>
                      <th
                        scope="row"
                        className={`${STUCK} px-2 py-1 text-left text-table font-normal whitespace-nowrap text-fg-neutral tabular-nums`}
                      >
                        {row.name}
                      </th>
                      <td className="px-2 py-1 text-right text-table whitespace-nowrap text-fg-neutral tabular-nums">
                        {row.initial === null ? NOT_COUNTED : count(row.initial, '명')}
                      </td>
                      {row.weeks.map((share, index) => (
                        <ShareCell key={table.columns[index]} share={share} grows={table.grows} />
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableRegion>
          </div>
          {waits ? (
            <p className="px-card pt-2 text-body text-fg-description">
              1주 뒤 수는 다음 주가 끝나면 보입니다.
            </p>
          ) : null}
          <Legend />
        </>
      ) : (
        <div className="flex flex-col px-card pb-card">
          <EmptyPlot>
            {bySeason
              ? '등록한 회원이 있는 시즌이 매칭을 시작하면 보입니다.'
              : '가입한 회원이 생기면 보입니다.'}
          </EmptyPlot>
        </div>
      )}
    </Card>
  );
}

const CELL = 'rounded-control px-2 py-1 text-center whitespace-nowrap tabular-nums';

function ShareCell({
  share,
  grows,
}: {
  readonly share: MemberShare | null | undefined;
  readonly grows: boolean;
}) {
  if (share === undefined) return <td />;
  if (share === null) {
    return (
      <td className={`${CELL} text-label text-fg-muted`}>
        <span aria-hidden="true">–</span>
        <span className="sr-only">{NOT_COUNTED}</span>
      </td>
    );
  }
  const look = levelOf(share);
  const stayed = grows
    ? `${count(share.initial, '명')} 중 ${count(share.stayed, '명')}`
    : count(share.stayed, '명');
  if (look === null) {
    return (
      <td className={`${CELL} border border-stroke-subtle text-label text-fg-neutral`}>{stayed}</td>
    );
  }
  return (
    <td className={`${CELL} ${look}`}>
      <span className="block text-label font-semibold">{percent(share.stayed, share.initial)}</span>
      <span className="block text-caption">{stayed}</span>
    </td>
  );
}

function Legend() {
  const items = [
    ...LEVELS,
    { look: 'border border-stroke-neutral', name: '10명 미만은 수만' },
  ] as const;
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 px-card pt-3 pb-card text-caption text-fg-description">
      {items.map(({ look, name }) => (
        <li key={name} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`size-3 rounded-full ${look}`} />
          {name}
        </li>
      ))}
    </ul>
  );
}
