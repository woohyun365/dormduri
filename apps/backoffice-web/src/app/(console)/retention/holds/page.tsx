import { notFound } from 'next/navigation';
import {
  accountListResponseSchema,
  retentionHoldDetailResponseSchema,
  retentionHoldListQuerySchema,
  retentionHoldListResponseSchema,
  retentionRequestDetailResponseSchema,
  retentionRequestListQuerySchema,
  retentionRequestListResponseSchema,
} from '@repo/shared/backoffice';
import { isHoldRequest } from '@/screens/retention/hold-request';
import { RetentionHoldsScreen, type HoldsView } from '@/screens/retention/RetentionHoldsScreen';
import { readBackoffice, readBackofficeTarget } from '@/server/backoffice-read';
import { flatSearchParams, isUuid, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

const HOLD_QUERY = { active: {}, review: { reviewDue: 'true' } } as const;
const REQUEST_QUERY = {
  pending: { status: 'PENDING' },
  waiting: { waiting: 'true' },
  requests: {},
} as const;
const isHoldView = (view: string): view is keyof typeof HOLD_QUERY =>
  Object.hasOwn(HOLD_QUERY, view);
const isRequestView = (view: string): view is keyof typeof REQUEST_QUERY =>
  Object.hasOwn(REQUEST_QUERY, view);

export default async function RetentionHoldsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  const canHold = hasPermission(session, 'admin:restricted:retention-hold');
  const canApprove = hasPermission(session, 'admin:retention:approve');
  if (!canHold && !canApprove) {
    return <Forbidden title="보존 목록" />;
  }
  // The view and the chosen row are the page's own query (design guide ④); the rest is the API's page cursor.
  const params = flatSearchParams(await searchParams);
  const { view: asked = 'active', hold: chosenHold, request: chosenRequest, ...cursor } = params;
  const view: HoldsView = isHoldView(asked) || isRequestView(asked) ? asked : 'active';
  const chosen = isHoldView(view) ? chosenHold : chosenRequest;
  if (chosen !== undefined && !isUuid(chosen)) notFound();

  const holdQuery = retentionHoldListQuerySchema.safeParse(
    isHoldView(view) ? { ...cursor, ...HOLD_QUERY[view] } : { limit: '1' },
  );
  const requestQuery = retentionRequestListQuerySchema.safeParse(
    isRequestView(view) ? { ...cursor, ...REQUEST_QUERY[view], holds: 'true' } : {},
  );
  if (!holdQuery.success || !requestQuery.success) notFound();
  // Every view shows what waits, so the hold list is read for its counts even where the requests are the rows.
  const [holds, requests, accounts] = await Promise.all([
    readBackoffice(
      '/retention/holds',
      retentionHoldListResponseSchema,
      toSearchParams(holdQuery.data),
    ),
    isRequestView(view)
      ? readBackoffice(
          '/retention/requests',
          retentionRequestListResponseSchema,
          toSearchParams(requestQuery.data),
        )
      : Promise.resolve(null),
    hasPermission(session, 'admin:account:invite')
      ? readBackoffice('/accounts', accountListResponseSchema)
      : Promise.resolve(null),
  ]);
  if (holds.kind === 'forbidden' || requests?.kind === 'forbidden') {
    return <Forbidden title="보존 목록" />;
  }
  const holdRows = isHoldView(view) ? holds.data.holds : [];
  const requestRows = requests?.data.requests.filter(isHoldRequest) ?? [];
  const selectedId = chosen ?? holdRows[0]?.retentionCaseId ?? requestRows[0]?.id;
  const selected = !selectedId
    ? null
    : isHoldView(view)
      ? await readBackofficeTarget(
          `/retention/holds/${selectedId}`,
          retentionHoldDetailResponseSchema,
        )
      : await readBackofficeTarget(
          `/retention/requests/${selectedId}`,
          retentionRequestDetailResponseSchema,
        );
  if (selected?.kind === 'forbidden') {
    return <Forbidden title="보존 목록" />;
  }
  const data = selected?.data ?? null;
  const detail = data && 'request' in data ? data.request : data;
  if (detail && !('hold' in detail) && !isHoldRequest(detail)) notFound();
  return (
    <RetentionHoldsScreen
      view={view}
      holds={holdRows}
      requests={requestRows}
      selected={detail}
      attention={holds.data.attention}
      accounts={accounts?.kind === 'ok' ? accounts.data.accounts : null}
      self={{ id: session.account.id }}
      canHold={canHold}
      canApprove={canApprove}
      nextPage={requests ? requests.data.nextPage : holds.data.nextPage}
      renderedAt={new Date().toISOString()}
    />
  );
}
