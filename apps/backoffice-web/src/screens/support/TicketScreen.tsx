'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import {
  MEASURE_APPEAL_CATEGORIES,
  type BackofficeSupportTicketCommandResponse,
  type BackofficeSupportTicketReplyRequest,
  type BackofficeSupportTicketResolveRequest,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { SelectField, TextAreaField } from '@/ui/fields';
import { formatKstDetail } from '@/ui/format';
import { SUPPORT_APPEAL_LABELS, SUPPORT_CATEGORY_LABELS, SUPPORT_STATUS_LABELS } from '@/ui/labels';
import { useLeaveGuard } from '@/ui/leave-guard';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import { PageHeader } from '@/ui/PageHeader';
import { failureText, success, useFailure, type ResultMessage } from '@/ui/result-message';
import { StatusBadge, SUPPORT_STATUS_MEANING } from '@/ui/status';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import { MessageThread } from './MessageThread';
import { noteTicketChange, ticketIsOld } from './ticket-changes';
import {
  pendingChange,
  shownTicket,
  type TicketChange,
  type TicketDetail,
  type TicketMessage,
} from './ticket-view';
import { dropKeptReply, keepReply, keptReply } from './unsent-reply';

type NextStatus = NonNullable<BackofficeSupportTicketReplyRequest['status']>;
type ResolveStatus = NonNullable<BackofficeSupportTicketResolveRequest['status']>;

const NEXT_STATUS: Record<NextStatus, { readonly option: string; readonly effect: string }> = {
  WAITING_USER: {
    option: '회원 답 기다림',
    effect: '회원이 이어서 쓸 수 있습니다. 14일 동안 글이 없으면 저절로 닫힙니다.',
  },
  RESOLVED: {
    option: '해결',
    effect: '회원이 다시 쓰면 열립니다. 14일 동안 글이 없으면 저절로 닫힙니다.',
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
};

const UNSENT = {
  title: '보내지 않은 답변',
  description: '쓰던 답변이 있습니다. 이 화면을 떠나면 그 답변은 사라집니다.',
  leave: '보내지 않고 떠나기',
  // Not `닫기`: on this screen that word closes the inquiry.
  stay: '계속 쓰기',
};

/**
 * One inquiry: its text, what came after it and the answer (design guide ④). Reading it is recorded as a view, so after an answer the
 * screen draws the API's response instead of reading again (README §10). Every request names the state the operator saw;
 * when the member or another operator moved the ticket since, the API refuses it, and only then is the ticket read again.
 */
export function TicketScreen({
  detail,
  canReply,
  canDecideAppeal,
  operatorName,
}: {
  readonly detail: TicketDetail;
  readonly canReply: boolean;
  /** An appeal against a measure ends on its own screen, which asks for this. */
  readonly canDecideAppeal: boolean;
  readonly operatorName: string;
}) {
  const router = useRouter();
  const failure = useFailure();
  const [change, setChange] = useState<TicketChange | null>(null);
  const [body, setBody] = useState(() => keptReply(detail.ticket.id));
  const [nextStatus, setNextStatus] = useState<NextStatus>('WAITING_USER');
  const [sending, setSending] = useState(false);
  // After a refusal the ticket on the screen is the old one until the read answers; nothing goes out over it.
  const [rereading, startRereading] = useTransition();
  const pending = sending || rereading;
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [closing, setClosing] = useState<'replies' | 'resolve' | null>(null);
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
  // This screen holds the reply again: it opened with it, or stayed until the read answered. A read that failed took
  // the screen away before this, so the reply waits for the next one.
  useEffect(() => {
    if (!rereading) dropKeptReply();
  }, [rereading, ticketId]);

  const { ticket, messages } = shownTicket(detail, change);
  // The first message is the inquiry itself (support-communication.md SC-R8).
  const [inquiry, ...later] = messages;
  const closed = ticket.status === 'CLOSED';
  const typed = body.trim();
  const answerable = canReply && !closed;
  const decidedApart = MEASURE_APPEAL_CATEGORIES.some((kind) => kind === ticket.appealCategory);
  const leaveDialog = useLeaveGuard(canReply && typed !== '', UNSENT);

  async function send(path: 'replies' | 'resolve', status: NextStatus) {
    if (pending) return;
    setSending(true);
    setMessage(null);
    setClosingFailure(null);
    const seen = { status, expectedStatusChangedAt: ticket.statusChangedAt };
    const result = await postBff<BackofficeSupportTicketCommandResponse>(
      `/api/support/tickets/${ticket.id}/${path}`,
      path === 'replies' ? { ...seen, body: typed } : seen,
    );
    setSending(false);
    if (!result.ok && result.code !== 'conflict') {
      // A failure stays where the operator can try again: in the confirmation when that is what sent it.
      if (closing) setClosingFailure(failure(result.code));
      else setMessage(failure(result.code));
      return;
    }
    setClosing(null);
    focusResult.current = true;
    if (!result.ok) {
      setMessage(failureText(CHANGED_SINCE[path]));
      if (body !== '') keepReply(ticket.id, body);
      startRereading(() => router.refresh());
      return;
    }
    const { status: moved, closedAt, statusChangedAt } = result.data;
    noteTicketChange(ticket.id, statusChangedAt);
    const sent = pendingChange(detail, change)?.sent ?? [];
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

  function askToClose(path: 'replies' | 'resolve') {
    setClosingFailure(null);
    setClosing(path);
  }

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
        actions={
          <TextLink href="/support" className="text-body">
            답할 문의 보기
          </TextLink>
        }
      />
      <Card
        id="ticket"
        title={ticket.subject}
        action={
          <StatusBadge meaning={SUPPORT_STATUS_MEANING[ticket.status]}>
            {SUPPORT_STATUS_LABELS[ticket.status]}
          </StatusBadge>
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
        <MessageThread messages={later} title="답변과 추가 문의" memberName="회원 추가 문의" />
      ) : null}
      {canReply ? (
        <Card id="ticket-answer" title="답변">
          {message ? (
            <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
              {message.text}
            </Notice>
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
              onChange={(event) => setBody(event.target.value)}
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
                  onClick={() =>
                    nextStatus === 'CLOSED'
                      ? askToClose('replies')
                      : void send('replies', nextStatus)
                  }
                >
                  답변 보내기
                </Button>
                {decidedApart ? null : (
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {ticket.status === 'RESOLVED' ? null : (
                      <Button
                        tone="secondary"
                        disabled={pending || typed !== ''}
                        onClick={() => void send('resolve', 'RESOLVED')}
                      >
                        답변 없이 해결
                      </Button>
                    )}
                    <Button
                      tone="danger"
                      disabled={pending || typed !== ''}
                      onClick={() => askToClose('resolve')}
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
