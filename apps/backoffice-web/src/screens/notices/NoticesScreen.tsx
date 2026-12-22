'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import type {
  BackofficeNotice,
  BackofficeNoticeListQuery,
  BackofficeNoticeStatus,
} from '@repo/shared/backoffice';
import { noticeSeveritySchema } from '@repo/shared/notices';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { formatKstShort } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { NOTICE_SEVERITY_LABELS, NOTICE_STAGE_LABELS } from '@/ui/labels';
import { noticeStage } from '@/ui/notice-stage';
import { PageHeader } from '@/ui/PageHeader';
import { NOTICE_STAGE_MEANING, StatusBadge } from '@/ui/status';
import { StatusFilter } from '@/ui/StatusFilter';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';

// The API filters by the stored status: a published notice covers a scheduled, a live and an ended one.
const STATUS_FILTERS: readonly { status: BackofficeNoticeStatus | null; label: string }[] = [
  { status: null, label: '전체' },
  { status: 'DRAFT', label: '초안' },
  { status: 'PUBLISHED', label: '게시(예약·끝 포함)' },
  { status: 'WITHDRAWN', label: '내림' },
];

function noticesHref(
  status: BackofficeNoticeStatus | null,
  severity: BackofficeNotice['severity'] | null,
  cursor?: string,
): Route {
  const query = new URLSearchParams({
    ...(status ? { status } : {}),
    ...(severity ? { severity } : {}),
    ...(cursor ? { cursor } : {}),
  }).toString();
  return (query ? `/notices?${query}` : '/notices') as Route;
}

/**
 * Notices as a list with filters (design guide ④), newest created first: status and importance are the URL query the
 * API takes, and the page's one action opens a new draft. A notice opens in its own page.
 */
export function NoticesScreen({
  notices,
  canEdit,
  status,
  severity,
  nextCursor,
  renderedAt,
}: {
  readonly notices: readonly BackofficeNotice[];
  readonly canEdit: boolean;
  readonly status: BackofficeNoticeListQuery['status'] | null;
  readonly severity: BackofficeNoticeListQuery['severity'] | null;
  readonly nextCursor: string | null;
  readonly renderedAt: string;
}) {
  const router = useRouter();
  const [chosenStatus, chosenSeverity] = [status ?? null, severity ?? null];
  return (
    <>
      <PageHeader
        title="공지"
        meta={`이 목록 ${notices.length}건`}
        actions={
          canEdit ? (
            <Button onClick={() => router.push('/notices/new')}>
              <Icon name="plus" className="size-4" />새 공지 쓰기
            </Button>
          ) : null
        }
      />
      <div className="flex flex-col gap-3">
        <StatusFilter
          label="공지 상태"
          items={STATUS_FILTERS.map((filter) => ({
            key: filter.label,
            label: filter.label,
            href: noticesHref(filter.status, chosenSeverity),
            current: filter.status === chosenStatus,
          }))}
        />
        <StatusFilter
          label="중요도"
          items={[null, ...noticeSeveritySchema.options].map((option) => ({
            key: option ?? 'all',
            label: option ? NOTICE_SEVERITY_LABELS[option] : '모든 중요도',
            href: noticesHref(chosenStatus, option),
            current: option === chosenSeverity,
          }))}
        />
      </div>
      {notices.length === 0 ? (
        chosenStatus !== null || chosenSeverity !== null ? (
          <EmptyState
            icon="notice"
            title="이 조건의 공지가 없습니다."
            action={
              <TextLink href="/notices" className="text-body">
                모든 공지 보기
              </TextLink>
            }
          />
        ) : (
          <EmptyState icon="notice" title="공지가 없습니다.">
            새 공지를 쓰면 초안으로 저장되고, 게시하기 전에는 회원에게 보이지 않습니다.
          </EmptyState>
        )
      ) : (
        <Card id="notices" flush>
          <TableRegion label="공지 목록">
            <table className="w-full min-w-160 border-t border-stroke-subtle lg:max-xl:min-w-0">
              <thead>
                <tr>
                  {[
                    '제목',
                    '중요도',
                    '상태',
                    '게시 시작(KST)',
                    '게시 끝(KST)',
                    '고친 사람',
                    '마지막 저장(KST)',
                  ].map((label) => (
                    <th key={label} scope="col" className={TH}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke-row">
                {notices.map((notice) => {
                  const stage = noticeStage(notice, renderedAt);
                  return (
                    <tr key={notice.id}>
                      <td className={`${TD} min-w-48 font-semibold wrap-anywhere`}>
                        <TextLink href={`/notices/${notice.id}` as Route}>{notice.title}</TextLink>
                      </td>
                      <td className={`${TD} whitespace-nowrap`}>
                        {NOTICE_SEVERITY_LABELS[notice.severity]}
                      </td>
                      <td className={TD}>
                        <StatusBadge meaning={NOTICE_STAGE_MEANING[stage]}>
                          {NOTICE_STAGE_LABELS[stage]}
                        </StatusBadge>
                      </td>
                      <td className={`${TD} tabular-nums`}>
                        <TimeText text={formatKstShort(notice.publishedAt)} />
                      </td>
                      <td className={`${TD} tabular-nums`}>
                        <TimeText text={formatKstShort(notice.expiresAt)} />
                      </td>
                      <td className={`${TD} min-w-28 wrap-anywhere`}>
                        {notice.updatedByName ?? '—'}
                      </td>
                      <td className={`${TD} tabular-nums`}>
                        <TimeText text={formatKstShort(notice.updatedAt)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableRegion>
        </Card>
      )}
      {nextCursor ? (
        <TextLink
          href={noticesHref(chosenStatus, chosenSeverity, nextCursor)}
          className="self-start text-body"
        >
          다음 공지 보기
        </TextLink>
      ) : null}
    </>
  );
}
