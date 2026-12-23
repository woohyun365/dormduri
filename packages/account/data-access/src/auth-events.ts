import { AuthSecurityEventType } from '@repo/database/enums';
import type { PrismaClient } from '@repo/database/client';
import { countAuthEventsByDay, findAuthEvents, getSignupFunnel } from '@repo/database/sql';
import { firstOfKoreaDays, koreaPeriod } from './korea-days.js';

export type AuthEventClient = Pick<PrismaClient, '$queryRawTyped'>;

/** First and last Korea date (`YYYY-MM-DD`), both counted. */
export interface AuthEventPeriod {
  readonly from: string;
  readonly to: string;
}

export interface AuthEventPage extends AuthEventPeriod {
  readonly type?: string | undefined;
  /** The last row of the previous page. */
  readonly before: { readonly time: Date; readonly id: string } | null;
  readonly limit: number;
}

/** Daily counts of failed logins, lockouts, code requests and mail failures. A day, type and account without events has no row. */
export function countAuthEvents(
  client: AuthEventClient,
  period: AuthEventPeriod,
): Promise<countAuthEventsByDay.Result[]> {
  const { from, until } = koreaPeriod(period);
  return client.$queryRawTyped(countAuthEventsByDay(from, until));
}

/** One page of events of every type, or of one, newest first. A type this version does not know has no events. */
export async function readAuthEventPage(
  client: AuthEventClient,
  { type, before, limit, ...period }: AuthEventPage,
): Promise<findAuthEvents.Result[]> {
  if (type !== undefined && !Object.hasOwn(AuthSecurityEventType, type)) return [];
  const { from, until } = koreaPeriod(period);
  return client.$queryRawTyped(
    findAuthEvents(from, until, type ?? null, before?.time ?? null, before?.id ?? null, limit),
  );
}

/** The members who joined on the last `days` Korea dates, today counted, and the steps they reached by `now`. */
export async function readSignupFunnel(
  client: AuthEventClient,
  { days, now }: { readonly days: number; readonly now: Date },
): Promise<getSignupFunnel.Result> {
  const [funnel] = await client.$queryRawTyped(getSignupFunnel(firstOfKoreaDays(now, days), now));
  if (!funnel) throw new Error('the sign-up funnel query returned no row');
  return funnel;
}
