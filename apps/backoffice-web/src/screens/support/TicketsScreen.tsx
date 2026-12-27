'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import type { BackofficeSupportTicketQueueResponse } from '@repo/shared/backoffice';
import { supportTicketCategorySchema } from '@repo/shared/support';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { formatKstClock, formatKstShort, formatWait, shortId } from '@/ui/format';
import { SUPPORT_APPEAL_LABELS, SUPPORT_CATEGORY_LABELS, SUPPORT_STATUS_LABELS } from '@/ui/labels';
import { PageHeader } from '@/ui/PageHeader';
import { RefreshButton } from '@/ui/RefreshButton';
import { StatusBadge, SUPPORT_STATUS_MEANING } from '@/ui/status';
import { StatusFilter } from '@/ui/StatusFilter';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import { takeListIsOld } from './ticket-changes';
import { ticketListHref, type TicketListAddress } from './ticket-list-address';

type QueueTicket = BackofficeSupportTicketQueueResponse['items'][number];

const HANDLED = [
  { status: 'RESOLVED', label: '해결' },
  { status: 'CLOSED', label: '닫힘' },
] as const;
const STATUS_FILTERS = [
  { status: undefined, label: '답할 문의' },
  { status: 'WAITING_USER', label: '회원 답 기다림' },
  ...HANDLED,
] as const;
/** The deadline of a privacy request also runs while the member is asked, so its open tickets stay in one list. */
const PRIVACY_STATUS_FILTERS = [
  { status: undefined, label: '열린 요청(기한순)' },
  ...HANDLED,
] as const;

const isOpen = ({ status }: QueueTicket) => status !== 'RESOLVED' && status !== 'CLOSED';

/** How long the ticket waits for an operator; a ticket waiting for the member or handled has no wait. */
function waitSeconds(ticket: QueueTicket, renderedAt: string): number | null {
  if (ticket.status !== 'OPEN' && ticket.status !== 'WAITING_OPERATOR') return null;
  const waited = Date.parse(renderedAt) - Date.parse(ticket.lastMessageAt);
  return Math.max(0, Math.floor(waited / 1_000));
}

/**
 * Member inquiries as a list (design guide ④). A row carries no title, text or member (operator-access.md OA-R12): opening
 * one is what records a view, so nothing here reads a ticket before the operator chooses it.
 */
export function TicketsScreen({
  tickets,
  address,
  nextCursor,
  renderedAt,
}: {
  readonly tickets: readonly QueueTicket[];
  readonly address: TicketListAddress;
  readonly nextCursor: string | null;
  readonly renderedAt: string;
}) {
  const router = useRouter();
  // The browser's back can bring this list back as it was before an answer. Reading it again records no view.
  useEffect(() => {
    if (takeListIsOld()) router.refresh();
  }, [router]);
  const [reading, startReading] = useTransition();

  const { status, category } = address;
  const filters = category === 'PRIVACY_REQUEST' ? PRIVACY_STATUS_FILTERS : STATUS_FILTERS;
  return (
    <>
      <PageHeader
        title="문의"
        meta={
          <span role="status">
            이 목록 {tickets.length}건 · {formatKstClock(renderedAt)} 기준
          </span>
        }
        actions={
          <RefreshButton reading={reading} onClick={() => startReading(() => router.refresh())} />
        }
      />
      <div className="flex flex-col gap-3">
        <StatusFilter
          label="문의 상태"
          items={filters.map((filter) => ({
            key: filter.label,
            label: filter.label,
            href: ticketListHref({ status: filter.status, category }),
            current: filter.status === status,
          }))}
        />
        <StatusFilter
          label="문의 분류"
          items={[undefined, ...supportTicketCategorySchema.options].map((option) => ({
            key: option ?? 'all',
            label: option ? SUPPORT_CATEGORY_LABELS[option] : '모든 분류',
            href: ticketListHref({
              status:
                option === 'PRIVACY_REQUEST' && status === 'WAITING_USER' ? undefined : status,
              category: option,
            }),
            current: option === category,
          }))}
        />
      </div>
      {tickets.length === 0 ? (
        status === undefined && category === undefined ? (
          <EmptyState icon="inquiry" title="답할 문의가 없습니다." />
        ) : (
          <EmptyState
            icon="inquiry"
            title="이 조건의 문의가 없습니다."
            action={
              <TextLink href="/support" className="text-body">
                답할 문의 보기
              </TextLink>
            }
          />
        )
      ) : (
        <Card id="tickets" flush>
          <TableRegion label="문의 목록">
            <table className="w-full min-w-160 border-t border-stroke-subtle lg:max-xl:min-w-0">
              <thead>
                <tr>
                  {[
                    '문의',
                    '분류',
                    '상태',
                    '기다린 시간',
                    '받은 때(KST)',
                    '마지막 글(KST)',
                    '처리 기한(KST)',
                  ].map((label) => (
                    <th key={label} scope="col" className={TH}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke-row">
                {tickets.map((ticket) => (
                  <tr key={ticket.id}>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>
                      <TextLink href={`/support/${ticket.id}` as Route}>
                        {shortId(ticket.id)}
                      </TextLink>
                    </td>
                    <td className={`${TD} min-w-28`}>
                      {SUPPORT_CATEGORY_LABELS[ticket.category]}
                      {ticket.appealCategory ? (
                        <span className="block text-caption text-fg-muted">
                          {SUPPORT_APPEAL_LABELS[ticket.appealCategory]}
                        </span>
                      ) : null}
                    </td>
                    <td className={TD}>
                      <StatusBadge meaning={SUPPORT_STATUS_MEANING[ticket.status]}>
                        {SUPPORT_STATUS_LABELS[ticket.status]}
                      </StatusBadge>
                    </td>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>
                      {formatWait(waitSeconds(ticket, renderedAt))}
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(ticket.createdAt)} />
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(ticket.lastMessageAt)} />
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(ticket.privacyRequestDueAt)} />
                      {ticket.privacyRequestDueAt !== null &&
                      isOpen(ticket) &&
                      Date.parse(ticket.privacyRequestDueAt) < Date.parse(renderedAt) ? (
                        <span className="block">
                          <StatusBadge meaning="danger">기한 지남</StatusBadge>
                        </span>
                      ) : null}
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
          href={ticketListHref({ ...address, cursor: nextCursor })}
          className="self-start text-body"
        >
          다음 문의 보기
        </TextLink>
      ) : null}
    </>
  );
}
