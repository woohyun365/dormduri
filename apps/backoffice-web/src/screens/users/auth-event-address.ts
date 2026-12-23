import type { Route } from 'next';
import { z } from 'zod';
import type { PageCursor } from '@repo/shared/backoffice';
import { formatKstShort } from '@/ui/format';
import { EVENT_TYPES } from './member-labels';

/** The periods the screen offers, in days up to today. */
export const EVENT_PERIODS = [7, 30, 90] as const;
export type EventPeriod = (typeof EVENT_PERIODS)[number];
export type AuthEventAddress = { readonly days: EventPeriod; readonly type?: string };

const addressSchema = z.object({
  days: z.enum(['7', '30', '90']).default('30'),
  type: z.enum(EVENT_TYPES).optional(),
});

/** An address the screen does not know opens the last 30 days. */
export function readAuthEventAddress(params: Record<string, string>): AuthEventAddress {
  const parsed = addressSchema.safeParse(params);
  if (!parsed.success) return { days: 30 };
  const { days, type } = parsed.data;
  return { days: Number(days) as EventPeriod, ...(type ? { type } : {}) };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const kstDate = (time: number) => formatKstShort(new Date(time).toISOString()).slice(0, 10);

/** The first and last day of the period in Korea time, both counted, up to today. */
export function authEventPeriod(days: EventPeriod, now: Date): { from: string; to: string } {
  return { from: kstDate(now.getTime() - (days - 1) * DAY_MS), to: kstDate(now.getTime()) };
}

export function authEventHref({ days, type }: AuthEventAddress, page?: PageCursor): Route {
  const query = new URLSearchParams({
    days: String(days),
    ...(type ? { type } : {}),
    ...page,
  });
  return `/users/auth-events?${query.toString()}` as Route;
}
