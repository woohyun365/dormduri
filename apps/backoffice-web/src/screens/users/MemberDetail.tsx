'use client';

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  BackofficeAcademicGrantRequest,
  BackofficeAcademicGrantResponse,
  BackofficeUserDetailResponse,
  BackofficeUserSessionEndReason,
  BackofficeUserSessionEndResponse,
  BackofficeViewPurpose,
  NicknameEnforceRequest,
  NicknameEnforceResponse,
  NicknameReviewDismissResponse,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { noteReviewClosed } from '@/screens/moderation/closed-reviews';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { formatKstDetail, formatKstShort, formatWait } from '@/ui/format';
import { Notice } from '@/ui/Notice';
import { failureText, success, useFailure, type ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { EmailText, TimeText } from '@/ui/text';
import { AcademicGrantDialog } from './AcademicGrantDialog';
import { EndSessionsDialog } from './EndSessionsDialog';
import { ACADEMIC_GRANT_KIND_LABELS, MEMBER_STATUS } from './member-labels';
import { MemberMeasures, type MemberAccount } from './MemberMeasures';
import { MemberRecords } from './MemberRecords';
import { NicknameEnforceDialog } from './NicknameEnforceDialog';

type Row = readonly [label: string, value: ReactNode];
type ConfirmedAction = 'sessions' | 'academic' | 'nickname';

function Rows({ rows }: { readonly rows: readonly Row[] }) {
  return (
    <dl className="grid grid-cols-label-value gap-x-6 gap-y-3 text-body">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-fg-muted">{label}</dt>
          <dd className="min-w-0 text-fg-neutral tabular-nums wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const time = (iso: string | null) => <TimeText text={formatKstDetail(iso)} />;

/**
 * One member: who it is, the login, what the operator can do and the records in tabs. A withdrawn member shows only the id,
 * kind, status and times. Nothing here reads the member again, because each read is recorded as a view; the result of
 * an action is said in place. `reviewItemId` is the nickname review the operator came from.
 */
export function MemberDetail({
  detail,
  purpose,
  canEndSessions,
  canGrantAcademicChange,
  canDecideSanctions,
  canDecideAppeals,
  canEnforceNickname,
  reviewItemId = null,
}: {
  readonly detail: BackofficeUserDetailResponse;
  readonly purpose: BackofficeViewPurpose;
  readonly canEndSessions: boolean;
  readonly canGrantAcademicChange: boolean;
  readonly canDecideSanctions: boolean;
  readonly canDecideAppeals: boolean;
  readonly canEnforceNickname: boolean;
  readonly reviewItemId?: string | null;
}) {
  const { user, login } = detail;
  const failure = useFailure();
  const [account, setAccount] = useState<MemberAccount>({
    status: user.status,
    suspendedUntil: user.suspendedUntil,
  });
  const [measuresOpened, setMeasuresOpened] = useState(false);
  const [temporaryNickname, setTemporaryNickname] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<ConfirmedAction | null>(null);
  const [pending, setPending] = useState<ConfirmedAction | 'review' | null>(null);
  const [dialogFailure, setDialogFailure] = useState<ResultMessage | null>(null);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [reviewMessage, setReviewMessage] = useState<ResultMessage | null>(null);
  const [reviewClosed, setReviewClosed] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) resultRef.current?.focus();
  }, [message]);

  const confirm = (action: ConfirmedAction) => {
    setDialogFailure(null);
    setConfirming(action);
  };

  async function endSessions(reason: BackofficeUserSessionEndReason) {
    setPending('sessions');
    setMessage(null);
    setDialogFailure(null);
    const result = await postBff<BackofficeUserSessionEndResponse>(
      `/api/users/${user.id}/sessions/end`,
      { reason },
    );
    setPending(null);
    if (!result.ok) return setDialogFailure(failure(result.code));
    setConfirming(null);
    const { endedSessionCount } = result.data;
    setMessage(
      success(
        endedSessionCount
          ? `접속 ${endedSessionCount}개를 끝냈습니다. 계정 상태는 그대로라 회원은 다시 로그인할 수 있습니다.`
          : '끝낼 접속이 없었습니다. 회원은 지금 어느 기기에도 로그인해 있지 않습니다.',
      ),
    );
  }

  async function grantAcademicChange(grant: BackofficeAcademicGrantRequest) {
    setPending('academic');
    setMessage(null);
    setDialogFailure(null);
    const result = await withReauthentication(() =>
      postBff<BackofficeAcademicGrantResponse>(`/api/users/${user.id}/academic-grants`, grant),
    );
    setPending(null);
    if (!result.ok) {
      return setDialogFailure(
        result.code === 'conflict'
          ? failureText(
              '열지 못했습니다. 이미 연 기회가 있거나, 기회 없이도 고칠 수 있거나, 탈퇴한 회원입니다.',
            )
          : failure(result.code),
      );
    }
    setConfirming(null);
    setMessage(
      success(
        `${ACADEMIC_GRANT_KIND_LABELS[result.data.kind]}를 한 번 고칠 기회를 열었습니다. 회원에게 알림이 가지 않으니 문의 답변으로 알려 주세요.`,
      ),
    );
  }

  async function enforceNickname(request: NicknameEnforceRequest) {
    setPending('nickname');
    setMessage(null);
    setDialogFailure(null);
    const result = await withReauthentication(() =>
      postBff<NicknameEnforceResponse>(`/api/users/${user.id}/nickname/enforce`, request),
    );
    setPending(null);
    if (!result.ok) {
      return setDialogFailure(
        result.code === 'conflict'
          ? failureText(
              "바꾸지 못했습니다. 그사이 닉네임이 바뀌었거나, 이미 임시 닉네임이거나, 탈퇴한 회원입니다. 회원을 다시 열어 확인하세요. 계속 실패하면 금칙어에 '회원'이 있는지 확인하세요.",
            )
          : failure(result.code),
      );
    }
    setConfirming(null);
    setTemporaryNickname(result.data.temporaryNickname);
    // The service closed the review with it.
    if (reviewItemId) noteReviewClosed(reviewItemId);
    setMessage(
      success(
        `닉네임을 바꿨습니다. 새 닉네임은 ${result.data.temporaryNickname}입니다. 이미 연 제재 이력은 회원을 다시 열면 바뀝니다.`,
      ),
    );
  }

  async function dismiss(itemId: string, expectedNickname: string) {
    setPending('review');
    setReviewMessage(null);
    const result = await postBff<NicknameReviewDismissResponse>(
      `/api/moderation/nickname-reviews/${itemId}/dismiss`,
      { expectedNickname },
    );
    setPending(null);
    // Closed here, or refused because it changed: either way the list the browser kept is old.
    if (result.ok || result.code === 'conflict') noteReviewClosed(itemId);
    if (!result.ok) return setReviewMessage(failure(result.code));
    setReviewClosed(true);
    setReviewMessage(success('문제 없음으로 닫았습니다.'));
  }

  if (user.withdrawnAt !== null) {
    return (
      <>
        <Card
          id="member"
          title="탈퇴한 회원"
          action={<StatusBadge meaning="pending">탈퇴</StatusBadge>}
        >
          <Rows
            rows={[
              ['회원 id', user.id],
              ['탈퇴 전 상태', MEMBER_STATUS[user.status].label],
              ['가입', time(user.createdAt)],
              ['탈퇴', time(user.withdrawnAt)],
            ]}
          />
          <p className="text-body text-fg-description">
            탈퇴한 회원이라 email·닉네임·기록을 보이지 않습니다. 조치 기록은 종류·상태·시각만 볼 수
            있습니다.
          </p>
          {measuresOpened ? null : (
            <Button tone="secondary" className="self-start" onClick={() => setMeasuresOpened(true)}>
              제재 이력 보기
            </Button>
          )}
        </Card>
        {measuresOpened ? (
          <MemberMeasures
            userId={user.id}
            purpose={purpose}
            account={account}
            canDecide={canDecideSanctions}
            canDecideAppeals={canDecideAppeals}
            onAccount={setAccount}
          />
        ) : null}
      </>
    );
  }

  const status = MEMBER_STATUS[account.status];
  const nickname = temporaryNickname ?? user.nickname;
  const reviewing = reviewItemId !== null && !reviewClosed && temporaryNickname === null;
  // A temporary nickname is the service's own, so there is nothing to replace again.
  const enforceButton =
    canEnforceNickname && user.nickname && temporaryNickname === null ? (
      <Button tone="danger" disabled={pending !== null} onClick={() => confirm('nickname')}>
        임시 닉네임으로 바꾸기
      </Button>
    ) : null;
  return (
    <>
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}
        </Notice>
      ) : null}
      {reviewItemId && nickname && temporaryNickname === null ? (
        <Card id="member-review" title="닉네임 검토">
          <p className="text-body text-fg-neutral">
            지금 닉네임: <strong>{nickname}</strong>
          </p>
          {reviewMessage ? (
            <Notice tone={reviewMessage.tone} role={reviewMessage.role}>
              {reviewMessage.text}
            </Notice>
          ) : null}
          {reviewClosed ? null : (
            <>
              <p className="text-caption text-fg-description">
                금칙어 사전에 걸려 검토에 올랐고, 그 뒤 회원이 닉네임을 바꿨을 수 있습니다. 지금
                닉네임에 문제가 없으면 닫으세요. 이 화면을 연 뒤 바뀌었으면 닫히지 않습니다.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  tone="secondary"
                  disabled={pending !== null}
                  onClick={() => void dismiss(reviewItemId, nickname)}
                >
                  {pending === 'review' ? '닫는 중' : '문제 없음으로 닫기'}
                </Button>
                {enforceButton}
              </div>
            </>
          )}
        </Card>
      ) : null}
      <div className="grid items-start gap-stack lg:grid-cols-3">
        <Card
          id="member"
          title={nickname ?? '닉네임 없음'}
          className="lg:col-span-2"
          action={<StatusBadge meaning={status.meaning}>{status.label}</StatusBadge>}
        >
          {user.kind === 'MEMBER' ? null : (
            <Notice tone="info" role="status">
              서비스 점검에 쓰는 계정입니다. 실제 회원이 아닙니다.
            </Notice>
          )}
          <Rows
            rows={[
              ['회원 id', user.id],
              ['학교 email', user.email ? <EmailText key="email" address={user.email} /> : '—'],
              ['email 인증', time(user.emailVerifiedAt)],
              ['가입', time(user.createdAt)],
              ...(account.status === 'SUSPENDED'
                ? [
                    [
                      '정지 끝',
                      account.suspendedUntil
                        ? time(account.suspendedUntil)
                        : '끝을 정하지 않음, 운영자가 풀 때까지',
                    ] as const satisfies Row,
                  ]
                : []),
            ]}
          />
          {enforceButton && !reviewing ? (
            <div className="flex flex-col items-start gap-2 border-t border-stroke-subtle pt-4">
              {enforceButton}
            </div>
          ) : null}
          {canGrantAcademicChange ? (
            <div className="flex flex-col items-start gap-2 border-t border-stroke-subtle pt-4">
              <Button
                tone="secondary"
                disabled={pending !== null}
                onClick={() => confirm('academic')}
              >
                학업 변경 기회 열기
              </Button>
              <p className="text-caption text-fg-description">
                회원이 단과대나 출생 연도를 한 번 고칠 수 있게 합니다. 회원에게 알림이 가지 않으니,
                연 뒤 문의 답변으로 알려 주세요.
              </p>
            </div>
          ) : null}
        </Card>
        <Card id="member-login" title="로그인">
          <Rows
            rows={[
              [
                '마지막 로그인',
                user.lastLoginAt ? (
                  <TimeText key="last" text={`${formatKstShort(user.lastLoginAt)} KST`} />
                ) : (
                  '최근 90일 기록 없음'
                ),
              ],
              ['틀린 횟수', `${login?.failureCount ?? 0}번`],
              [
                '마지막으로 틀린 때',
                login?.lastFailedAt ? (
                  <TimeText key="failed" text={`${formatKstShort(login.lastFailedAt)} KST`} />
                ) : (
                  '—'
                ),
              ],
              [
                '잠금',
                login?.lockedUntil && login.lockRemainingSeconds > 0 ? (
                  <Fragment key="lock">
                    <TimeText text={`${formatKstShort(login.lockedUntil)} KST까지`} />{' '}
                    <span className="whitespace-nowrap">
                      ({formatWait(login.lockRemainingSeconds)} 남음)
                    </span>
                  </Fragment>
                ) : (
                  '잠기지 않음'
                ),
              ],
            ]}
          />
          {canEndSessions ? (
            <Button
              tone="danger"
              className="self-start"
              disabled={pending !== null}
              onClick={() => confirm('sessions')}
            >
              모든 접속 끝내기
            </Button>
          ) : null}
        </Card>
      </div>
      <MemberRecords
        detail={detail}
        purpose={purpose}
        account={account}
        canDecideSanctions={canDecideSanctions}
        canDecideAppeals={canDecideAppeals}
        onAccount={setAccount}
      />
      {confirming === 'academic' ? (
        <AcademicGrantDialog
          pending={pending === 'academic'}
          failure={dialogFailure}
          onGrant={(grant) => void grantAcademicChange(grant)}
          onClose={() => setConfirming(null)}
        />
      ) : null}
      {confirming === 'nickname' && nickname ? (
        <NicknameEnforceDialog
          nickname={nickname}
          pending={pending === 'nickname'}
          failure={dialogFailure}
          onEnforce={(request) => void enforceNickname(request)}
          onClose={() => setConfirming(null)}
        />
      ) : null}
      {confirming === 'sessions' ? (
        <EndSessionsDialog
          pending={pending === 'sessions'}
          failure={dialogFailure}
          onEnd={(reason) => void endSessions(reason)}
          onClose={() => setConfirming(null)}
        />
      ) : null}
    </>
  );
}
