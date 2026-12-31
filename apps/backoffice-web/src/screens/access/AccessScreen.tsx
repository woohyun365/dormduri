'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  AccessRequest,
  AccountListResponse,
  PageCursor,
  RoleCatalogResponse,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { Icon } from '@/ui/icons';
import { shortId } from '@/ui/format';
import { Notice } from '@/ui/Notice';
import { PageHeader } from '@/ui/PageHeader';
import { success, useFailure, type ResultMessage } from '@/ui/result-message';
import { useRequestDecision } from '../approval-requests/useRequestDecision';
import { NewRequestDrawer } from './NewRequestDrawer';
import { RequestDetail } from './RequestDetail';
import { RequestList } from './RequestList';

type Accounts = AccountListResponse['accounts'];

/** Below 1024px the detail sits under the list (design guide ④): a choice moves there. */
const NARROW = '(width < 64rem)';

/**
 * Role grant and revoke requests (OA-R9) as a master-detail (design guide ④): the status filter is the URL query, the
 * chosen request is screen state and stays after a decision or a cancel (no automatic next request), and a new request
 * opens in a right drawer. Results show under the page title; a failure stays in the detail or the drawer.
 * Another status filter is another list: the choice starts again from its first request and the last result goes.
 */
export function AccessScreen({
  requests,
  roles,
  accounts,
  selfAccountId,
  canRequest,
  canApprove,
  status,
  nextPage,
}: {
  readonly requests: readonly AccessRequest[];
  readonly roles: RoleCatalogResponse['roles'];
  readonly accounts: Accounts | null;
  readonly selfAccountId: string;
  readonly canRequest: boolean;
  readonly canApprove: boolean;
  readonly status: AccessRequest['status'] | null;
  readonly nextPage: PageCursor | null;
}) {
  const router = useRouter();
  const failure = useFailure();
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(requests[0]?.id ?? null);
  // A decided or cancelled request stays chosen as the API answered it: before the refresh the list still holds the
  // pending copy, and after it a status filter may no longer hold it.
  const [decided, setDecided] = useState<AccessRequest | null>(null);
  // The request the last decision was sent for, as this screen showed it. It stays chosen too when the decision failed
  // because someone else closed the request first and the list read again no longer holds it.
  const [sent, setSent] = useState<AccessRequest | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [newFailure, setNewFailure] = useState<ResultMessage | null>(null);
  const [shownStatus, setShownStatus] = useState(status);
  if (shownStatus !== status) {
    setShownStatus(status);
    setSelectedId(requests[0]?.id ?? null);
    setDecided(null);
    setSent(null);
  }
  // Set by a choice in the list; the effect below moves focus once the chosen detail is drawn.
  const toDetail = useRef(false);
  const detailRef = useRef<HTMLHeadingElement>(null);
  const listed = requests.find((request) => request.id === selectedId);
  const selected =
    (decided?.id === selectedId ? decided : null) ??
    listed ??
    (sent?.id === selectedId ? sent : null) ??
    requests[0] ??
    null;
  // That copy still says it waits, which the list no longer does: nothing can be decided on it.
  const gone = selected !== null && selected === sent && !listed;
  const pendingCount = requests.filter((request) => request.status === 'PENDING').length;
  const selectedKey = selected?.id ?? null;
  useEffect(() => {
    if (!toDetail.current) return;
    toDetail.current = false;
    if (window.matchMedia?.(NARROW).matches) detailRef.current?.focus();
  }, [selectedKey]);

  const decision = useRequestDecision({
    shownId: selectedKey,
    failureKey: `${status ?? ''}:${selectedKey ?? ''}`,
    messageKey: status,
    readAgain: () => router.refresh(),
  });
  const { message, setMessage } = decision;

  function decide(request: AccessRequest, approve: boolean, reason: string) {
    setSent(request);
    return decision.send<AccessRequest>({
      id: request.id,
      name: `요청 ${shortId(request.id)}`,
      path: `/api/access/requests/${request.id}/${approve ? 'approve' : 'reject'}`,
      // The approver sends the digest of what this screen showed; a changed request fails.
      body: { contentDigest: request.contentDigest, ...(reason ? { reason } : {}) },
      done: approve ? '요청을 승인했습니다.' : '요청을 거절했습니다.',
      onDone: (answer) => {
        // Revoking my own role ends my sessions in the same transaction (README §4), so a refresh would only find the
        // session gone; the login page says why instead.
        if (
          approve &&
          request.kind === 'ROLE_REVOKE' &&
          request.targetAccountId === selfAccountId
        ) {
          router.replace('/login?ended=self-revoked');
          return 'leaving';
        }
        setDecided(answer);
      },
    });
  }

  function cancel(request: AccessRequest) {
    setSent(request);
    return decision.send<AccessRequest>({
      id: request.id,
      name: `요청 ${shortId(request.id)}`,
      path: `/api/access/requests/${request.id}/cancel`,
      done: '요청을 취소했습니다.',
      onDone: setDecided,
    });
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reason = String(form.get('reason') ?? '').trim();
    setCreating(true);
    setNewFailure(null);
    const result = await withReauthentication(() =>
      postBff('/api/access/requests', {
        kind: String(form.get('kind')),
        targetAccountId: String(form.get('targetAccountId') ?? '').trim(),
        targetRole: String(form.get('targetRole')),
        ...(reason ? { reason } : {}),
      }),
    );
    setCreating(false);
    if (!result.ok) {
      setNewFailure(failure(result.code));
      return;
    }
    setNewOpen(false);
    setMessage(success('권한 요청을 만들었습니다. 다른 승인 권한 운영자가 결정합니다.'));
    router.refresh();
  }

  const pending = decision.pending || creating;

  return (
    <>
      <PageHeader
        title="권한 요청"
        meta={`이 목록의 대기 ${pendingCount}건`}
        actions={
          canRequest ? (
            <Button
              disabled={pending}
              onClick={() => {
                setNewFailure(null);
                setNewOpen(true);
              }}
            >
              <Icon name="plus" className="size-4" />새 요청
            </Button>
          ) : null
        }
      />
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={decision.resultRef}>
          {message.text}
        </Notice>
      ) : null}
      <div
        className={`grid items-start gap-stack ${requests.length || selected ? 'lg:grid-cols-master-detail' : ''}`}
      >
        <RequestList
          requests={requests}
          accounts={accounts}
          selfAccountId={selfAccountId}
          status={status}
          nextPage={nextPage}
          selectedId={selected?.id ?? null}
          onSelect={(requestId) => {
            decision.clearFailure();
            toDetail.current = requestId !== selected?.id;
            setSelectedId(requestId);
          }}
        />
        {selected ? (
          <RequestDetail
            key={selected.id}
            headingRef={detailRef}
            request={selected}
            accounts={accounts}
            self={selected.requestedByAccountId === selfAccountId}
            canApprove={canApprove}
            canCancel={canRequest && selected.requestedByAccountId === selfAccountId}
            pending={pending || decision.rereading || gone}
            failure={decision.failure}
            failureRef={decision.failureRef}
            onDecide={(approve, reason) => void decide(selected, approve, reason)}
            onCancel={() => void cancel(selected)}
          />
        ) : requests.length ? (
          <Card id="access-detail">
            <p className="text-body text-fg-description">왼쪽 목록에서 요청을 고르세요.</p>
          </Card>
        ) : null}
      </div>
      {newOpen ? (
        <NewRequestDrawer
          roles={roles}
          accounts={accounts}
          pending={pending}
          failure={newFailure}
          onSubmit={(event) => void create(event)}
          onClose={() => setNewOpen(false)}
        />
      ) : null}
    </>
  );
}
