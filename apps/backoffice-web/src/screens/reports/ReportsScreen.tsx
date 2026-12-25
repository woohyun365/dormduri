'use client';

import type { Route } from 'next';
import type { BackofficeReportQueueResponse } from '@repo/shared/backoffice';
import { REASON_LABELS } from '@/screens/measures/measure-labels';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { formatKstShort, formatWait, shortId } from '@/ui/format';
import { OPERATIONS_RISK_TIER_LABELS } from '@/ui/labels';
import { PageHeader } from '@/ui/PageHeader';
import { StatusBadge } from '@/ui/status';
import { StatusFilter } from '@/ui/StatusFilter';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import { reportListHref, type ReportListAddress } from './report-list-address';
import { REPORT_STATUS, RESOLUTION_LABELS, RISK_MEANING, TARGET_LABELS } from './report-labels';

type QueueReport = BackofficeReportQueueResponse['items'][number];

const STATUS_FILTERS = [
  { status: undefined, label: '열린 신고(위험 높은 순)' },
  { status: 'SUBMITTED', label: '검토 전' },
  { status: 'IN_REVIEW', label: '검토 중' },
  { status: 'RESOLVED', label: '처리 완료' },
] as const;
const RISK_FILTERS = [undefined, 'HIGH', 'MEDIUM', 'LOW'] as const;

/** How long an open report has waited since it came in; a handled one has no wait. */
function waitSeconds({ status, receivedAt }: QueueReport, renderedAt: string): number | null {
  if (status === 'RESOLVED') return null;
  return Math.max(0, Math.floor((Date.parse(renderedAt) - Date.parse(receivedAt)) / 1_000));
}

/**
 * Reports as a list (design guide ④). A row names no member and holds nothing they wrote (operator-access.md OA-R12):
 * opening one is what records a view, so nothing here reads a report before the operator chooses it.
 */
export function ReportsScreen({
  reports,
  address,
  nextCursor,
  renderedAt,
}: {
  readonly reports: readonly QueueReport[];
  readonly address: ReportListAddress;
  readonly nextCursor: string | null;
  readonly renderedAt: string;
}) {
  const { status, riskTier } = address;
  return (
    <>
      <PageHeader title="신고" meta={`이 목록 ${reports.length}건`} />
      <div className="flex flex-col gap-3">
        <StatusFilter
          label="신고 상태"
          items={STATUS_FILTERS.map((filter) => ({
            key: filter.label,
            label: filter.label,
            href: reportListHref({ status: filter.status, riskTier }),
            current: filter.status === status,
          }))}
        />
        <StatusFilter
          label="위험 등급"
          items={RISK_FILTERS.map((tier) => ({
            key: tier ?? 'all',
            label: tier ? OPERATIONS_RISK_TIER_LABELS[tier] : '모든 등급',
            href: reportListHref({ status, riskTier: tier }),
            current: tier === riskTier,
          }))}
        />
      </div>
      {reports.length === 0 ? (
        <EmptyState
          icon="flag"
          title={status || riskTier ? '조건에 맞는 신고가 없습니다.' : '열린 신고가 없습니다.'}
        />
      ) : (
        <Card id="reports" flush>
          <TableRegion label="신고 목록">
            <table className="w-full min-w-160 border-t border-stroke-subtle lg:max-xl:min-w-0">
              <thead>
                <tr>
                  {['신고', '위험', '대상', '사유', '상태', '기다린 시간', '받은 때(KST)'].map(
                    (label) => (
                      <th key={label} scope="col" className={TH}>
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke-row">
                {reports.map((report) => (
                  <tr key={report.id}>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>
                      <TextLink href={`/reports/${report.id}` as Route}>
                        {shortId(report.id)}
                      </TextLink>
                    </td>
                    <td className={TD}>
                      <StatusBadge meaning={RISK_MEANING[report.riskTier]}>
                        {OPERATIONS_RISK_TIER_LABELS[report.riskTier]}
                      </StatusBadge>
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      {TARGET_LABELS[report.targetType]}
                    </td>
                    <td className={`${TD} min-w-28`}>{REASON_LABELS[report.reason]}</td>
                    <td className={TD}>
                      <StatusBadge meaning={REPORT_STATUS[report.status].meaning}>
                        {REPORT_STATUS[report.status].label}
                      </StatusBadge>
                      {report.resolution ? (
                        <span className="block text-caption text-fg-muted">
                          {RESOLUTION_LABELS[report.resolution]}
                        </span>
                      ) : null}
                    </td>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>
                      {formatWait(waitSeconds(report, renderedAt))}
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(report.receivedAt)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRegion>
        </Card>
      )}
      {nextCursor ? (
        <TextLink
          href={reportListHref({ ...address, cursor: nextCursor })}
          className="self-start text-body"
        >
          다음 신고 보기
        </TextLink>
      ) : null}
    </>
  );
}
