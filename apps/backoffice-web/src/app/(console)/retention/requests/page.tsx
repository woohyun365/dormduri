import { notFound } from 'next/navigation';
import {
  accountListResponseSchema,
  retentionRequestDetailResponseSchema,
  retentionRequestListQuerySchema,
  retentionRequestListResponseSchema,
} from '@repo/shared/backoffice';
import { isDisclosureRequest } from '@/screens/retention/disclosure-request';
import { RetentionRequestsScreen } from '@/screens/retention/RetentionRequestsScreen';
import { readBackoffice, readBackofficeTarget } from '@/server/backoffice-read';
import { flatSearchParams, isUuid, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function RetentionRequestsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  const canRequest = hasPermission(session, 'admin:restricted:retained-vault-read');
  const canApprove = hasPermission(session, 'admin:retention:approve');
  if (!canRequest && !canApprove) {
    return <Forbidden title="열람 요청" />;
  }
  // The chosen request is the page's own query (design guide ④); the rest is the API's list query.
  const { request: chosen, ...listParams } = flatSearchParams(await searchParams);
  if (chosen !== undefined && !isUuid(chosen)) notFound();
  const parsed = retentionRequestListQuerySchema.safeParse(listParams);
  // This screen shows requests to open data; the hold requests are not listed here.
  const query = {
    ...(parsed.success ? parsed.data : retentionRequestListQuerySchema.parse({})),
    kind: 'RETENTION_DISCLOSURE' as const,
  };
  const [list, accounts] = await Promise.all([
    readBackoffice(
      '/retention/requests',
      retentionRequestListResponseSchema,
      toSearchParams(query),
    ),
    hasPermission(session, 'admin:account:invite')
      ? readBackoffice('/accounts', accountListResponseSchema)
      : Promise.resolve(null),
  ]);
  if (list.kind === 'forbidden') {
    return <Forbidden title="열람 요청" />;
  }
  const requests = list.data.requests.filter(isDisclosureRequest);
  const selectedId = chosen ?? requests[0]?.id;
  const selected = selectedId
    ? await readBackofficeTarget(
        `/retention/requests/${selectedId}`,
        retentionRequestDetailResponseSchema,
      )
    : null;
  if (selected?.kind === 'forbidden') {
    return <Forbidden title="열람 요청" />;
  }
  const request = selected?.data.request ?? null;
  if (request && !isDisclosureRequest(request)) notFound();
  return (
    <RetentionRequestsScreen
      requests={requests}
      selected={request}
      accounts={accounts?.kind === 'ok' ? accounts.data.accounts : null}
      self={{ id: session.account.id, displayName: session.account.displayName }}
      canRequest={canRequest}
      canApprove={canApprove}
      status={query.status ?? null}
      nextPage={list.data.nextPage}
      renderedAt={new Date().toISOString()}
    />
  );
}
