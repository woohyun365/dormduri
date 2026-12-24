import { Suspense } from 'react';
import {
  authEventDailyResponseSchema,
  authEventListResponseSchema,
  type AuthEventDailyResponse,
} from '@repo/shared/backoffice';
import { authEventPeriod, readAuthEventAddress } from '@/screens/users/auth-event-address';
import {
  AuthEventCharts,
  AuthEventChartsUnread,
  AuthEventChartsWaiting,
} from '@/screens/users/AuthEventCharts';
import { AuthEventsScreen } from '@/screens/users/AuthEventsScreen';
import { readBackoffice, type PageRead } from '@/server/backoffice-read';
import { flatSearchParams, pageCursorOf, toSearchParams } from '@/server/page-query';
import { BackofficeUnavailableError, hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function AuthEventsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:user:read')) {
    return <Forbidden title="인증 사건" />;
  }
  const query = flatSearchParams(await searchParams);
  const address = readAuthEventAddress(query);
  const period = authEventPeriod(address.days, new Date());
  const dates = `${period.from}~${period.to}`;
  const list = await readBackoffice(
    '/users/auth-events',
    authEventListResponseSchema,
    toSearchParams({ ...period, type: address.type, ...pageCursorOf(query) }),
  );
  if (list.kind === 'forbidden') {
    return <Forbidden title="인증 사건" />;
  }
  return (
    <AuthEventsScreen
      address={address}
      period={dates}
      list={list.data}
      charts={
        // Counting takes longer than the list, so the page does not wait for it. Other dates start another wait.
        <Suspense key={dates} fallback={<AuthEventChartsWaiting />}>
          <DailyCounts period={period} />
        </Suspense>
      }
    />
  );
}

async function DailyCounts({
  period,
}: {
  readonly period: { readonly from: string; readonly to: string };
}) {
  let daily: PageRead<AuthEventDailyResponse>;
  try {
    daily = await readBackoffice(
      '/users/auth-events/daily',
      authEventDailyResponseSchema,
      toSearchParams(period),
    );
  } catch (error) {
    if (error instanceof BackofficeUnavailableError) return <AuthEventChartsUnread />;
    throw error;
  }
  return daily.kind === 'ok' ? <AuthEventCharts daily={daily.data} /> : <AuthEventChartsUnread />;
}
