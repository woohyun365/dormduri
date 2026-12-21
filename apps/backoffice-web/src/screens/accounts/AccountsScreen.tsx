'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  AccountListResponse,
  InvitationCreatedResponse,
  PasswordResetIssuedResponse,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { OneTimeCode } from '@/screens/credentials/IssuedCredentials';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { formatKstShort } from '@/ui/format';
import { Icon } from '@/ui/icons';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { success, useFailure, type ResultMessage } from '@/ui/result-message';
import { AccountTable } from './AccountTable';
import { DeactivateDialog } from './DeactivateDialog';
import { InviteDrawer } from './InviteDrawer';

/**
 * Operator accounts and invitations (owner role only, README §4): a list with the invitation in a right drawer and the
 * deactivation confirmed in a dialog (design guide ④ list). A drawer or dialog closes on success and the result shows
 * under the page title; a failure stays inside it.
 */
export function AccountsScreen({
  data,
  selfAccountId,
  canDeactivate,
  canResetPassword,
}: {
  readonly data: AccountListResponse;
  readonly selfAccountId: string;
  readonly canDeactivate: boolean;
  readonly canResetPassword: boolean;
}) {
  const router = useRouter();
  const failure = useFailure();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [issued, setIssued] = useState<InvitationCreatedResponse | null>(null);
  const [reset, setReset] = useState<{
    readonly displayName: string;
    readonly issued: PasswordResetIssuedResponse;
  } | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteFailure, setInviteFailure] = useState<ResultMessage | null>(null);
  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);
  const [deactivateFailure, setDeactivateFailure] = useState<ResultMessage | null>(null);
  // After a deactivation the row's button leaves with the refreshed row: focus waits on the result instead of falling
  // to the page (the dialog gave it back to that button first).
  const resultRef = useRef<HTMLDivElement>(null);
  const focusResult = useRef(false);
  const deactivating = data.accounts.find((account) => account.id === deactivatingId) ?? null;
  const activeCount = data.accounts.filter((account) => account.status === 'ACTIVE').length;
  useEffect(() => {
    if (!message || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [message]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setInviteFailure(null);
    const result = await postBff<InvitationCreatedResponse>('/api/accounts/invitations', {
      email: String(form.get('email') ?? ''),
      displayName: String(form.get('displayName') ?? ''),
    });
    setPending(false);
    if (!result.ok) {
      setInviteFailure(failure(result.code));
      return;
    }
    setMessage(null);
    setIssued(result.data);
    setInviteOpen(false);
    router.refresh();
  }

  async function revoke(invitationId: string) {
    setPending(true);
    setMessage(null);
    const result = await postBff(`/api/accounts/invitations/${invitationId}/revoke`);
    setPending(false);
    setMessage(result.ok ? success('초대를 취소했습니다.') : failure(result.code));
    router.refresh();
  }

  async function resetPassword(account: AccountListResponse['accounts'][number]) {
    setPending(true);
    setMessage(null);
    const result = await withReauthentication(() =>
      postBff<PasswordResetIssuedResponse>(`/api/accounts/${account.id}/password-reset`),
    );
    setPending(false);
    if (!result.ok) {
      setMessage(failure(result.code));
      return;
    }
    setReset({ displayName: account.displayName, issued: result.data });
  }

  async function deactivate(event: FormEvent<HTMLFormElement>, accountId: string) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '');
    setPending(true);
    setDeactivateFailure(null);
    const result = await withReauthentication(() =>
      postBff(`/api/accounts/${accountId}/deactivate`, { reason }),
    );
    setPending(false);
    if (!result.ok) {
      setDeactivateFailure(failure(result.code));
      return;
    }
    setDeactivatingId(null);
    focusResult.current = true;
    setMessage(success('계정을 비활성화했습니다. 그 계정의 역할과 접속도 끝났습니다.'));
    router.refresh();
  }

  return (
    <>
      <PageHeader
        title="운영자 계정"
        meta={`계정 ${data.accounts.length}개 · 활성 ${activeCount}개 · 열린 초대 ${data.invitations.length}개`}
        actions={
          <Button
            disabled={pending}
            onClick={() => {
              setInviteFailure(null);
              setInviteOpen(true);
            }}
          >
            <Icon name="plus" className="size-4" />
            운영자 초대
          </Button>
        }
      />
      {issued ? (
        <OneTimeCode
          title="초대 code를 만들었습니다."
          code={issued.code}
          expiresAt={issued.expiresAt}
          note="역할은 등록 뒤 권한 요청으로 줍니다."
          testId="invitation-code"
        />
      ) : null}
      {reset ? (
        <OneTimeCode
          title={`${reset.displayName} 계정의 비밀번호 재설정 code를 만들었습니다.`}
          code={reset.issued.code}
          expiresAt={reset.issued.expiresAt}
          note="그 운영자가 로그인 화면의 '재설정 code로 비밀번호 바꾸기'에서 씁니다. 앞에 낸 code는 더 쓸 수 없습니다."
          testId="password-reset-code"
        />
      ) : null}
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}
        </Notice>
      ) : null}

      <Card id="accounts-list" title="계정" flush>
        <AccountTable
          accounts={data.accounts}
          selfAccountId={selfAccountId}
          canDeactivate={canDeactivate}
          canResetPassword={canResetPassword}
          pending={pending}
          onResetPassword={(account) => void resetPassword(account)}
          onDeactivate={(accountId) => {
            setDeactivateFailure(null);
            setDeactivatingId(accountId);
          }}
        />
      </Card>

      <Card id="accounts-invitations" title="열린 초대">
        {data.invitations.length === 0 ? (
          <p className="text-body text-fg-description">열린 초대가 없습니다.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-stroke-row">
            {data.invitations.map((invitation) => (
              <li
                key={invitation.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="text-body font-semibold text-fg-neutral">
                    {invitation.displayName}
                  </span>
                  <span className="wrap-anywhere text-caption text-fg-muted">
                    {invitation.email} · {formatKstShort(invitation.expiresAt)} KST까지
                  </span>
                </div>
                <Button
                  tone="secondary"
                  size="sm"
                  disabled={pending}
                  onClick={() => void revoke(invitation.id)}
                >
                  <Icon name="close" className="size-4" />
                  초대 취소
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {inviteOpen ? (
        <InviteDrawer
          pending={pending}
          failure={inviteFailure}
          onSubmit={(event) => void invite(event)}
          onClose={() => setInviteOpen(false)}
        />
      ) : null}

      {deactivating ? (
        <DeactivateDialog
          target={deactivating}
          pending={pending}
          failure={deactivateFailure}
          onSubmit={(event) => void deactivate(event, deactivating.id)}
          onClose={() => setDeactivatingId(null)}
        />
      ) : null}
    </>
  );
}
