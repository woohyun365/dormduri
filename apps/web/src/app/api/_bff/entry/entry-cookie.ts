import type { NextRequest, NextResponse } from 'next/server';
import {
  ENTRY_SOURCE_COOKIE_DAYS,
  ENTRY_SOURCE_COOKIE_NAME,
  addDays,
  entrySignalActionSchema,
  entrySourceSchema,
  type EntrySignalAction,
  type EntrySource,
} from '@repo/product-metrics-contract';
import { normalizeWebRuntimeMode } from '@/config/env';
import { koreanDay } from '@/observability/entry/korean-day';

/**
 * What a browser that is not logged in keeps between its signals: the entry source, the day it was decided on, and the
 * steps counted on the last day one was. Names of closed lists and days alone, so it says nothing of who the visitor is.
 */
export type KeptEntry = Readonly<{
  source: EntrySource;
  decidedOn: string;
  countedOn: string;
  actions: readonly EntrySignalAction[];
}>;

const NO_LINK = '-';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const isProduction = () => normalizeWebRuntimeMode(process.env.NODE_ENV) === 'production';
// The `__Host-` name needs Secure, which a local page over http does not have.
const cookieName = () =>
  isProduction() ? ENTRY_SOURCE_COOKIE_NAME : ENTRY_SOURCE_COOKIE_NAME.replace('__Host-', '');
const cookieOptions = () =>
  ({ httpOnly: true, secure: isProduction(), sameSite: 'lax', path: '/' }) as const;

// Read the way `addDays` reads it, which throws for a day that is none. A date alone is read in more ways than that.
const isDay = (value: string) =>
  DAY.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && addDays(value, 0) === value;

function parse(value: string): KeptEntry | null {
  const [channel, entryPage, linkId, decidedOn, countedOn, steps, ...rest] = value.split('.');
  if (!decidedOn || !countedOn || !steps || rest.length > 0) return null;
  const source = entrySourceSchema.safeParse({
    channel,
    entryPage,
    linkId: linkId === NO_LINK ? null : linkId,
  });
  const actions = entrySignalActionSchema.array().safeParse(steps.split('~'));
  if (!source.success || !actions.success || !isDay(decidedOn) || !isDay(countedOn)) return null;
  return { source: source.data, decidedOn, countedOn, actions: actions.data };
}

/** The kept entry; null for none, one that cannot be read, one with days that cannot be and one that has run out. */
export function readEntryCookie(request: NextRequest): KeptEntry | null {
  const kept = parse(request.cookies.get(cookieName())?.value ?? '');
  if (!kept) return null;
  const today = koreanDay();
  const inOrder = kept.decidedOn <= kept.countedOn && kept.countedOn <= today;
  return inOrder && today < addDays(kept.decidedOn, ENTRY_SOURCE_COOKIE_DAYS) ? kept : null;
}

/** Writing again does not put off the end: it is counted from the day the source was decided on. */
export function setEntryCookie(response: NextResponse, kept: KeptEntry): void {
  const { source, decidedOn, countedOn, actions } = kept;
  response.cookies.set({
    ...cookieOptions(),
    name: cookieName(),
    value: [
      source.channel,
      source.entryPage,
      source.linkId ?? NO_LINK,
      decidedOn,
      countedOn,
      actions.join('~'),
    ].join('.'),
    expires: new Date(`${addDays(decidedOn, ENTRY_SOURCE_COOKIE_DAYS)}T00:00:00+09:00`),
  });
}

export function hasEntryCookie(request: NextRequest): boolean {
  return request.cookies.has(cookieName());
}

export function clearEntryCookie(response: NextResponse): void {
  response.cookies.set({ ...cookieOptions(), name: cookieName(), value: '', maxAge: 0 });
}
