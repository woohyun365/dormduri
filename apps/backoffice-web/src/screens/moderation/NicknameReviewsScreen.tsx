'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type {
  NicknameRecheckResponse,
  NicknameReviewListResponse,
  NicknameReviewStatus,
  PageCursor,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { formatKstShort, shortId } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { success, useFailure, type ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { StatusFilter } from '@/ui/StatusFilter';
import { TableRegion, TD, TH } from '@/ui/table';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import { takeClosedReview } from './closed-reviews';
import { REVIEW_STATUS } from './moderation-labels';
import { recheckText } from './recheck-text';

const STATUSES = Object.keys(REVIEW_STATUS) as NicknameReviewStatus[];

function reviewsHref(status: NicknameReviewStatus, page?: PageCursor): Route {
  const query = new URLSearchParams({ ...(status === 'OPEN' ? {} : { status }), ...page });
  const text = query.toString();
  return (text ? `/moderation/nickname-reviews?${text}` : '/moderation/nickname-reviews') as Route;
}

/**
 * 닉네임 검토: the nicknames the word list found. A row shows no nickname (operator-access.md OA-R12): opening the member is
 * what records a view, and the member's page closes the item.
 */
export function NicknameReviewsScreen({
  list,
  status,
}: {
  readonly list: NicknameReviewListResponse;
  readonly status: NicknameReviewStatus;
}) {
  const router = useRouter();
  const failure = useFailure();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  // Reading the list records no view, so a list from before a close is read again.
  useEffect(() => {
    const open = list.items.filter((item) => item.status === 'OPEN').map((item) => item.id);
    if (takeClosedReview(open)) router.refresh();
  }, [list, router]);

  async function recheck() {
    setPending(true);
    setMessage(null);
    const result = await postBff<NicknameRecheckResponse>(
      '/api/moderation/nickname-reviews/recheck',
    );
    setPending(false);
    if (!result.ok) return setMessage(failure(result.code));
    setMessage(success(recheckText(result.data.recheck)));
    router.refresh();
  }

  const { lastRecheck } = list;
  return (
    <>
      <PageHeader
        title="닉네임 검토"
        meta={`검토할 닉네임 ${list.openCount}개`}
        actions={
          <Button disabled={pending} onClick={() => void recheck()}>
            <Icon name="refresh" className="size-4" />
            {pending ? '검사하는 중' : '다시 검사'}
          </Button>
        }
      />
      {message ? (
        <Notice tone={message.tone} role={message.role}>
          {message.text}
        </Notice>
      ) : null}
      <p className="text-body text-fg-description">
        {lastRecheck
          ? `마지막 검사: ${formatKstShort(lastRecheck.checkedAt)} KST, 닉네임 ${lastRecheck.checkedCount.toLocaleString('ko-KR')}개. `
          : '아직 검사한 적이 없습니다. '}
        배포로 기본 사전이 바뀐 뒤에는 &lsquo;다시 검사&rsquo;를 누르세요.
      </p>
      <StatusFilter
        label="검토 상태"
        items={STATUSES.map((option) => ({
          key: option,
          label: REVIEW_STATUS[option].label,
          href: reviewsHref(option),
          current: option === status,
        }))}
      />
      {list.items.length === 0 ? (
        <EmptyState
          icon="nickname"
          title={status === 'OPEN' ? '검토할 닉네임이 없습니다.' : '이 상태의 닉네임이 없습니다.'}
        />
      ) : (
        <Card id="nickname-reviews" flush>
          <TableRegion label="닉네임 검토 목록">
            <table className="w-full min-w-140 border-t border-stroke-subtle lg:max-xl:min-w-0">
              <thead>
                <tr>
                  {['회원', '상태', '걸린 때(KST)', '닫힌 때(KST)'].map((label) => (
                    <th key={label} scope="col" className={TH}>
                      {label}
                    </th>
                  ))}
                  <th scope="col" className={TH}>
                    <span className="sr-only">작업</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stroke-row">
                {list.items.map((item) => (
                  <tr key={item.id}>
                    <td className={`${TD} tabular-nums`}>{shortId(item.userId)}</td>
                    <td className={TD}>
                      <StatusBadge meaning={REVIEW_STATUS[item.status].meaning}>
                        {REVIEW_STATUS[item.status].label}
                      </StatusBadge>
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(item.detectedAt)} />
                    </td>
                    <td className={`${TD} tabular-nums`}>
                      <TimeText text={formatKstShort(item.closedAt)} />
                    </td>
                    <td className={`${TD} text-right whitespace-nowrap`}>
                      <TextLink
                        href={
                          `/users/${item.userId}?purpose=NICKNAME_REVIEW${item.status === 'OPEN' ? `&review=${item.id}` : ''}` as Route
                        }
                      >
                        회원 {shortId(item.userId)} 열기
                      </TextLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRegion>
          {list.nextPage ? (
            <div className="border-t border-stroke-subtle px-card py-3">
              <TextLink href={reviewsHref(status, list.nextPage)} className="text-body">
                다음 목록
              </TextLink>
            </div>
          ) : null}
        </Card>
      )}
      <p className="text-caption text-fg-description">
        닉네임은 회원을 열어야 보이고, 열 때마다 감사 기록에 남습니다.
      </p>
    </>
  );
}
