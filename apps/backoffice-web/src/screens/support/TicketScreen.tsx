'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import {
  MEASURE_APPEAL_CATEGORIES,
  type BackofficeSupportTicketCommandResponse,
  type BackofficeSupportTicketReplyRequest,
  type BackofficeSupportTicketResolveRequest,
  type RestrictedWithdrawalRequest,
  type RestrictedWithdrawalState,
} from '@repo/shared/backoffice';
import {
  SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
  SUPPORT_TICKET_AUTO_CLOSE_DAYS,
} from '@repo/shared/support';
import { postBff, readBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import {
  RestrictedWithdrawalDialog,
  WITHDRAWAL_REQUESTED,
} from '@/screens/measures/RestrictedWithdrawalDialog';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { SelectField, TextAreaField } from '@/ui/fields';
import { formatKstDetail } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { SUPPORT_APPEAL_LABELS, SUPPORT_CATEGORY_LABELS, SUPPORT_STATUS_LABELS } from '@/ui/labels';
import { useLeaveGuard } from '@/ui/leave-guard';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import { PageHeader } from '@/ui/PageHeader';
import { RefreshButton } from '@/ui/RefreshButton';
import {
  failureText,
  READ_FAILED,
  success,
  useFailure,
  type ResultMessage,
} from '@/ui/result-message';
import { StatusBadge, SUPPORT_STATUS_MEANING } from '@/ui/status';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import { messageElementId, MessageThread } from './MessageThread';
import {
  noteOwnTicketChange,
  noteTicketChange,
  seenAtOwnTicketChange,
  ticketIsOld,
} from './ticket-changes';
import {
  isNewer,
  pendingChange,
  shownTicket,
  type TicketChange,
  type TicketDetail,
  type TicketMessage,
} from './ticket-view';
import { useTicketWatch } from './useTicketWatch';

type NextStatus = NonNullable<BackofficeSupportTicketReplyRequest['status']>;
type ResolveStatus = NonNullable<BackofficeSupportTicketResolveRequest['status']>;
/** What goes out over the inquiry: the last path of its request, or the withdrawal the member asks for in it. */
type Act = 'replies' | 'resolve' | 'withdrawal';

const NEXT_STATUS: Record<NextStatus, { readonly option: string; readonly effect: string }> = {
  WAITING_USER: {
    option: '회원 답 기다림',
    effect: `회원이 이어서 쓸 수 있습니다. ${SUPPORT_TICKET_AUTO_CLOSE_DAYS}일 동안 글이 없으면 저절로 닫힙니다.`,
  },
  RESOLVED: {
    option: '해결',
    effect: `회원이 다시 쓰면 열립니다. ${SUPPORT_TICKET_AUTO_CLOSE_DAYS}일 동안 글이 없으면 저절로 닫힙니다.`,
  },
  CLOSED: { option: '닫힘', effect: '닫으면 다시 열 수 없습니다.' },
};

/** An appeal that waits for the member is not closed by itself (support-communication.md SC-R2). */
const APPEAL_WAITING_EFFECT = '회원이 이어서 쓸 수 있습니다.';

const DONE: Record<NextStatus, string> = {
  WAITING_USER: '답변을 보냈습니다. 회원의 답을 기다립니다.',
  RESOLVED: '답변을 보내고 해결로 바꿨습니다.',
  CLOSED: '답변을 보내고 문의를 닫았습니다.',
};
const DONE_WITHOUT_REPLY: Record<ResolveStatus, string> = {
  RESOLVED: '문의를 해결로 바꿨습니다.',
  CLOSED: '문의를 닫았습니다.',
};
/** The API does not say who moved the ticket, so the words name neither the member nor an operator. */
const CHANGED_SINCE = {
  replies: '문의에 새 내용이 있어 보내지 않았습니다. 바뀐 내용을 확인하세요.',
  resolve: '문의에 새 내용이 있어 처리하지 않았습니다. 바뀐 내용을 확인하세요.',
  withdrawal: '문의에 새 내용이 있어 실행하지 않았습니다. 바뀐 내용을 확인하세요.',
};
const CHANGED_BUT_UNREAD = {
  replies: '문의에 새 내용이 있어 보내지 않았습니다. 새 내용을 읽지 못했으니 새로고침을 누르세요.',
  resolve:
    '문의에 새 내용이 있어 처리하지 않았습니다. 새 내용을 읽지 못했으니 새로고침을 누르세요.',
  withdrawal: '실행하지 않았습니다. 문의를 다시 읽지 못했으니 새로고침을 누르세요.',
};
/** The inquiry is as the operator read it, so the refusal is about the member. */
const WITHDRAWAL_REFUSED =
  '실행하지 않았습니다. 이미 실행했거나 이용 제한이 풀렸습니다. 회원의 제재 이력을 확인하세요.';
const WATCH_FAILING = '새 글을 확인하지 못하고 있습니다. 새로고침을 누르세요.';

/** A change the screen drew on its own and the operator did not go to yet. */
interface Unseen {
  readonly posts: number;
  /** The first new message; none when only the state changed. */
  readonly first: string | null;
  /** All of it came before an answer was begun, so an answer begun now is written under it. */
  readonly beforeAnswer: boolean;
}

const changeText = (posts: number) =>
  posts > 0 ? `새 글이 ${posts}건 있습니다.` : '문의 상태가 바뀌었습니다.';

const UNSENT = {
  title: '보내지 않은 답변',
  description: '쓰던 답변이 있습니다. 이 화면을 떠나면 그 답변은 사라집니다.',
  leave: '보내지 않고 떠나기',
  // Not `닫기`: on this screen that word closes the inquiry.
  stay: '계속 쓰기',
};

/**
 * One inquiry: its text, what came after it and the answer (design guide ④). Reading it is recorded as a view, so after an answer the
 * screen draws the API's response instead of reading again (README §10). While it is open it asks whether the ticket moved
 * and draws what is new by itself; nothing goes out over that before the operator was told (support-communication.md
 * SC-R2). Every request names the state the operator saw, and the API refuses one that names an older state.
 */
export function TicketScreen({
  detail,
  canReply,
  canDecideAppeal,
  canRunWithdrawal = false,
  operatorName,
}: {
  readonly detail: TicketDetail;
  readonly canReply: boolean;
  /** An appeal against a measure ends on its own screen, which asks for this. */
  readonly canDecideAppeal: boolean;
  /** Runs the withdrawal a restricted member asks for in the inquiry (incident-enforcement.md IE-R8). */
  readonly canRunWithdrawal?: boolean;
  readonly operatorName: string;
}) {
  const router = useRouter();
  const failure = useFailure();
  const [change, setChange] = useState<TicketChange | null>(null);
  // The last read: the page's own, then each newer one `take` let in.
  const [read, setRead] = useState(detail);
  const [body, setBody] = useState('');
  const [nextStatus, setNextStatus] = useState<NextStatus>('WAITING_USER');
  // Nothing goes out over a ticket that is being read again.
  const [busy, setBusy] = useState<'sending' | 'reading' | null>(null);
  const pending = busy !== null;
  const [readFailed, setReadFailed] = useState(false);
  const [fresh, setFresh] = useState<readonly string[]>([]);
  const [unseen, setUnseen] = useState<Unseen | null>(null);
  // Numbered, so the same words are read out again.
  const [told, setTold] = useState({ turn: 0, text: '' });
  const [message, setMessage] = useState<ResultMessage | null>(null);
  /** The card that says the message: the answer's, or the withdrawal's. */
  const [messageOf, setMessageOf] = useState<Act>('replies');
  const [closing, setClosing] = useState<Exclude<Act, 'withdrawal'> | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawalRun, setWithdrawalRun] = useState(false);
  const [closingFailure, setClosingFailure] = useState<ResultMessage | null>(null);
  // An answer empties or removes its own form: focus goes to the result (design guide ④).
  const resultRef = useRef<HTMLDivElement>(null);
  const focusResult = useRef(false);
  useEffect(() => {
    if (!message || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [message]);

  // The browser's back can bring this page back as it was before an answer: it is read again, as any opening is. An
  // answer sent from here changes neither value, so it reads nothing.
  const { id: ticketId, statusChangedAt: readAt } = detail.ticket;
  useEffect(() => {
    if (ticketIsOld(ticketId, readAt)) router.refresh();
  }, [ticketId, readAt, router]);

  const { ticket, messages } = shownTicket(read, change);
  // The first message is the inquiry itself (support-communication.md SC-R8).
  const [inquiry, ...later] = messages;
  const closed = ticket.status === 'CLOSED';
  const typed = body.trim();
  const answerable = canReply && !closed;
  const decidedApart = MEASURE_APPEAL_CATEGORIES.some((kind) => kind === ticket.appealCategory);
  const saysWithdrawal = messageOf === 'withdrawal' && message !== null;
  const withdrawable =
    canRunWithdrawal &&
    !withdrawalRun &&
    ticket.relatedEntityId === SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID &&
    !closed &&
    ticket.status !== 'RESOLVED';
  const leaveDialog = useLeaveGuard(canReply && typed !== '', UNSENT);

  // A message drawn above the answer that is being written leaves it where it was on the screen.
  const answerTop = useRef<number | null>(null);
  const answerBox = () => document.getElementById('ticket-reply');
  useLayoutEffect(() => {
    if (answerTop.current === null) return;
    const moved = (answerBox()?.getBoundingClientRect().top ?? 0) - answerTop.current;
    answerTop.current = null;
    if (moved !== 0) window.scrollBy({ top: moved, behavior: 'instant' });
  }, [read]);

  const watch = useTicketWatch({
    ticketId,
    shownAt: ticket.statusChangedAt,
    paused: pending || closing !== null || withdrawing || closed,
    onNewer: (newer) => take(newer, 'by itself'),
  });

  /**
   * Draws a read when it is newer than the screen. What the operator asked for counts as seen, but not over a message
   * that came on its own before and that nobody went to.
   */
  function take(newer: TicketDetail, how: 'asked' | 'by itself'): boolean {
    if (!isNewer(newer.ticket.statusChangedAt, ticket.statusChangedAt)) return false;
    // Messages are only ever added, and the ones sent from here have other ids until they are read. A page from before an
    // answer also brings back that answer and what it was written over.
    const posts = newer.messages
      .slice(messages.length)
      .filter(({ createdAt }) => !seenAtOwnTicketChange(ticketId, createdAt));
    const box = answerBox();
    if (box && box === document.activeElement) answerTop.current = box.getBoundingClientRect().top;
    noteTicketChange(ticketId, newer.ticket.statusChangedAt);
    setRead(newer);
    if (seenAtOwnTicketChange(ticketId, newer.ticket.statusChangedAt)) return true;
    setFresh([...fresh, ...posts.map(({ id }) => id)]);
    const waiting = (unseen?.posts ?? 0) + posts.length;
    setUnseen(
      how === 'asked' && !unseen
        ? null
        : {
            posts: waiting,
            first: unseen?.first ?? posts[0]?.id ?? null,
            beforeAnswer: typed === '' && (unseen?.beforeAnswer ?? true),
          },
    );
    tell(changeText(how === 'asked' ? waiting : posts.length));
    return true;
  }

  function tell(text: string) {
    setTold(({ turn }) => ({ turn: turn + 1, text }));
  }

  // The page was read again under the screen: what it brings goes the same way as what the watch finds.
  const pageRead = useEffectEvent((page: TicketDetail) => take(page, 'by itself'));
  useEffect(() => {
    pageRead(detail);
  }, [detail]);

  // The page can bring something newer while a request is on its way, so its answer meets the screen as it is by then.
  const latest = useRef({ take, unseen });
  useLayoutEffect(() => {
    latest.current = { take, unseen };
  });

  /** Reads the ticket again for the operator, in place: one that fails leaves the screen and the answer as they are. */
  async function readAgain(): Promise<'newer' | 'same' | 'failed'> {
    setBusy('reading');
    setReadFailed(false);
    const result = await readBff<TicketDetail>(`/api/support/tickets/${ticketId}/read`);
    setBusy(null);
    if (!result.ok) return 'failed';
    watch.restart();
    return latest.current.take(result.data, 'asked') ? 'newer' : 'same';
  }

  async function refresh() {
    const outcome = await readAgain();
    const waiting = latest.current.unseen;
    if (outcome === 'same') tell(waiting ? changeText(waiting.posts) : '새 글이 없습니다.');
    setReadFailed(outcome === 'failed');
  }

  function goToNew() {
    const target = unseen?.first ? messageElementId(unseen.first) : 'ticket-status';
    setUnseen(null);
    document.getElementById(target)?.focus();
  }

  /** Over a change the operator did not go to, a press only says so, and the next one goes on. */
  function heldBack(act: Act): boolean {
    if (!unseen) return false;
    setUnseen(null);
    setClosing(null);
    setWithdrawing(false);
    focusResult.current = true;
    setMessageOf(act);
    setMessage(failureText(CHANGED_SINCE[act]));
    return true;
  }

  function begin(path: Exclude<Act, 'withdrawal'>, status: NextStatus) {
    if (heldBack(path)) return;
    if (status === 'CLOSED') {
      setClosingFailure(null);
      setClosing(path);
    } else {
      void send(path, status);
    }
  }

  async function send(path: Exclude<Act, 'withdrawal'>, status: NextStatus) {
    // The page can also be read again under an open confirmation.
    if (pending || heldBack(path)) return;
    setBusy('sending');
    setMessageOf(path);
    setMessage(null);
    setClosingFailure(null);
    const seen = { status, expectedStatusChangedAt: ticket.statusChangedAt };
    const result = await postBff<BackofficeSupportTicketCommandResponse>(
      `/api/support/tickets/${ticket.id}/${path}`,
      path === 'replies' ? { ...seen, body: typed } : seen,
    );
    if (!result.ok && result.code !== 'conflict') {
      setBusy(null);
      // A failure stays where the operator can try again: in the confirmation when that is what sent it.
      if (closing) setClosingFailure(failure(result.code));
      else setMessage(failure(result.code));
      return;
    }
    setClosing(null);
    focusResult.current = true;
    if (!result.ok) {
      setMessage(failureText(CHANGED_SINCE[path]));
      // This says so already: what the read brings is not held back again.
      setUnseen(null);
      if ((await readAgain()) === 'failed') setMessage(failureText(CHANGED_BUT_UNREAD[path]));
      return;
    }
    setBusy(null);
    setFresh([]);
    setUnseen(null);
    const { status: moved, closedAt, statusChangedAt } = result.data;
    noteOwnTicketChange(ticket.id, statusChangedAt);
    const sent = pendingChange(read, change)?.sent ?? [];
    const reply: TicketMessage[] =
      path === 'replies'
        ? [
            {
              id: `sent-${statusChangedAt}`,
              senderType: 'OPERATOR',
              operatorDisplayName: operatorName,
              body: typed,
              createdAt: statusChangedAt,
            },
          ]
        : [];
    setChange({ state: { status: moved, closedAt, statusChangedAt }, sent: [...sent, ...reply] });
    if (path === 'replies') {
      setBody('');
      setNextStatus('WAITING_USER');
    }
    setMessage(
      success(path === 'replies' ? DONE[status] : DONE_WITHOUT_REPLY[status as ResolveStatus]),
    );
  }

  /** Runs the withdrawal over the inquiry as it was read: one the member wrote to since, or took back, is refused. */
  async function runWithdrawal(reason: string) {
    if (pending || heldBack('withdrawal')) return;
    setBusy('sending');
    setMessageOf('withdrawal');
    setMessage(null);
    setClosingFailure(null);
    const request: RestrictedWithdrawalRequest = {
      ticketId: ticket.id,
      expectedStatusChangedAt: ticket.statusChangedAt,
      reason,
    };
    const result = await withReauthentication(() =>
      postBff<RestrictedWithdrawalState>(
        `/api/users/${ticket.requesterUserId}/restricted-withdrawal`,
        request,
      ),
    );
    if (!result.ok && result.code !== 'conflict') {
      setBusy(null);
      setClosingFailure(failure(result.code));
      return;
    }
    setWithdrawing(false);
    if (!result.ok) {
      setUnseen(null);
      const outcome = await readAgain();
      focusResult.current = true;
      setMessage(
        failureText(
          outcome === 'newer'
            ? CHANGED_SINCE.withdrawal
            : outcome === 'failed'
              ? CHANGED_BUT_UNREAD.withdrawal
              : WITHDRAWAL_REFUSED,
        ),
      );
      return;
    }
    setBusy(null);
    // The run moved the inquiry to its own time and left its status.
    const { requestedAt } = result.data;
    noteOwnTicketChange(ticket.id, requestedAt);
    setChange({
      state: { status: ticket.status, closedAt: ticket.closedAt, statusChangedAt: requestedAt },
      sent: pendingChange(read, change)?.sent ?? [],
    });
    setWithdrawalRun(true);
    focusResult.current = true;
    setMessage(success(WITHDRAWAL_REQUESTED));
  }

  const headNote = readFailed ? READ_FAILED : watch.failing ? WATCH_FAILING : null;
  const facts: readonly (readonly [string, string])[] = [
    ['분류', SUPPORT_CATEGORY_LABELS[ticket.category]],
    ...(ticket.appealCategory
      ? [['이의 종류', SUPPORT_APPEAL_LABELS[ticket.appealCategory]] as const]
      : []),
  ];
  const times: readonly (readonly [string, string])[] = [
    ['받은 때', ticket.createdAt],
    ...(ticket.privacyRequestDueAt ? [['처리 기한', ticket.privacyRequestDueAt] as const] : []),
    ...(ticket.closedAt ? [['처리를 끝낸 때', ticket.closedAt] as const] : []),
  ];
  const ids: readonly (readonly [string, string])[] = [
    ...(ticket.relatedEntityId ? [['연결 대상 id', ticket.relatedEntityId] as const] : []),
    ['회원 id', ticket.requesterUserId],
    ['문의 id', ticket.id],
  ];

  return (
    <>
      <PageHeader
        title="문의"
        meta={headNote ? <span aria-hidden="true">{headNote}</span> : null}
        actions={
          <>
            {closed ? null : (
              <RefreshButton
                reading={busy === 'reading'}
                disabled={pending}
                onClick={() => void refresh()}
              />
            )}
            <TextLink href="/support" className="text-body">
              답할 문의 보기
            </TextLink>
          </>
        }
      />
      {/* On the page from the start, so a screen reader reads out what comes into them. */}
      <p role="status" className="sr-only">
        {headNote}
      </p>
      <p role="status" className="sr-only">
        <span key={told.turn}>{told.text}</span>
      </p>
      <Card
        id="ticket"
        title={ticket.subject}
        action={
          <div id="ticket-status" tabIndex={-1} className="focus-ring">
            <StatusBadge meaning={SUPPORT_STATUS_MEANING[ticket.status]}>
              {SUPPORT_STATUS_LABELS[ticket.status]}
            </StatusBadge>
          </div>
        }
      >
        {inquiry ? (
          <div
            role="group"
            aria-label="문의 본문"
            className="rounded-card border border-stroke-subtle px-4 py-3 text-body whitespace-pre-wrap text-fg-neutral wrap-anywhere"
          >
            {inquiry.body}
          </div>
        ) : null}
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-fg-muted">
          {facts.map(([label, value]) => (
            <Fact key={label} label={label}>
              {value}
            </Fact>
          ))}
          {times.map(([label, value]) => (
            <Fact key={label} label={label}>
              <TimeText text={formatKstDetail(value)} />
            </Fact>
          ))}
          {ids.map(([label, value]) => (
            <Fact key={label} label={label}>
              {value}
            </Fact>
          ))}
        </dl>
      </Card>
      {later.length > 0 ? (
        <MessageThread
          messages={later}
          title="답변과 추가 문의"
          memberName="회원 추가 문의"
          fresh={fresh}
        />
      ) : null}
      {canReply ? (
        <Card id="ticket-answer" title="답변">
          {message && !saysWithdrawal ? (
            <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
              {message.text}
            </Notice>
          ) : null}
          {answerable && unseen ? (
            <button
              type="button"
              onClick={goToNew}
              className="flex w-full items-center justify-between gap-3 rounded-card border border-stroke-info bg-info-weak px-4 py-3 text-left text-body font-semibold text-fg-info focus-ring"
            >
              {unseen.posts > 0 ? `새 글 ${unseen.posts}건 보기` : '바뀐 상태 보기'}
              <Icon name="arrow" className="size-4 -rotate-90" />
            </button>
          ) : null}
          {closed ? (
            <p className="text-body text-fg-description">
              닫힌 문의입니다. 답하거나 다시 열 수 없습니다.
            </p>
          ) : null}
          {decidedApart && !closed ? (
            <p className="text-body text-fg-description">
              결정은 이의 화면에서 합니다. 회원에게 더 물을 때만 답변을 보내세요.{' '}
              {canDecideAppeal ? (
                <TextLink href={`/appeals/${ticket.id}` as Route}>이의 화면 열기</TextLink>
              ) : null}
            </p>
          ) : null}
          {answerable || typed !== '' ? (
            <TextAreaField
              id="ticket-reply"
              label={closed ? '보내지 않은 답변' : '회원에게 보낼 답변'}
              hint={closed ? undefined : '다른 회원의 개인정보와 내부 판단은 쓰지 마세요.'}
              rows={8}
              maxLength={4_000}
              readOnly={closed || pending}
              value={body}
              onChange={(event) => {
                if (typed === '' && unseen?.beforeAnswer) setUnseen(null);
                setBody(event.target.value);
              }}
            />
          ) : null}
          {answerable ? (
            <>
              {decidedApart ? null : (
                <div className="flex flex-col gap-1.5">
                  <SelectField
                    id="ticket-next-status"
                    label="보낸 뒤 상태"
                    value={nextStatus}
                    disabled={pending}
                    aria-describedby="ticket-next-status-effect"
                    onChange={(event) => setNextStatus(event.target.value as NextStatus)}
                  >
                    {Object.entries(NEXT_STATUS).map(([status, { option }]) => (
                      <option key={status} value={status}>
                        {option}
                      </option>
                    ))}
                  </SelectField>
                  <p id="ticket-next-status-effect" className="text-caption text-fg-muted">
                    {ticket.category === 'APPEAL' && nextStatus === 'WAITING_USER'
                      ? APPEAL_WAITING_EFFECT
                      : NEXT_STATUS[nextStatus].effect}
                  </p>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  disabled={pending || typed === ''}
                  onClick={() => begin('replies', nextStatus)}
                >
                  답변 보내기
                </Button>
                {decidedApart ? null : (
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {ticket.status === 'RESOLVED' ? null : (
                      <Button
                        tone="secondary"
                        disabled={pending || typed !== ''}
                        onClick={() => begin('resolve', 'RESOLVED')}
                      >
                        답변 없이 해결
                      </Button>
                    )}
                    <Button
                      tone="danger"
                      disabled={pending || typed !== ''}
                      onClick={() => begin('resolve', 'CLOSED')}
                    >
                      답변 없이 닫기
                    </Button>
                  </div>
                )}
              </div>
              {typed !== '' && !decidedApart ? (
                <p className="text-caption text-fg-muted">
                  쓰던 답변이 있어 답변 없이 해결하거나 닫을 수 없습니다.
                </p>
              ) : null}
            </>
          ) : null}
        </Card>
      ) : null}
      {withdrawable || saysWithdrawal ? (
        <Card id="ticket-withdrawal" title="회원 탈퇴 실행">
          {saysWithdrawal ? (
            <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
              {message.text}
            </Notice>
          ) : null}
          {withdrawable ? (
            <Button
              tone="danger"
              className="self-start"
              disabled={pending}
              onClick={() => {
                if (heldBack('withdrawal')) return;
                setClosingFailure(null);
                setWithdrawing(true);
              }}
            >
              탈퇴 실행하기
            </Button>
          ) : null}
        </Card>
      ) : null}
      {withdrawing ? (
        <RestrictedWithdrawalDialog
          by="inquiry"
          pending={pending}
          failure={closingFailure}
          onConfirm={(reason) => void runWithdrawal(reason)}
          onClose={() => setWithdrawing(false)}
        />
      ) : null}
      {closing ? (
        <Overlay
          id="ticket-close-confirm"
          variant="confirm"
          title="문의 닫기"
          description={
            closing === 'replies'
              ? '답변을 보내고 문의를 닫습니다. 닫으면 다시 열 수 없습니다.'
              : '답변 없이 문의를 닫습니다. 회원에게는 문의 처리가 끝났다는 알림만 갑니다. 닫으면 다시 열 수 없습니다.'
          }
          dismissLabel="취소"
          busy={pending}
          onClose={() => setClosing(null)}
          footer={
            <Button
              tone="danger-solid"
              disabled={pending}
              onClick={() => void send(closing, 'CLOSED')}
            >
              {closing === 'replies' ? '보내고 닫기' : '문의 닫기'}
            </Button>
          }
        >
          {closingFailure ? (
            <Notice tone={closingFailure.tone} role={closingFailure.role}>
              {closingFailure.text}
            </Notice>
          ) : null}
        </Overlay>
      ) : null}
      {leaveDialog}
    </>
  );
}

function Fact({ label, children }: { readonly label: string; readonly children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 gap-1">
      <dt className="shrink-0">{label}</dt>
      <dd className="min-w-0 tabular-nums wrap-anywhere">{children}</dd>
    </div>
  );
}
