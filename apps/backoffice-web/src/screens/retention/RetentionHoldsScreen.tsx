'use client';

import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import type {
  AccountListResponse,
  PageCursor,
  RetentionHold,
  RetentionHoldDetailResponse,
} from '@repo/shared/backoffice';
import { accountName } from '@/ui/account-name';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { formatKstShort, shortId } from '@/ui/format';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { failureText, type ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { StatusFilter } from '@/ui/StatusFilter';
import { TextLink } from '@/ui/TextLink';
import { useRequestDecision } from '../approval-requests/useRequestDecision';
import { decisionFailureWords } from './disclosure-request';
import {
  HOLD_STAGE_LABELS,
  HOLD_STAGE_MEANING,
  holdReasonText,
  holdRequestName,
  holdRequestStage,
  holdTargetText,
  requestTargetText,
  type HoldRequest,
} from './hold-request';
import { HoldDetail } from './HoldDetail';
import { HoldRequestDetail } from './HoldRequestDetail';

/** Below this width the detail sits under the list instead of beside it. */
const NARROW = '(width < 64rem)';

export type HoldsView = 'active' | 'review' | 'pending' | 'waiting' | 'requests';

const VIEWS: readonly { view: HoldsView; label: string; empty: string }[] = [
  { view: 'active', label: '보존 중', empty: '걸려 있는 보존이 없습니다.' },
  { view: 'review', label: '검토 필요', empty: '검토할 보존이 없습니다.' },
  { view: 'pending', label: '승인 대기', empty: '승인을 기다리는 보존 요청이 없습니다.' },
  { view: 'waiting', label: '실행 대기', empty: '실행을 기다리는 보존 요청이 없습니다.' },
  { view: 'requests', label: '전체 요청', empty: '보존 요청이 없습니다.' },
];

export function holdsHref(view: HoldsView, extra: Record<string, string> = {}): Route {
  const query = new URLSearchParams({ ...(view === 'active' ? {} : { view }), ...extra });
  const text = query.toString();
  return (text ? `/retention/holds?${text}` : '/retention/holds') as Route;
}

function Row({
  selected,
  label,
  badge,
  main,
  caption,
  onSelect,
}: {
  readonly selected: boolean;
  readonly label: string;
  readonly badge: ReactNode;
  readonly main: string;
  readonly caption: string;
  readonly onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
        className={`flex w-full flex-col gap-1.5 rounded-card border px-4 py-3 text-left ${
          selected
            ? 'border-stroke-selected bg-layer-selected'
            : 'border-stroke-subtle bg-layer-default hover:bg-layer-muted'
        } focus-ring`}
      >
        <span className="flex items-baseline justify-between gap-4">
          <span className="text-label font-semibold text-fg-label">{label}</span>
          {badge}
        </span>
        <span className="text-body font-semibold text-fg-neutral tabular-nums">{main}</span>
        <span className="text-caption text-fg-muted tabular-nums">{caption}</span>
      </button>
    </li>
  );
}

function holdCaption(hold: RetentionHold): string {
  return [
    `보존 ${shortId(hold.retentionCaseId)}`,
    hold.holdUntil ? `기한 ${formatKstShort(hold.holdUntil).slice(0, 10)}` : '기한 없음',
    hold.reviewDueAt ? `검토 ${formatKstShort(hold.reviewDueAt).slice(0, 10)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * 보존 목록 (operator-access OA-R11, data-retention.md): the holds in force, the ones whose yearly review is due, and the
 * requests to place, continue or release one. The view and the chosen row are the URL query. No retained data shows here.
 */
export function RetentionHoldsScreen({
  view,
  holds,
  requests,
  selected,
  attention,
  accounts,
  self,
  canHold,
  canApprove,
  nextPage,
  renderedAt,
}: {
  readonly view: HoldsView;
  readonly holds: readonly RetentionHold[];
  readonly requests: readonly HoldRequest[];
  readonly selected: RetentionHoldDetailResponse | HoldRequest | null;
  readonly attention: { readonly reviewDue: number; readonly waiting: number };
  readonly accounts: AccountListResponse['accounts'] | null;
  readonly self: { readonly id: string };
  readonly canHold: boolean;
  readonly canApprove: boolean;
  readonly nextPage: PageCursor | null;
  readonly renderedAt: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedId =
    selected === null ? null : 'hold' in selected ? selected.hold.retentionCaseId : selected.id;
  // What an action came to is said beside the row it was about, never beside another one.
  const shownKey = `${view}:${selectedId ?? ''}`;
  const decision = useRequestDecision({
    shownId: selectedId,
    failureKey: shownKey,
    messageKey: shownKey,
    readAgain,
  });
  const { message } = decision;
  const toDetail = useRef(false);
  const detailRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!toDetail.current) return;
    toDetail.current = false;
    if (window.matchMedia?.(NARROW).matches) detailRef.current?.focus();
  }, [selectedId]);
  const chosen = VIEWS.find((item) => item.view === view)!;
  const count = holds.length + requests.length;
  const busy = decision.pending || decision.rereading;

  function choose(chosenRow: Record<string, string>) {
    toDetail.current = true;
    router.push(holdsHref(view, chosenRow), { scroll: false });
  }

  // The row acted on stays chosen (design guide ④, no auto next), even when the view no longer lists it. One left for
  // another row does not pull the operator back.
  function readAgain(rowId: string, left: boolean) {
    const key = selected && 'hold' in selected ? 'hold' : 'request';
    if (left || searchParams.get(key) === rowId) {
      router.refresh();
      return;
    }
    const query = new URLSearchParams(searchParams);
    query.set(key, rowId);
    router.replace(`/retention/holds?${query.toString()}` as Route, { scroll: false });
  }

  function decide(
    request: HoldRequest,
    path: 'approve' | 'reject' | 'cancel',
    body: unknown,
    done: string,
  ) {
    return decision.send({
      id: request.id,
      name: `요청 ${shortId(request.id)}`,
      path: `/api/retention/requests/${request.id}/${path}`,
      body,
      done,
    });
  }

  // The words follow the request as the page has it now: one read again after a `conflict` can tell why.
  const actionFailure: ResultMessage | null =
    decision.failedCode === 'conflict' && selected && 'status' in selected
      ? failureText(decisionFailureWords(selected.status))
      : decision.failure;

  return (
    <>
      <PageHeader
        title="보존 목록"
        meta={`검토 필요 ${attention.reviewDue}건 · 실행 대기 ${attention.waiting}건`}
      />
      {attention.waiting && view !== 'waiting' ? (
        <Notice tone="warning" role="status">
          승인됐지만 아직 반영되지 않은 요청이 {attention.waiting}건 있습니다.{' '}
          <TextLink href={holdsHref('waiting')}>실행 대기 보기</TextLink>
        </Notice>
      ) : null}
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={decision.resultRef}>
          {message.text}
        </Notice>
      ) : null}
      <div
        className={`grid items-start gap-stack ${count || selected ? 'lg:grid-cols-master-detail' : ''}`}
      >
        <div className="flex min-w-0 flex-col gap-3">
          <StatusFilter
            label="보존 보기"
            items={VIEWS.map((item) => ({
              key: item.view,
              label: item.label,
              href: holdsHref(item.view),
              current: item.view === view,
            }))}
          />
          {count === 0 ? (
            <EmptyState
              icon="vault"
              title={chosen.empty}
              action={
                canHold && view === 'active' ? (
                  <TextLink href="/retention" className="text-body">
                    대상 찾기
                  </TextLink>
                ) : undefined
              }
            />
          ) : (
            <ul aria-label={chosen.label} className="flex flex-col gap-2">
              {holds.map((hold) => (
                <Row
                  key={hold.retentionCaseId}
                  selected={hold.retentionCaseId === selectedId}
                  label={holdReasonText(hold)}
                  badge={
                    <StatusBadge meaning={hold.reviewDue ? 'warning' : 'info'}>
                      {hold.reviewDue ? '검토 필요' : '보존 중'}
                    </StatusBadge>
                  }
                  main={holdTargetText(hold)}
                  caption={holdCaption(hold)}
                  onSelect={() => choose({ hold: hold.retentionCaseId })}
                />
              ))}
              {requests.map((request) => {
                const stage = holdRequestStage(request);
                return (
                  <Row
                    key={request.id}
                    selected={request.id === selectedId}
                    label={holdRequestName(request)}
                    badge={
                      <StatusBadge meaning={HOLD_STAGE_MEANING[stage]}>
                        {HOLD_STAGE_LABELS[stage]}
                      </StatusBadge>
                    }
                    main={requestTargetText(request)}
                    caption={`요청 ${shortId(request.id)} · 요청자 ${accountName(accounts, request.requestedByAccountId)} · ${formatKstShort(request.createdAt)} KST`}
                    onSelect={() => choose({ request: request.id })}
                  />
                );
              })}
            </ul>
          )}
          {nextPage ? (
            <TextLink href={holdsHref(view, { ...nextPage })} className="self-start text-body">
              다음 보기
            </TextLink>
          ) : null}
        </div>
        {selected === null ? (
          count ? (
            <Card id="retention-hold-detail">
              <p className="text-body text-fg-description">왼쪽 목록에서 하나를 고르세요.</p>
            </Card>
          ) : null
        ) : 'hold' in selected ? (
          <HoldDetail
            key={selectedId}
            detail={selected}
            canHold={canHold}
            pending={busy}
            failure={actionFailure}
            failureRef={decision.failureRef}
            renderedAt={renderedAt}
            headingRef={detailRef}
            onRequest={(request) =>
              void decision.send({
                id: selected.hold.retentionCaseId,
                name: `보존 ${shortId(selected.hold.retentionCaseId)}`,
                path: '/api/retention/requests',
                body: request,
                done: '요청을 보냈습니다. 승인되면 바로 반영합니다.',
              })
            }
          />
        ) : (
          <HoldRequestDetail
            key={selectedId}
            request={selected}
            accounts={accounts}
            self={selected.requestedByAccountId === self.id}
            canApprove={canApprove}
            canHold={canHold}
            pending={busy}
            failure={actionFailure}
            failureRef={decision.failureRef}
            headingRef={detailRef}
            onApprove={() =>
              void decide(
                selected,
                'approve',
                { contentDigest: selected.contentDigest },
                '요청을 승인했습니다.',
              )
            }
            onReject={(reason) =>
              void decide(
                selected,
                'reject',
                { contentDigest: selected.contentDigest, reason },
                '요청을 거절했습니다.',
              )
            }
            onCancel={() => void decide(selected, 'cancel', undefined, '요청을 취소했습니다.')}
          />
        )}
      </div>
    </>
  );
}
