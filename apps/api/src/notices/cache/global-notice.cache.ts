import { Injectable } from '@nestjs/common';
import type {
  GlobalNoticeBannerResponse,
  GlobalNoticeDetailResponse,
  GlobalNoticeListResponse,
  ListGlobalNoticesQuery,
} from '@repo/shared/notices';
import { SharedReadCache } from '../../platform/cache/shared-read.cache.js';
import { GlobalNoticeQuery } from '../queries/global-notice.query.js';
import { GlobalNoticeRepository } from '../repositories/global-notice.repository.js';

/** A withdrawal, an edit or a new publication shows here at the latest after this time (notification-inbox.md). */
export const GLOBAL_NOTICE_CACHE_TTL_MS = 30_000;
/** Every page key at once: the banner, and the first list page by severity (four or none) and limit (1 to 20). */
export const GLOBAL_NOTICE_CACHE_MAX_PAGES = 101;
/** Notice ids come from the request, so details have their own limit and cannot push the pages out. */
export const GLOBAL_NOTICE_CACHE_MAX_DETAILS = 100;

/**
 * Public notice answers kept in this API process, in front of `GlobalNoticeQuery`. An answer also ends when it would
 * change by itself: a page at the next scheduled start and at the first end among its notices, a detail at its end. The
 * time left counts from a database time, so the server clock has no part. A later list page is always read.
 */
@Injectable()
export class GlobalNoticeCache {
  private readonly pages = new SharedReadCache({
    ttlMs: GLOBAL_NOTICE_CACHE_TTL_MS,
    maxEntries: GLOBAL_NOTICE_CACHE_MAX_PAGES,
  });
  private readonly details = new SharedReadCache({
    ttlMs: GLOBAL_NOTICE_CACHE_TTL_MS,
    maxEntries: GLOBAL_NOTICE_CACHE_MAX_DETAILS,
  });

  constructor(
    private readonly query: GlobalNoticeQuery,
    private readonly repository: GlobalNoticeRepository,
  ) {}

  list(query: ListGlobalNoticesQuery): Promise<GlobalNoticeListResponse> {
    if (query.cursor) return this.query.list(query);
    const { limit, severity = null } = query;
    return this.readPage(`list:${severity ?? ''}:${String(limit)}`, () =>
      this.query.list({ limit, severity }),
    );
  }

  banner(): Promise<GlobalNoticeBannerResponse> {
    return this.readPage('banner', () => this.query.banner());
  }

  get(noticeId: string): Promise<GlobalNoticeDetailResponse> {
    return this.details.read(noticeId, async (endReuseAt) => {
      const answer = await this.query.get(noticeId);
      if (answer.notice.expiresAt) {
        const clock = await this.readDatabaseClock();
        endReuseAt(clock.monotonicMsAt(Date.parse(answer.notice.expiresAt)));
      }
      return answer;
    });
  }

  /** Forgets every answer. Integration cases share one app and empty the database between them. */
  clear(): void {
    this.pages.clear();
    this.details.clear();
  }

  private readPage<Page extends { items: { expiresAt: string | null }[] }>(
    key: string,
    load: () => Promise<Page>,
  ): Promise<Page> {
    return this.pages.read(key, async (endReuseAt) => {
      const clock = await this.readDatabaseClock();
      // Not kept in the answer: a schedule cancelled in the meantime must not show at its old start.
      const nextStart = await this.repository.findNextStart({
        after: clock.now,
        until: new Date(clock.now.getTime() + GLOBAL_NOTICE_CACHE_TTL_MS),
      });
      if (nextStart) endReuseAt(clock.monotonicMsAt(nextStart.getTime()));

      const page = await load();
      for (const { expiresAt } of page.items) {
        if (expiresAt) endReuseAt(clock.monotonicMsAt(Date.parse(expiresAt)));
      }
      return page;
    });
  }

  /** Counted from before the read, so a kept answer ends a little before the database time and never after it. */
  private async readDatabaseClock() {
    const askedAtMs = performance.now();
    const now = await this.repository.getDatabaseNow();
    return {
      now,
      monotonicMsAt: (databaseTimeMs: number) => askedAtMs + databaseTimeMs - now.getTime(),
    };
  }
}
