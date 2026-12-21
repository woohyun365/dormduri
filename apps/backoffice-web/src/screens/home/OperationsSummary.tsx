import type {
  OperationsOverviewExceeded,
  OperationsOverviewResponse,
  OperationsReportRiskTier,
} from '@repo/shared/backoffice';
import { Card } from '@/ui/Card';
import { formatKstShort, formatThreshold, formatWait } from '@/ui/format';
import { OPERATIONS_RISK_TIER_LABELS } from '@/ui/labels';
import { StatusBadge } from '@/ui/status';
import { TableRegion, TD, TH } from '@/ui/table';

/**
 * The operations summary the home page read: null without `admin:operations:read` (no card), `unavailable` when the
 * read was refused or could not be used.
 */
export type OperationsOverview = OperationsOverviewResponse | 'unavailable' | null;

const LINE = 'flex flex-wrap items-baseline gap-x-5 gap-y-2 py-3 first:pt-0 last:pb-0';

/** Past-threshold kinds, the high-risk reports first. */
const EXCEEDED_ORDER: readonly OperationsOverviewExceeded[] = [
  'HIGH_RISK_REPORT_UNREVIEWED',
  'HIGH_RISK_REPORT_WAIT',
  'REPORT_CASE_WAIT',
  'SUPPORT_TICKET_WAIT',
];

const TIER_ORDER: readonly OperationsReportRiskTier[] = ['HIGH', 'MEDIUM', 'LOW'];

function exceededText(
  kind: OperationsOverviewExceeded,
  thresholds: OperationsOverviewResponse['thresholds'],
): string {
  switch (kind) {
    case 'HIGH_RISK_REPORT_UNREVIEWED':
      return '검토하지 않은 고위험 신고가 있습니다.';
    case 'HIGH_RISK_REPORT_WAIT':
      return `검토를 ${formatThreshold(thresholds.highRiskReportWaitSeconds)} 넘게 기다린 고위험 신고가 있습니다.`;
    case 'REPORT_CASE_WAIT':
      return `검토를 ${formatThreshold(thresholds.reportCaseWaitSeconds)} 넘게 기다린 신고가 있습니다.`;
    case 'SUPPORT_TICKET_WAIT':
      return `답을 ${formatThreshold(thresholds.supportTicketWaitSeconds)} 넘게 기다린 문의가 있습니다.`;
  }
}

function QueueTable({ overview }: { readonly overview: OperationsOverviewResponse }) {
  const rows: readonly (readonly [string, number, number | null])[] = [
    [
      '답을 기다리는 문의',
      overview.supportTickets.waiting,
      overview.supportTickets.oldestWaitSeconds,
    ],
    ...TIER_ORDER.map((tier) => {
      const line = overview.reportCases.find((item) => item.riskTier === tier);
      return [
        `검토를 기다리는 ${OPERATIONS_RISK_TIER_LABELS[tier]} 신고`,
        line?.unreviewed ?? 0,
        line?.oldestWaitSeconds ?? null,
      ] as const;
    }),
  ];
  return (
    <TableRegion label="처리 대기 현황">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th scope="col" className={TH}>
              구분
            </th>
            <th scope="col" className={`${TH} text-right`}>
              건수
            </th>
            <th scope="col" className={`${TH} text-right`}>
              가장 오래 기다림
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-stroke-row">
          {rows.map(([label, count, wait]) => (
            <tr key={label}>
              <th scope="row" className={`${TD} text-left font-normal`}>
                {label}
              </th>
              <td className={`${TD} text-right tabular-nums`}>{count}건</td>
              <td className={`${TD} text-right tabular-nums`}>{formatWait(wait)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableRegion>
  );
}

/**
 * The home's operations card: what is past its threshold first (the same thresholds the operations alerts use), then the
 * waiting counts and the oldest waits. Counts and waits only — no rows, bodies, contacts or ids. A read the home cannot
 * use says so in one line and leaves the rest of the home.
 */
export function OperationsSummary({
  overview,
}: {
  readonly overview: 'unavailable' | OperationsOverviewResponse;
}) {
  if (overview === 'unavailable') {
    return (
      <Card id="home-operations" title="운영 현황">
        <p className={LINE}>
          <span className="w-14 shrink-0">
            <StatusBadge meaning="warning">주의</StatusBadge>
          </span>
          <span role="status" className="min-w-0 flex-1 text-body text-fg-label">
            운영 현황을 지금 읽지 못했습니다.
          </span>
        </p>
      </Card>
    );
  }
  const exceeded = EXCEEDED_ORDER.filter((kind) => overview.exceeded.includes(kind));
  return (
    <Card id="home-operations" title="운영 현황">
      {exceeded.length ? (
        <ul aria-label="기준을 넘은 항목" className="flex flex-col divide-y divide-stroke-row">
          {exceeded.map((kind) => (
            <li key={kind} className={LINE}>
              <span className="w-14 shrink-0">
                <StatusBadge meaning="danger">초과</StatusBadge>
              </span>
              <span className="min-w-0 flex-1 text-body text-fg-label">
                {exceededText(kind, overview.thresholds)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-fg-description">기준을 넘은 항목이 없습니다.</p>
      )}
      <QueueTable overview={overview} />
      <p className="text-caption text-fg-muted">
        {formatKstShort(overview.measuredAt)} KST 기준. 기준은 문의 답{' '}
        {formatThreshold(overview.thresholds.supportTicketWaitSeconds)}, 신고 검토{' '}
        {formatThreshold(overview.thresholds.reportCaseWaitSeconds)}, 고위험 신고 검토{' '}
        {formatThreshold(overview.thresholds.highRiskReportWaitSeconds)}이고, 고위험 신고는 검토하지
        않은 것이 하나라도 있으면 넘은 것으로 봅니다.
      </p>
    </Card>
  );
}
