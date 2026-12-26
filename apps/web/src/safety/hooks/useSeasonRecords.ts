'use client';

import { useEffect, useRef, useState } from 'react';
import type { AccountRefusal, AccountResult } from '@/auth/api';
import { afterSkeleton } from '@/hooks/skeletonRest';
import { SLOW_READ_MS } from '@/hooks/usePageRead';
import { nextToRead, SEASON_PAGE, type MoreRead, type SeasonPages } from '@/screens/safety';
import { safetyApi } from '../api/safetyApi';

/** One season's list: its read, or what was read with how many of its records are shown. */
export type SeasonRead =
  | { readonly status: 'loading' | 'slow' | 'unavailable' }
  | {
      readonly status: 'ready';
      readonly pages: SeasonPages;
      readonly shown: number;
      readonly more: MoreRead;
    };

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

// The ended records of each season, read when its line opens and twenty more at a time. Leaving the page stops them.
export function useSeasonRecords(onRefused: (refusal: AccountRefusal) => boolean) {
  const [seasons, setSeasons] = useState<ReadonlyMap<string, SeasonRead>>(new Map());
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    return () => controller.abort();
  }, []);

  const put = (season: string, next: (current: SeasonRead | undefined) => SeasonRead) =>
    setSeasons((all) => new Map(all).set(season, next(all.get(season))));

  /** Reads a season's first records; again after a failed read. */
  async function open(season: string) {
    const signal = leaving.current?.signal;
    const current = seasons.get(season);
    if (!signal || (current && current.status !== 'unavailable')) return;
    put(season, () => ({ status: 'loading' }));
    const slow = setTimeout(() => {
      if (!signal.aborted) put(season, () => ({ status: 'slow' }));
    }, SLOW_READ_MS);
    const answer = await readUntil(season, null, SEASON_PAGE, signal).catch(() => null);
    clearTimeout(slow);
    afterSkeleton(() => {
      if (signal.aborted) return;
      if (answer?.ok) {
        const pages = answer.data;
        put(season, () => ({ status: 'ready', pages, shown: SEASON_PAGE, more: 'idle' }));
      } else if (!answer || !onRefused(answer)) put(season, () => ({ status: 'unavailable' }));
    });
  }

  /** Shows the next records of a season, reading on when what was read is not enough. */
  async function showMore(season: string) {
    const signal = leaving.current?.signal;
    const current = seasons.get(season);
    if (!signal || current?.status !== 'ready' || current.more === 'pending') return;
    const shown = current.shown + SEASON_PAGE;
    put(season, () => ({ ...current, more: 'pending' }));
    const answer = await readUntil(season, current.pages, shown, signal).catch(() => null);
    if (signal.aborted) return;
    if (answer?.ok) {
      const pages = answer.data;
      put(season, () => ({ status: 'ready', pages, shown, more: 'idle' }));
    } else if (!answer || !onRefused(answer)) put(season, () => ({ ...current, more: 'failed' }));
  }

  return { seasons, open, showMore };
}
