import { Injectable } from '@nestjs/common';
import type {
  ListSupportFaqQuery,
  SupportFaqDetailResponse,
  SupportFaqListResponse,
} from '@repo/shared/support';
import { SharedReadCache } from '../../platform/cache/shared-read.cache.js';
import { SupportFaqQuery } from '../queries/support-faq.query.js';

/** An edit or an unpublish in the backoffice shows here at the latest after this time (support-communication.md). */
export const SUPPORT_FAQ_CACHE_TTL_MS = 30_000;
/** Every list key (surface by category) fits many times over; article ids come from the request, so the size is bounded. */
export const SUPPORT_FAQ_CACHE_MAX_ENTRIES = 200;

/**
 * Public FAQ answers kept in this API process, in front of `SupportFaqQuery`. A missing article is a failed read, so it
 * is not kept.
 */
@Injectable()
export class SupportFaqCache {
  private readonly entries = new SharedReadCache({
    ttlMs: SUPPORT_FAQ_CACHE_TTL_MS,
    maxEntries: SUPPORT_FAQ_CACHE_MAX_ENTRIES,
  });

  constructor(private readonly query: SupportFaqQuery) {}

  list(query: ListSupportFaqQuery): Promise<SupportFaqListResponse> {
    const surface = query.surface ?? 'SUPPORT_CENTER';
    const category = query.category ?? null;
    return this.entries.read(`list:${surface}:${category ?? ''}`, () =>
      this.query.list({ surface, category }),
    );
  }

  get(articleId: string): Promise<SupportFaqDetailResponse> {
    return this.entries.read(`article:${articleId}`, () => this.query.get(articleId));
  }

  /** Forgets every answer. Integration cases share one app and empty the database between them. */
  clear(): void {
    this.entries.clear();
  }
}
