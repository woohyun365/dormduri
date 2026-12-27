'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  BackofficeAppealDecisionResponse,
  BackofficeAppealDetailResponse,
} from '@repo/shared/backoffice';
import { postBff, readBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { useRemovedBySessionEnd } from '@/client/session-end';
import { MeasureTable } from '@/screens/measures/MeasureTable';
import { MessageThread } from '@/screens/support/MessageThread';
import {
  noteOwnTicketChange,
  noteTicketChange,
  ticketIsOld,
} from '@/screens/support/ticket-changes';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { formatKstDetail } from '@/ui/format';
import { SUPPORT_APPEAL_LABELS, SUPPORT_STATUS_LABELS } from '@/ui/labels';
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
import { NICKNAME_AFTER, OUTCOME_LABELS } from './appeal-labels';
import { AppealDecisionForm, type ChosenDecision } from './AppealDecisionForm';

const UNSENT = {
  title: '보내지 않은 결정',
  description: '쓰던 답변이 있습니다. 이 화면을 떠나면 그 답변은 사라집니다.',
  leave: '보내지 않고 떠나기',
  stay: '계속 쓰기',
};

const CONFIRM: Record<
  ChosenDecision['decision'],
  {
    readonly title: string;
    readonly effect: string;
    readonly action: string;
    readonly done: string;
  }
> = {
  UPHELD: {
    title: '유지로 결정하기',
    effect: '조치를 그대로 두고 이의를 끝냅니다.',
    action: '유지로 결정',
    done: '유지로 결정하고 이의를 끝냈습니다.',
  },
  REVOKED: {
    title: '철회로 결정하기',
    effect: '조치를 취소하고 이의를 끝냅니다.',
    action: '철회로 결정',
    done: '철회로 결정하고 이의를 끝냈습니다.',
  },
  CHANGED: {
    title: '변경으로 결정하기',
    effect: '지금 조치를 끝내고 새 조치를 둔 뒤 이의를 끝냅니다.',
    action: '변경으로 결정',
    done: '변경으로 결정하고 이의를 끝냈습니다.',
  },
  ALREADY_CLOSED: {
    title: '이의 끝내기',
    effect: '조치는 그대로 두고 이의를 끝냅니다.',
    action: '이의 끝내기',
    done: '이의를 끝냈습니다.',
  },
};

type AppealProps = {
  readonly detail: BackofficeAppealDetailResponse;
  readonly canOpenMember: boolean;
  readonly canOpenInquiry: boolean;
  readonly canOpenReport: boolean;
  readonly operatorName: string;
  readonly renderedAt: string;
};

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt className="font-semibold text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-fg-neutral tabular-nums wrap-anywhere">{children}</dd>
    </>
  );
}

/** One appeal. What the member wrote and their record go away when the session ends. */
export function AppealScreen({
  readId,
  ...appeal
}: AppealProps & {
  /** One for each server read of the appeal: a read taken away stays away, a new one shows. */
  readonly readId: string;
}) {
  const removed = useRemovedBySessionEnd(readId);
  if (!removed) return <Appeal {...appeal} />;
  return (
    <>
      <AppealHeader />
      <Notice tone="info" role="status">
        접속이 끝나 이의 내용을 지웠습니다. 다시 로그인한 뒤 여세요.
      </Notice>
    </>
  );
}

function AppealHeader({
  note,
  refresh,
}: {
  readonly note?: ReactNode;
  readonly refresh?: ReactNode;
}) {
  return (
    <PageHeader
      title="이의"
      meta={note}
      actions={
        <>
          {refresh}
          <TextLink href={'/appeals' as Route} className="text-body">
            열린 이의 보기
          </TextLink>
        </>
      }
    />
  );
}

/**
 * What the member wrote, the measure it is about and the one decision. Reading it is recorded as a view
 * (operator-access.md OA-R12), so the decision draws the API's answer instead of reading again, and only the operator
 * asks for another read. That one is drawn in place, under the decision being written.
 */
function Appeal({
  detail: pageDetail,
  canOpenMember,
  canOpenInquiry,
  canOpenReport,
  operatorName,
  renderedAt: pageRenderedAt,
}: AppealProps) {
  const router = useRouter();
  const failure = useFailure();
  const [{ detail, renderedAt }, setRead] = useState({
    detail: pageDetail,
    renderedAt: pageRenderedAt,
  });
  const [decided, setDecided] = useState<{
    readonly response: BackofficeAppealDecisionResponse;
    readonly message: string;
  } | null>(null);
  const [answer, setAnswer] = useState('');
  const [confirming, setConfirming] = useState<ChosenDecision | null>(null);
  const [pending, setPending] = useState(false);
  const [dialogFailure, setDialogFailure] = useState<ResultMessage | null>(null);
  const [result, setResult] = useState<ResultMessage | null>(null);
  const [moved, setMoved] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);
  const [reading, setReading] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  // Numbered, so the same words are read out again.
  const [reads, setReads] = useState(0);
  useEffect(() => {
    // The other button that reads goes away with the old appeal, and the focus with it.
    if (reads > 0 && document.activeElement === document.body)
      document.getElementById('appeal-refresh')?.focus();
  }, [reads]);
  // The browser's back can bring this page back as it was before a decision or an answer made in this tab.
  const { id: ticketId, statusChangedAt: readAt } = detail.appeal;
  useEffect(() => {
    if (ticketIsOld(ticketId, readAt)) router.refresh();
  }, [ticketId, readAt, router]);

  const appeal = { ...detail.appeal, ...pickState(decided?.response) };
  const measure = decided ? decided.response.measure : detail.measure;
  const messages = decided
    ? [
        ...detail.messages,
        {
          id: `sent-${decided.response.statusChangedAt}`,
          senderType: 'OPERATOR' as const,
          operatorDisplayName: operatorName,
          body: decided.message,
          createdAt: decided.response.statusChangedAt,
        },
      ]
    : detail.messages;
  const open = appeal.status !== 'RESOLVED' && appeal.status !== 'CLOSED';
  const overdue = open && Date.parse(appeal.dueAt) < Date.parse(renderedAt);
  const answeredApart = appeal.appealCategory === 'REPORT_RESULT';
  const deciding = open && !answeredApart;
  const leaveDialog = useLeaveGuard(deciding && answer.trim() !== '', UNSENT);
  const told = detail.withdrawn
    ? '탈퇴한 회원이라 알림은 가지 않습니다.'
    : confirming?.decision === 'CHANGED'
      ? '회원에게 결과와 새 조치를 알립니다.'
      : '회원에게 결과를 알립니다.';

  async function decide(decision: ChosenDecision) {
    setPending(true);
    setDialogFailure(null);
    setResult(null);
    const answered = await withReauthentication(() =>
      postBff<BackofficeAppealDecisionResponse>(`/api/appeals/${appeal.id}/decision`, {
        ...decision,
        expectedStatusChangedAt: appeal.statusChangedAt,
      }),
    );
    setPending(false);
    if (!answered.ok && answered.code !== 'conflict') {
      return setDialogFailure(failure(answered.code));
    }
    setConfirming(null);
    if (!answered.ok) {
      setMoved(true);
      return setResult(
        failureText(
          '결정하지 못했습니다. 그사이 이의나 조치가 바뀌었거나 새 정지의 끝나는 때가 지났습니다. 이의를 다시 읽고 결정하세요.',
        ),
      );
    }
    noteOwnTicketChange(appeal.id, answered.data.statusChangedAt);
    setDecided({ response: answered.data, message: decision.message });
    setAnswer('');
    const { nicknameRestore } = answered.data;
    const { done } = CONFIRM[decision.decision];
    setResult(success(nicknameRestore ? `${done} ${NICKNAME_AFTER[nicknameRestore]}` : done));
  }

  /** Another recorded view, so the operator asks for it. */
  async function readAgain() {
    setReading(true);
    setReadFailed(false);
    const again = await readBff<BackofficeAppealDetailResponse>(`/api/appeals/${ticketId}/read`);
    setReading(false);
    if (!again.ok) return setReadFailed(true);
    noteTicketChange(ticketId, again.data.appeal.statusChangedAt);
    setRead({ detail: again.data, renderedAt: new Date().toISOString() });
    setMoved(false);
    setResult(null);
    setReads(reads + 1);
  }

  return (
    <>
      <AppealHeader
        note={readFailed ? <span aria-hidden="true">{READ_FAILED}</span> : null}
        refresh={
          appeal.status === 'CLOSED' ? null : (
            <RefreshButton
              id="appeal-refresh"
              reading={reading}
              disabled={pending}
              onClick={() => void readAgain()}
            />
          )
        }
      />
      {/* On the page from the start, so a screen reader reads out what comes into it. */}
      <p role="status" className="sr-only">
        {readFailed ? (
          READ_FAILED
        ) : reads > 0 ? (
          <span key={reads}>이의를 다시 읽었습니다.</span>
        ) : null}
      </p>
      <Card
        id="appeal"
        title={appeal.subject}
        action={
          <StatusBadge meaning={SUPPORT_STATUS_MEANING[appeal.status]}>
            {SUPPORT_STATUS_LABELS[appeal.status]}
          </StatusBadge>
        }
      >
        <dl className="grid grid-cols-label-value gap-x-6 gap-y-2 text-body">
          <Fact label="이의 종류">{SUPPORT_APPEAL_LABELS[appeal.appealCategory]}</Fact>
          <Fact label="처리 기한">
            <TimeText text={formatKstDetail(appeal.dueAt)} />
            {overdue ? (
              <span className="block">
                <StatusBadge meaning="danger">기한 지남</StatusBadge>
              </span>
            ) : null}
          </Fact>
          <Fact label="받은 때">
            <TimeText text={formatKstDetail(appeal.createdAt)} />
          </Fact>
          {appeal.closedAt ? (
            <Fact label="처리를 끝낸 때">
              <TimeText text={formatKstDetail(appeal.closedAt)} />
            </Fact>
          ) : null}
          <Fact label="회원 id">{appeal.requesterUserId}</Fact>
          {detail.reportId ? (
            <Fact label="신고 id">
              {canOpenReport ? (
                <TextLink href={`/reports/${detail.reportId}` as Route}>{detail.reportId}</TextLink>
              ) : (
                detail.reportId
              )}
            </Fact>
          ) : null}
          <Fact label="문의 id">{appeal.id}</Fact>
        </dl>
      </Card>
      <MessageThread messages={messages} />
      {answeredApart ? null : (
        <Card
          id="appeal-measure-record"
          title="이의를 신청한 조치"
          flush
          action={
            canOpenMember ? (
              <TextLink
                href={`/users/${appeal.requesterUserId}?purpose=APPEAL_REVIEW` as Route}
                className="text-body"
              >
                회원 열기
              </TextLink>
            ) : null
          }
        >
          {measure ? (
            <MeasureTable measures={[measure]} withdrawn={detail.withdrawn} />
          ) : (
            <p className="px-card pb-card text-body text-fg-description">
              조치 기록이 지워져 볼 수 없습니다.
            </p>
          )}
        </Card>
      )}
      <Card id="appeal-decision" title="결정">
        {result ? (
          <Notice tone={result.tone} role={result.role} focusRef={resultRef}>
            {result.text}
          </Notice>
        ) : null}
        {moved ? (
          <Button
            tone="secondary"
            className="self-start"
            disabled={reading}
            onClick={() => void readAgain()}
          >
            이의 다시 읽기
          </Button>
        ) : null}
        {appeal.decision ? (
          <dl className="grid grid-cols-label-value gap-x-6 gap-y-2 text-body">
            <Fact label="결과">{OUTCOME_LABELS[appeal.decision.outcome]}</Fact>
            <Fact label="결정한 때">
              <TimeText text={formatKstDetail(appeal.decision.decidedAt)} />
            </Fact>
          </dl>
        ) : null}
        {decided?.response.decision.outcome === 'CHANGED' ? (
          <p className="text-body text-fg-description">
            새 조치는 회원의 제재 이력에서 볼 수 있습니다.
          </p>
        ) : null}
        {!open && !appeal.decision ? (
          <p className="text-body text-fg-description">결정 기록 없이 끝난 이의입니다.</p>
        ) : null}
        {answeredApart && open ? (
          <p className="text-body text-fg-description">
            신고 처리 결과에 대한 이의는 문의 화면에서 답변으로 끝냅니다.
          </p>
        ) : null}
        {deciding ? (
          <>
            <p className="text-body text-fg-description">
              회원에게 더 물을 것이 있으면 문의 화면에서 답변을 보내세요.
            </p>
            {/* After a refusal the appeal on the screen is the old one: it is read again before anything goes out. */}
            <AppealDecisionForm
              detail={detail}
              answer={answer}
              pending={pending || moved || reading}
              onAnswer={setAnswer}
              onDecide={(decision) => {
                setDialogFailure(null);
                setConfirming(decision);
              }}
            />
          </>
        ) : null}
        {open && canOpenInquiry ? (
          <TextLink href={`/support/${appeal.id}` as Route} className="self-start text-body">
            문의 화면 열기
          </TextLink>
        ) : null}
      </Card>
      {confirming ? (
        <Overlay
          id="appeal-decision-confirm"
          variant="confirm"
          title={CONFIRM[confirming.decision].title}
          description={`${CONFIRM[confirming.decision].effect} ${told} 결정한 뒤에는 바꿀 수 없습니다.`}
          dismissLabel="취소"
          busy={pending}
          onClose={() => setConfirming(null)}
          footer={
            <Button tone="danger-solid" disabled={pending} onClick={() => void decide(confirming)}>
              {pending ? '처리하는 중' : CONFIRM[confirming.decision].action}
            </Button>
          }
        >
          {dialogFailure ? (
            <Notice tone={dialogFailure.tone} role={dialogFailure.role}>
              {dialogFailure.text}
            </Notice>
          ) : null}
        </Overlay>
      ) : null}
      {leaveDialog}
    </>
  );
}

/** The appeal's own fields of a decision, over the ones the page read. */
function pickState(response: BackofficeAppealDecisionResponse | undefined) {
  if (!response) return {};
  const { status, closedAt, statusChangedAt, decision } = response;
  return { status, closedAt, statusChangedAt, decision };
}
