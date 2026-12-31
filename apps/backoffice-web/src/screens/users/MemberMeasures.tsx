'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  BackofficeMailedAppealRequest,
  BackofficeMailedAppealResponse,
  BackofficeUserSanctionsResponse,
  BackofficeViewPurpose,
  DirectSanctionRequest,
  MeasureCloseRequest,
  MeasureCommandResponse,
  MemberMeasure,
  NewMeasure,
  NicknameRestoreOutcome,
  RestrictedWithdrawalRequest,
  RestrictedWithdrawalState,
  SanctionReplaceRequest,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { CloseMeasureDialog } from '@/screens/measures/CloseMeasureDialog';
import { MailedAppealDrawer, type MailedAppeal } from '@/screens/measures/MailedAppealDrawer';
import { isOpenEnded, MeasureTable, type MeasureAction } from '@/screens/measures/MeasureTable';
import { NewMeasureDrawer } from '@/screens/measures/NewMeasureDrawer';
import {
  RestrictedWithdrawalDialog,
  WITHDRAWAL_REQUESTED,
} from '@/screens/measures/RestrictedWithdrawalDialog';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { formatKstDetail, formatKstShort } from '@/ui/format';
import { Notice } from '@/ui/Notice';
import { failureText, success, useFailure, type ResultMessage } from '@/ui/result-message';
import { TimeText } from '@/ui/text';

export type MemberAccount = MeasureCommandResponse['account'];
type Open =
  | { readonly kind: 'new' }
  | { readonly kind: 'withdraw' }
  | { readonly kind: MeasureAction | 'appeal'; readonly measure: MemberMeasure };

const SKIPPED = {
  ACTIVE_MATCH: '진행 중인 매칭이 있어 탈퇴하지 않았습니다. 매칭이 끝난 뒤 다시 실행하세요.',
  SEASON_STAGE: '시즌이 등록을 철회할 수 없는 단계라 탈퇴하지 않았습니다.',
  RESTRICTION_ENDED:
    '시즌 참여만 철회했습니다. 처리하는 동안 이용 제한이 풀려 탈퇴하지 않았습니다. 이제 회원이 직접 탈퇴할 수 있습니다.',
} as const;

/** When running it again works at the latest. A lifted restriction needs no other run. */
function nextTry({ reason, seasonEndsAt }: NonNullable<RestrictedWithdrawalState['skipped']>) {
  if (reason === 'RESTRICTION_ENDED') return null;
  const end = `시즌은 ${formatKstShort(seasonEndsAt)}에 끝납니다.`;
  return reason === 'SEASON_STAGE' ? `${end} 그 뒤 다시 실행하세요.` : end;
}

const RESTORED_NICKNAME: Record<NicknameRestoreOutcome, string> = {
  RESTORED: '닉네임을 되돌렸습니다. 위 닉네임은 회원을 다시 열면 바뀌어 보입니다.',
  KEPT_MEMBER_CHOICE:
    '조치를 되돌렸습니다. 회원이 그사이 새 닉네임을 정해 지금 닉네임은 그대로입니다.',
  KEPT_ORIGINAL_TAKEN:
    '조치를 되돌렸습니다. 다른 회원이 전 닉네임을 쓰고 있어 지금 닉네임은 그대로입니다.',
};

/** What a restore did. A withdrawn member has no nickname to put back. */
function restoredText(
  { targetType }: Extract<MemberMeasure, { record: 'CONTENT_MEASURE' }>,
  nickname: NicknameRestoreOutcome | null,
): string {
  if (targetType !== 'NICKNAME') return '글을 되돌렸습니다.';
  return nickname
    ? RESTORED_NICKNAME[nickname]
    : '조치를 되돌렸습니다. 탈퇴한 회원이라 되돌릴 닉네임이 없습니다.';
}

/** The changed rows in place of the old ones; a new row goes first. */
function merged(
  measures: readonly MemberMeasure[],
  changed: readonly MemberMeasure[],
): MemberMeasure[] {
  const known = new Set(measures.map(({ id }) => id));
  const byId = new Map(changed.map((measure) => [measure.id, measure]));
  return [
    ...changed.filter(({ id }) => !known.has(id)),
    ...measures.map((measure) => byId.get(measure.id) ?? measure),
  ];
}

/**
 * One member's measures and what the operator can do about them. The API records the read (operator-access.md OA-R12), so it
 * happens when the tab opens, once, and an action draws the rows the API answers instead of reading again.
 */
export function MemberMeasures({
  userId,
  purpose,
  account,
  canDecide,
  canDecideAppeals,
  onAccount,
  children,
}: {
  readonly userId: string;
  /** Why the operator opened the member; the read of the measures is recorded with it. */
  readonly purpose: BackofficeViewPurpose;
  readonly account: MemberAccount;
  readonly canDecide: boolean;
  readonly canDecideAppeals: boolean;
  /** An action moved the account: the head of the screen shows it. */
  readonly onAccount: (account: MemberAccount) => void;
  /** Drawn under the record once it is read: the measures of the member's earlier accounts. */
  readonly children?: ReactNode;
}) {
  const failure = useFailure();
  const [record, setRecord] = useState<BackofficeUserSanctionsResponse | null>(null);
  const [loadFailure, setLoadFailure] = useState<ResultMessage | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [pending, setPending] = useState(false);
  const [dialogFailure, setDialogFailure] = useState<ResultMessage | null>(null);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) resultRef.current?.focus();
  }, [message]);

  const load = useCallback(async () => {
    setLoadFailure(null);
    const result = await postBff<BackofficeUserSanctionsResponse>(
      `/api/users/${userId}/sanctions`,
      { purpose },
    );
    if (result.ok) setRecord(result.data);
    else setLoadFailure(failure(result.code));
  }, [failure, purpose, userId]);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void load();
  }, [load]);

  if (!record) {
    return (
      <Card id="member-measures" title="제재 이력">
        {loadFailure ? (
          <>
            <Notice tone={loadFailure.tone} role={loadFailure.role}>
              {loadFailure.text}
            </Notice>
            <Button tone="secondary" className="self-start" onClick={() => void load()}>
              다시 불러오기
            </Button>
          </>
        ) : (
          <p role="status" className="text-body text-fg-description">
            제재 이력을 불러오는 중입니다.
          </p>
        )}
      </Card>
    );
  }

  const start = (next: Open) => {
    setDialogFailure(null);
    setMessage(null);
    setOpen(next);
  };

  async function run(
    path: `/api/${string}`,
    body: DirectSanctionRequest | MeasureCloseRequest | SanctionReplaceRequest,
    done: string | ((answer: MeasureCommandResponse) => string),
    refused: string,
  ) {
    setPending(true);
    setDialogFailure(null);
    const result = await withReauthentication(() => postBff<MeasureCommandResponse>(path, body));
    setPending(false);
    if (!result.ok) {
      return setDialogFailure(
        result.code === 'conflict' ? failureText(refused) : failure(result.code),
      );
    }
    const { measures, suggestedSteps, account: next } = result.data;
    setRecord((now) => now && { ...now, suggestedSteps, measures: merged(now.measures, measures) });
    onAccount(next);
    setOpen(null);
    const reopened = account.status !== 'ACTIVE' && next.status === 'ACTIVE';
    const said = typeof done === 'string' ? done : done(result.data);
    setMessage(success(reopened ? `${said} 회원이 다시 이용할 수 있습니다.` : said));
  }

  function submitMeasure(measure: NewMeasure, note: string) {
    if (open?.kind === 'replace') {
      return run(
        `/api/sanctions/${open.measure.id}/replace`,
        { measure, reason: note },
        '조치를 바꿨습니다. 회원에게 알림이 갑니다.',
        '바꾸지 못했습니다. 정지 기간의 끝이 이미 지났거나, 다른 운영자가 먼저 처리했거나, 제안한 조치가 달라졌습니다. 끝이 지난 정지는 취소하세요.',
      );
    }
    return run(
      '/api/sanctions',
      { userId, basis: note, lastMeasureId: measures[0]?.id ?? null, measure },
      '조치했습니다. 회원에게 알림이 갑니다.',
      '조치하지 못했습니다. 회원이 탈퇴했거나 그사이 제재 이력이 바뀌었습니다. 보낸 조치가 이미 걸렸을 수 있으니, 다시 보내기 전에 회원을 다시 열어 이력을 확인하세요.',
    );
  }

  function confirmClose(measure: MemberMeasure, reason: string) {
    return measure.record === 'SANCTION'
      ? run(
          `/api/sanctions/${measure.id}/revoke`,
          { reason },
          '조치를 취소했습니다.',
          '이미 취소했거나 바뀐 조치입니다. 회원을 다시 여세요.',
        )
      : run(
          `/api/content-measures/${measure.id}/restore`,
          { reason },
          ({ nicknameRestore }) => restoredText(measure, nicknameRestore),
          measure.targetType === 'NICKNAME'
            ? '되돌리지 못했습니다. 이미 되돌렸거나 확정됐거나, 그사이 닉네임이 바뀌었습니다. 회원을 다시 여세요.'
            : '이미 되돌렸거나 지운 글입니다. 회원을 다시 여세요.',
        );
  }

  async function recordAppeal({ record: kind, id }: MemberMeasure, appeal: MailedAppeal) {
    setPending(true);
    setDialogFailure(null);
    const request: BackofficeMailedAppealRequest = {
      userId,
      measure: { record: kind, id },
      ...appeal,
    };
    const result = await postBff<BackofficeMailedAppealResponse>('/api/appeals', request);
    setPending(false);
    if (!result.ok) {
      return setDialogFailure(
        result.code === 'conflict'
          ? failureText(
              '접수하지 못했습니다. 적은 주소가 이 회원의 학교 이메일과 다르거나, 이미 이의를 신청한 조치입니다.',
            )
          : failure(result.code),
      );
    }
    const { ticketId } = result.data;
    setRecord((now) => now && { ...now, appealed: [...now.appealed, { measureId: id, ticketId }] });
    setOpen(null);
    setMessage(success('이의를 접수했습니다. 회원에게 알림이 갑니다.'));
  }

  async function withdraw(reason: string, email: string) {
    const request: RestrictedWithdrawalRequest = { email, reason };
    setPending(true);
    setDialogFailure(null);
    const result = await withReauthentication(() =>
      postBff<RestrictedWithdrawalState>(`/api/users/${userId}/restricted-withdrawal`, request),
    );
    setPending(false);
    if (!result.ok) {
      return setDialogFailure(
        result.code === 'conflict'
          ? failureText(
              '실행하지 않았습니다. 적은 주소가 학교 이메일과 다르거나, 이용 제한이 풀렸거나, 이미 요청했습니다.',
            )
          : failure(result.code),
      );
    }
    setRecord((now) => now && { ...now, withdrawal: result.data });
    setOpen(null);
    setMessage(success(WITHDRAWAL_REQUESTED));
  }

  const { measures, withdrawn, suggestedSteps, participation, withdrawal } = record;
  const openEnded = measures.some(isOpenEnded);
  const restricted = account.status !== 'ACTIVE';
  const waiting = withdrawal !== null && withdrawal.skipped === null;
  // A run that was put off is over once the member can sign in: the next cleanup takes the request away.
  const shown = restricted || waiting || withdrawal?.skipped?.reason === 'RESTRICTION_ENDED';
  const closing = open && (open.kind === 'revoke' || open.kind === 'restore') ? open.measure : null;
  const replaced =
    open?.kind === 'replace' && open.measure.record === 'SANCTION' ? open.measure : null;
  const steps = open?.kind === 'new' ? suggestedSteps : replaced?.replacementSteps;
  return (
    <>
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}
        </Notice>
      ) : null}
      {openEnded ? (
        <Notice tone="warning" role="status">
          끝을 정하지 않은 이용 정지가 있습니다. 운영자가 취소하거나 바꿀 때까지 이어집니다.
        </Notice>
      ) : null}
      <Card
        id="member-measures"
        title="제재 이력"
        flush
        action={
          canDecide && !withdrawn ? (
            <Button
              tone="danger"
              size="sm"
              disabled={pending}
              onClick={() => start({ kind: 'new' })}
            >
              신고 없이 조치하기
            </Button>
          ) : null
        }
      >
        <MeasureTable
          measures={measures}
          withdrawn={withdrawn}
          busy={pending}
          onAct={canDecide ? (kind, measure) => start({ kind, measure }) : undefined}
          appeals={
            canDecideAppeals && !withdrawn
              ? {
                  appealed: record.appealed,
                  onRecord: (measure) => start({ kind: 'appeal', measure }),
                }
              : undefined
          }
        />
      </Card>
      {children}
      {!withdrawn && shown ? (
        <Card id="member-withdrawal" title="회원 탈퇴 실행">
          {withdrawal?.skipped ? (
            <Notice tone="warning" role="status">
              {SKIPPED[withdrawal.skipped.reason]} {nextTry(withdrawal.skipped)}
            </Notice>
          ) : null}
          {withdrawal ? (
            <p className="text-body text-fg-neutral">
              마지막 요청: <TimeText text={formatKstDetail(withdrawal.requestedAt)} />
              {waiting ? ' · 처리를 기다립니다.' : ''}
            </p>
          ) : (
            <p className="text-body text-fg-description">
              이용이 정지된 회원이 학교 이메일로 탈퇴를 요청하면 여기서 실행합니다. 문의로 보낸
              요청은 그 문의에서 실행합니다.
            </p>
          )}
          {canDecide && restricted && !waiting ? (
            <Button
              tone="danger"
              className="self-start"
              disabled={pending}
              onClick={() => start({ kind: 'withdraw' })}
            >
              {withdrawal ? '다시 실행하기' : '탈퇴 실행하기'}
            </Button>
          ) : null}
        </Card>
      ) : null}
      {closing ? (
        <CloseMeasureDialog
          measure={closing}
          withdrawn={withdrawn}
          pending={pending}
          failure={dialogFailure}
          onConfirm={(reason) => void confirmClose(closing, reason)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {steps ? (
        <NewMeasureDrawer
          replaced={replaced}
          suggested={steps}
          participation={participation}
          pending={pending}
          failure={dialogFailure}
          onSubmit={(measure, note) => void submitMeasure(measure, note)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open?.kind === 'appeal' ? (
        <MailedAppealDrawer
          measure={open.measure}
          pending={pending}
          failure={dialogFailure}
          onSubmit={(appeal) => void recordAppeal(open.measure, appeal)}
          onClose={() => setOpen(null)}
        />
      ) : null}
      {open?.kind === 'withdraw' ? (
        <RestrictedWithdrawalDialog
          by="email"
          pending={pending}
          failure={dialogFailure}
          onConfirm={(reason, email) => void withdraw(reason, email)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}
