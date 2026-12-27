'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import type { AccountRefusal, AccountResult } from '@/auth/api';
import { memoryLogin, recall, remember, type Keep, type MemoryLogin } from '@/auth/pageMemory';
import { afterSkeleton } from '@/hooks/skeletonRest';
import { useMemoryLogin } from '@/hooks/usePageRead';
import { nextToRead, SEASON_PAGE, type MoreRead, type SeasonPages } from '@/screens/safety';
import { safetyApi } from '../api/safetyApi';

/** One season's list: its read, or what was read with how many of its records are shown. */
export type SeasonRead =
  | { readonly status: 'loading' | 'unavailable' }
  | {
      readonly status: 'ready';
      readonly pages: SeasonPages;
      readonly shown: number;
      readonly more: MoreRead;
      /** What the tab kept for this login, not read by this page yet; `failed` once that read failed. */
      readonly kept?: MemoryLogin;
      readonly failed?: true;
      readonly retrying?: true;
    };

/** The first records of every season read in this tab. */
const seasonsKeep: Keep<ReadonlyMap<string, SeasonPages>> = { name: 'records:seasons' };
const keptSeasons = () => recall(seasonsKeep)?.value ?? new Map<string, SeasonPages>();

function lastSeasons(): ReadonlyMap<string, SeasonRead> {
  const kept = memoryLogin();
  return new Map(
    [...keptSeasons()].map(([season, pages]) => [
      season,
      { status: 'ready', pages, shown: SEASON_PAGE, more: 'idle', kept } as const,
    ]),
  );
}

// Reads a season's two lists on until `count` records can be shown in one order, or both are at their end.
async function readUntil(
  season: string,
  from: SeasonPages | null,
  count: number,
  signal: AbortSignal,
): Promise<AccountResult<SeasonPages>> {
  let pages = from;
  if (!pages) {
    const [reports, measures] = await Promise.all([
      safetyApi.endedReports(season, undefined, signal),
      safetyApi.endedMeasures(season, undefined, signal),
    ]);
    if (!reports.ok) return reports;
    if (!measures.ok) return measures;
    pages = { reports: reports.data, measures: measures.data };
  }
  for (;;) {
    const list = nextToRead(pages, count);
    if (list === null) return { ok: true, data: pages };
    const cursor = pages[list].pageInfo.nextCursor ?? undefined;
    if (list === 'reports') {
      const answer = await safetyApi.endedReports(season, cursor, signal);
      if (!answer.ok) return answer;
      const { items, pageInfo } = answer.data;
      pages = { ...pages, reports: { items: [...pages.reports.items, ...items], pageInfo } };
    } else {
      const answer = await safetyApi.endedMeasures(season, cursor, signal);
      if (!answer.ok) return answer;
      const { items, pageInfo } = answer.data;
      pages = { ...pages, measures: { items: [...pages.measures.items, ...items], pageInfo } };
    }
  }
}

// The ended records of each season, read when its line opens and twenty more at a time. Leaving the page stops them. What the
// tab kept of a season shows until that read is answered, and under its failure when it fails.
export function useSeasonRecords(onRefused: (refusal: AccountRefusal) => boolean) {
  const login = useMemoryLogin();
  const [all, setSeasons] = useState(lastSeasons);
  // Without what was kept for a login that is over; one whose read had failed is read again from its line.
  const seasons = new Map(
    [...all].flatMap(([season, read]): [string, SeasonRead][] => {
      if (read.status !== 'ready' || read.kept === undefined || read.kept === login)
        return [[season, read]];
      return read.failed && !read.retrying ? [[season, { status: 'unavailable' }]] : [];
    }),
  );
  const leaving = useRef<AbortController | null>(null);
  const reading = useRef(new Map<string, Promise<SeasonPages | null>>());
  // With the drawing itself: a press made as soon as the page is drawn reads too.
  useLayoutEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, []);

  const put = (season: string, next: (current: SeasonRead | undefined) => SeasonRead) =>
    setSeasons((current) => new Map(current).set(season, next(current.get(season))));

  /** Reads a season's first records, unless this page has them; again after a failed read. */
  async function open(season: string) {
    const signal = leaving.current?.signal;
    const current = seasons.get(season);
    const kept = current?.status === 'ready' && current.kept !== undefined;
    if (!signal || reading.current.has(season)) return;
    if (current && current.status !== 'unavailable' && !kept) return;
    if (!kept) put(season, () => ({ status: 'loading' }));
    else if (current.failed) put(season, () => ({ ...current, retrying: true }));
    const asked = memoryLogin();
    const read = readUntil(season, null, SEASON_PAGE, signal).catch(() => null);
    reading.current.set(
      season,
      read.then((answer) => (answer?.ok ? answer.data : null)),
    );
    const answer = await read;
    if (signal.aborted) return;
    if (answer?.ok) remember(seasonsKeep, new Map(keptSeasons()).set(season, answer.data), asked);
    afterSkeleton(() => {
      reading.current.delete(season);
      if (signal.aborted) return;
      if (answer?.ok) {
        const pages = answer.data;
        put(season, (shown) => ({
          status: 'ready',
          pages,
          shown: SEASON_PAGE,
          more: shown?.status === 'ready' && shown.more === 'pending' ? 'pending' : 'idle',
        }));
      } else if (!answer || !onRefused(answer)) {
        put(season, (shown) =>
          shown?.status === 'ready' && shown.kept === memoryLogin()
            ? { ...shown, failed: true, retrying: undefined }
            : { status: 'unavailable' },
        );
      }
    });
  }

  /** Shows the next records of a season, reading on when what was read is not enough. */
  async function showMore(season: string) {
    const signal = leaving.current?.signal;
    const current = seasons.get(season);
    if (!signal || current?.status !== 'ready' || current.more === 'pending') return;
    const shown = current.shown + SEASON_PAGE;
    const more = (at: MoreRead) =>
      put(season, (read) => (read?.status === 'ready' ? { ...read, more: at } : (read ?? current)));
    more('pending');
    const kept = current.kept !== undefined;
    if (kept) void open(season);
    // Onto the season's first records as this page read them. What the tab kept is not read on from: when they cannot be
    // read, it stays under that failure.
    const own = await reading.current.get(season);
    const first = own ?? (kept ? null : current.pages);
    const answer = first && (await readUntil(season, first, shown, signal).catch(() => null));
    if (signal.aborted) return;
    if (answer?.ok) {
      const pages = answer.data;
      put(season, () => ({ status: 'ready', pages, shown, more: 'idle' }));
    } else if (!answer || !onRefused(answer)) more('failed');
  }

  return { seasons, open, showMore };
}
