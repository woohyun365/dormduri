'use client';

import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import type {
  AccountListResponse,
  PageCursor,
  RetentionDisclosureResponse,
  RetentionRequestRejectReason,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { useSessionEnd, type SessionEnd } from '@/client/session-end';
import { accountName } from '@/ui/account-name';
import { Card } from '@/ui/Card';
import { EmptyState } from '@/ui/EmptyState';
import { formatKstShort, shortId } from '@/ui/format';
import { RETENTION_REASON_LABELS } from '@/ui/labels';
import { useLeaveQuestion } from '@/ui/leave-guard';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { failureText, success, useFailure, type ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { StatusFilter } from '@/ui/StatusFilter';
import { TextLink } from '@/ui/TextLink';
import {
  decisionFailureWords,
  DISCLOSURE_STAGE_LABELS,
  DISCLOSURE_STAGE_MEANING,
  disclosureStage,
  isUnsureOpenFailure,
  openFailureWords,
  targetSummary,
  type DisclosureRequest,
  type UnsureOpenFailure,
} from './disclosure-request';
import { DisclosureRequestDetail } from './DisclosureRequestDetail';
import { DisclosureResult, RemovedDisclosure } from './DisclosureResult';
import { OpenDialog } from './OpenDialog';
import { noteOpened, wasOpened } from './opened-requests';

type Accounts = AccountListResponse['accounts'];
type Status = DisclosureRequest['status'];
/** The answer of the one opening. After the end of the session only the fact of it is left. */
type OpenAnswer = {
  readonly requestId: string;
  readonly openedAt: string;
} & (
  | { readonly disclosure: RetentionDisclosureResponse }
  | { readonly disclosure: null; readonly removedBy: SessionEnd }
);

/** Below 1024px the detail sits under the list (design guide ④): a choice moves there. */
const NARROW = '(width < 64rem)';

const STATUS_FILTERS: readonly { status: Status | null; label: string }[] = [
  { status: 'PENDING', label: '대기' },
  { status: null, label: '전체' },
  { status: 'APPROVED', label: '승인' },
  { status: 'REJECTED', label: '거절' },
  { status: 'CANCELLED', label: '취소' },
  { status: 'EXPIRED', label: '만료' },
];

const LEAVING_RESULT = {
  title: '열람 결과를 닫습니다',
  description:
    '이 화면을 떠나면 열람 결과가 사라지고 다시 볼 수 없습니다. 다시 보려면 새로 요청해야 합니다.',
  leave: '결과를 버리고 떠나기',
};

function requestsHref(status: Status | null, extra: Record<string, string> = {}): string {
  const query = new URLSearchParams({ ...(status ? { status } : {}), ...extra });
  const text = query.toString();
  return text ? `/retention/requests?${text}` : '/retention/requests';
}

function RequestList({
  requests,
  accounts,
  selfAccountId,
  canRequest,
  status,
  nextPage,
  selectedId,
  renderedAt,
  onSelect,
}: {
  readonly requests: readonly DisclosureRequest[];
  readonly accounts: Accounts | null;
  readonly selfAccountId: string;
  readonly canRequest: boolean;
  readonly status: Status | null;
  readonly nextPage: PageCursor | null;
  readonly selectedId: string | null;
  readonly renderedAt: string;
  readonly onSelect: (requestId: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <StatusFilter
        label="요청 상태"
        items={STATUS_FILTERS.map((filter) => ({
          key: filter.label,
          label: filter.label,
          href: requestsHref(filter.status) as Route,
          current: filter.status === status,
        }))}
      />
      {requests.length === 0 ? (
        status ? (
          <EmptyState
            icon="vault"
            title={`${STATUS_FILTERS.find((filter) => filter.status === status)?.label ?? ''} 상태의 요청이 없습니다.`}
            action={
              <TextLink href="/retention/requests" className="text-body">
                전체 요청 보기
              </TextLink>
            }
          />
        ) : (
          <EmptyState
            icon="vault"
            title="열람 요청이 없습니다."
            action={
              canRequest ? (
                <TextLink href="/retention" className="text-body">
                  대상 찾기
                </TextLink>
              ) : undefined
            }
          />
        )
      ) : (
        <ul aria-label="요청 목록" className="flex flex-col gap-2">
          {requests.map((request) => {
            const isSelected = request.id === selectedId;
            const stage = disclosureStage(request, renderedAt);
            return (
              <li key={request.id}>
                <button
                  type="button"
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => onSelect(request.id)}
                  className={`flex w-full flex-col gap-1.5 rounded-card border px-4 py-3 text-left ${
                    isSelected
                      ? 'border-stroke-selected bg-layer-selected'
                      : 'border-stroke-subtle bg-layer-default hover:bg-layer-muted'
                  } focus-ring`}
                >
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="flex flex-wrap items-baseline gap-1.5">
                      <span className="text-label font-semibold text-fg-label">
                        {RETENTION_REASON_LABELS[request.content.reason]}
                      </span>
                      {request.requestedByAccountId === selfAccountId ? (
                        <span className="text-caption text-fg-muted">· 내 요청</span>
                      ) : null}
                    </span>
                    <StatusBadge meaning={DISCLOSURE_STAGE_MEANING[stage]}>
                      {DISCLOSURE_STAGE_LABELS[stage]}
                    </StatusBadge>
                  </span>
                  <span className="text-body font-semibold text-fg-neutral tabular-nums">
                    {targetSummary(request)}
                  </span>
                  <span className="text-caption text-fg-muted tabular-nums">
                    요청 {shortId(request.id)} · 요청자{' '}
                    {accountName(accounts, request.requestedByAccountId)} ·{' '}
                    {formatKstShort(request.createdAt)} KST
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {nextPage ? (
        <TextLink
          href={requestsHref(status, { ...nextPage }) as Route}
          className="self-start text-body"
        >
          다음 요청 보기
        </TextLink>
      ) : null}
    </div>
  );
}

/**
 * 열람 요청 (operator-access OA-R11): requests to open retained data as a master-detail like 게시 요청, with the status
 * filter and the chosen request in the URL query. The approver approves or rejects; the requester cancels, or opens an
 * approved request once within 24 hours. What was opened lives in this component's state only: never in the URL, in
 * storage or in a server component's props, so a reload or another choice loses it and the screen asks before that. For
 * the same reason the page is not read again after an opening: a failed read would replace the screen and the result.
 * The end of the session takes the values away and leaves the rest of the screen.
 */
export function RetentionRequestsScreen({
  requests: readRequests,
  selected: readSelected,
  accounts,
  self,
  canRequest,
  canApprove,
  status,
  nextPage,
  renderedAt,
}: {
  readonly requests: readonly DisclosureRequest[];
  readonly selected: DisclosureRequest | null;
  readonly accounts: Accounts | null;
  readonly self: { readonly id: string; readonly displayName: string };
  readonly canRequest: boolean;
  readonly canApprove: boolean;
  readonly status: Status | null;
  readonly nextPage: PageCursor | null;
  /** The server's time of this page: the stage of an approved request depends on it. */
  readonly renderedAt: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const failure = useFailure();
  const [pending, setPending] = useState(false);
  const [rereading, startReread] = useTransition();
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [failedCode, setFailedCode] = useState<Parameters<typeof failure>[0] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [openFailure, setOpenFailure] = useState<UnsureOpenFailure | null>(null);
  const [held, setAnswer] = useState<OpenAnswer | null>(null);
  const sessionEnd = useSessionEnd();
  // Once removed, the values are out of the state: later activity does not bring them back.
  if (held?.disclosure && sessionEnd) {
    const { requestId, openedAt } = held;
    setAnswer({ requestId, openedAt, disclosure: null, removedBy: sessionEnd });
  }
  // An answer that comes after the operator left for another request is not shown beside that one.
  const answer = held && held.requestId === readSelected?.id ? held : null;
  const disclosure = sessionEnd ? null : (answer?.disclosure ?? null);
  // After an action the action area stays closed until the page reads the request again.
  const [actedRead, setActedRead] = useState<string | null>(null);

  // An opened request shows as opened from the answer, also when it came after another choice.
  const opened = (request: DisclosureRequest): DisclosureRequest =>
    held?.requestId === request.id ? { ...request, consumedAt: held.openedAt } : request;
  const requests = readRequests.map(opened);
  const selected = readSelected && opened(readSelected);
  const selectedKey = selected?.id ?? null;
  const [shownKey, setShownKey] = useState(selectedKey);
  if (shownKey !== selectedKey) {
    setShownKey(selectedKey);
    setFailedCode(null);
    setOpenFailure(null);
    setConfirming(false);
    setAnswer(null);
  }
  const [shownStatus, setShownStatus] = useState(status);
  if (shownStatus !== status) {
    setShownStatus(status);
    setMessage(null);
  }

  // The browser's back can bring this page back as it was before an opening: it is read again, unless a result is up or
  // was taken away. An ended session would turn the page read again into the login page.
  const old =
    !answer &&
    !sessionEnd &&
    [selected, ...requests].some(
      (request) => request && !request.consumedAt && wasOpened(request.id),
    );
  useEffect(() => {
    if (old) router.refresh();
  }, [old, router]);

  // An opening on its way counts too: its answer comes once.
  const leave = useLeaveQuestion(disclosure !== null || (confirming && pending), LEAVING_RESULT);
  const resultRef = useRef<HTMLDivElement>(null);
  const focusResult = useRef(false);
  useEffect(() => {
    if (!message || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [message]);
  const disclosureRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (disclosure) disclosureRef.current?.focus();
  }, [disclosure]);
  const removedBy = answer && !answer.disclosure ? answer.removedBy : null;
  const removedRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    // The focus went with the result; one the operator holds elsewhere stays there.
    if (removedBy && document.activeElement === document.body) removedRef.current?.focus();
  }, [removedBy]);
  const shownRequest = useRef(selectedKey);
  useEffect(() => {
    shownRequest.current = selectedKey;
  }, [selectedKey]);
  const toDetail = useRef(false);
  const detailRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!toDetail.current) return;
    toDetail.current = false;
    if (window.matchMedia?.(NARROW).matches) detailRef.current?.focus();
  }, [selectedKey]);

  const read = (request: DisclosureRequest) =>
    `${request.id}:${request.status}:${request.consumedAt ?? ''}`;
  const pendingCount = requests.filter((request) => request.status === 'PENDING').length;

  // The request acted on stays chosen (design guide ④, no auto next), even when the filter no longer lists it.
  // One left for another request does not pull the operator back.
  function readAgain(requestId: string) {
    startReread(() => {
      if (shownRequest.current !== requestId || searchParams.get('request') === requestId) {
        router.refresh();
      } else {
        router.replace(requestsHref(status, { request: requestId }) as Route, { scroll: false });
      }
    });
  }

  function start() {
    setPending(true);
    setMessage(null);
    setFailedCode(null);
    setOpenFailure(null);
  }

  /** Says a failure beside its request, or over the screen with the request's id when another one was chosen since. */
  function fail(request: DisclosureRequest, code: Parameters<typeof failure>[0], what: string) {
    if (shownRequest.current === request.id) {
      setFailedCode(code);
      return;
    }
    const said = failure(code);
    setMessage({ ...said, text: `요청 ${shortId(request.id)}을(를) ${what} ${said.text}` });
  }

  async function act(
    request: DisclosureRequest,
    path: 'approve' | 'reject' | 'cancel',
    body: { contentDigest: string; reason?: RetentionRequestRejectReason } | undefined,
    done: string,
  ) {
    start();
    const result = await withReauthentication(() =>
      postBff(`/api/retention/requests/${request.id}/${path}`, body),
    );
    setPending(false);
    if (!result.ok) {
      fail(request, result.code, '처리하지 못했습니다.');
      if (result.code === 'conflict') readAgain(request.id);
      return;
    }
    setActedRead(read(request));
    focusResult.current = true;
    setMessage(success(done));
    readAgain(request.id);
  }

  async function open(request: DisclosureRequest) {
    start();
    const result = await withReauthentication(() =>
      postBff<RetentionDisclosureResponse>(`/api/retention/requests/${request.id}/open`),
    );
    setPending(false);
    if (!result.ok && !isUnsureOpenFailure(result.code)) {
      // Nothing was opened and the reason is known (a cancelled passkey): the dialog says so.
      fail(request, result.code, '열지 못했습니다.');
      return;
    }
    const shown = shownRequest.current === request.id;
    if (shown) setConfirming(false);
    if (result.ok) {
      noteOpened(request.id);
      const { requestId, openedAt } = result.data;
      setAnswer({ requestId, openedAt, disclosure: result.data });
      return;
    }
    if (shown) setOpenFailure(result.code as UnsureOpenFailure);
    else {
      setMessage(
        failureText(
          `요청 ${shortId(request.id)}을(를) 열지 못했습니다. 그 요청을 골라 상태를 확인하세요.`,
        ),
      );
    }
    readAgain(request.id);
  }

  function select(requestId: string) {
    if (requestId === selectedKey) return;
    toDetail.current = true;
    const href = requestsHref(status, { request: requestId });
    if (disclosure) leave.ask(href);
    else router.push(href as Route, { scroll: false });
  }

  // The words follow the request as the page has it now: one read again after a `conflict` can tell why.
  const actionFailure: ResultMessage | null =
    failedCode === 'conflict' && selected
      ? failureText(decisionFailureWords(selected.status))
      : failedCode && failure(failedCode);

  const stage = selected ? disclosureStage(selected, renderedAt) : null;
  const openResult: ResultMessage | null =
    openFailure && stage
      ? rereading
        ? {
            tone: 'info',
            role: 'status',
            text: '열지 못했습니다. 요청 상태를 다시 확인하고 있습니다.',
          }
        : failureText(openFailureWords(openFailure, stage))
      : null;

  return (
    <>
      <PageHeader title="열람 요청" meta={`이 목록의 대기 ${pendingCount}건`} />
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}
        </Notice>
      ) : null}
      <div
        className={`grid items-start gap-stack ${requests.length || selected ? 'lg:grid-cols-master-detail' : ''}`}
      >
        <RequestList
          requests={requests}
          accounts={accounts}
          selfAccountId={self.id}
          canRequest={canRequest}
          status={status}
          nextPage={nextPage}
          selectedId={selectedKey}
          renderedAt={renderedAt}
          onSelect={select}
        />
        {selected && stage ? (
          <div className="flex min-w-0 flex-col gap-stack">
            {disclosure ? (
              <DisclosureResult
                disclosure={disclosure}
                openedBy={self.displayName}
                headingRef={disclosureRef}
              />
            ) : null}
            {removedBy ? <RemovedDisclosure end={removedBy} headingRef={removedRef} /> : null}
            <DisclosureRequestDetail
              key={selected.id}
              headingRef={detailRef}
              request={selected}
              stage={stage}
              accounts={accounts}
              self={selected.requestedByAccountId === self.id}
              canApprove={canApprove}
              canRequest={canRequest}
              pending={pending || rereading || actedRead === read(selected)}
              sessionOver={sessionEnd !== null}
              failure={openResult ?? (confirming ? null : actionFailure)}
              onApprove={() =>
                void act(
                  selected,
                  'approve',
                  // The approver sends the digest of what this screen showed.
                  { contentDigest: selected.contentDigest },
                  '요청을 승인했습니다.',
                )
              }
              onReject={(reason) =>
                void act(
                  selected,
                  'reject',
                  { contentDigest: selected.contentDigest, reason },
                  '요청을 거절했습니다.',
                )
              }
              onCancel={() => void act(selected, 'cancel', undefined, '요청을 취소했습니다.')}
              onOpen={() => {
                setFailedCode(null);
                setOpenFailure(null);
                setConfirming(true);
              }}
            />
          </div>
        ) : requests.length ? (
          <Card id="retention-request-detail">
            <p className="text-body text-fg-description">왼쪽 목록에서 요청을 고르세요.</p>
          </Card>
        ) : null}
      </div>
      {confirming && selected ? (
        <OpenDialog
          request={selected}
          pending={pending}
          sessionOver={sessionEnd !== null}
          failure={actionFailure}
          onOpen={() => void open(selected)}
          onClose={() => {
            setConfirming(false);
            setFailedCode(null);
          }}
        />
      ) : null}
      {leave.dialog}
    </>
  );
}
