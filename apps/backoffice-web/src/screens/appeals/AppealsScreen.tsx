'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import {
  MEASURE_APPEAL_CATEGORIES,
  type BackofficeAppealQueueResponse,
} from '@repo/shared/backoffice';
import { takeListIsOld } from '@/screens/support/ticket-changes';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { formatKstShort, shortId } from '@/ui/format';
import { SUPPORT_APPEAL_LABELS, SUPPORT_STATUS_LABELS } from '@/ui/labels';
import { PageHeader } from '@/ui/PageHeader';
import { StatusBadge, SUPPORT_STATUS_MEANING } from '@/ui/status';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';

type QueueAppeal = BackofficeAppealQueueResponse['items'][number];

/** An appeal against a report's result is answered as an inquiry, so it opens there and is viewed once. */
function appealHref({ id, appealCategory }: QueueAppeal): Route {
  const decidedHere = MEASURE_APPEAL_CATEGORIES.some((category) => category === appealCategory);
  return (decidedHere ? `/appeals/${id}` : `/support/${id}`) as Route;
}

/**
 * Open appeals, the nearest deadline first (design guide ④). A row carries no title, text or member (operator-access.md
 * OA-R12): opening one is what records a view.
 */
export function AppealsScreen({
  appeals,
  nextCursor,
  renderedAt,
}: {
  readonly appeals: readonly QueueAppeal[];
  readonly nextCursor: string | null;
  readonly renderedAt: string;
}) {
  const router = useRouter();
  // The browser's back can bring this list back as it was before a decision. Reading it again records no view.
  useEffect(() => {
    if (takeListIsOld()) router.refresh();
  }, [router]);
  return (
    <>
      <PageHeader title="이의" meta={`이 목록 ${appeals.length}건`} />
      {appeals.length === 0 ? (
        <EmptyState icon="appeal" title="열린 이의가 없습니다." />
      ) : (
        <Card id="appeals" flush>
          <TableRegion label="이의 목록">
            <table className="w-full min-w-160 border-t border-stroke-subtle lg:max-xl:min-w-0">
              <thead>
                <tr>
                  {['이의', '종류', '상태', '처리 기한(KST)', '받은 때(KST)', '마지막 글(KST)'].map(
                    (label) => (
                      <th key={label} scope="col" className={TH}>
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke-row">
                {appeals.map((appeal) => (
                  <tr key={appeal.id}>
                    <td className={`${TD} whitespace-nowrap tabular-nums`}>
                      <TextLink href={appealHref(appeal)}>{shortId(appeal.id)}</TextLink>
                    </td>
                    <td className={`${TD} min-w-28`}>
                      {SUPPORT_APPEAL_LABELS[appeal.appealCategory]}
                    </td>
                    <td className={TD}>
                      <StatusBadge meaning={SUPPORT_STATUS_MEANING[appeal.status]}>
                        {SUPPORT_STATUS_LABELS[appeal.status]}
                      </StatusBadge>
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(appeal.dueAt)} />
                      {Date.parse(appeal.dueAt) < Date.parse(renderedAt) ? (
                        <span className="block">
                          <StatusBadge meaning="danger">기한 지남</StatusBadge>
                        </span>
                      ) : null}
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(appeal.createdAt)} />
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(appeal.lastMessageAt)} />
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
          href={`/appeals?${new URLSearchParams({ cursor: nextCursor })}` as Route}
          className="self-start text-body"
        >
          다음 이의 보기
        </TextLink>
      ) : null}
    </>
  );
}
