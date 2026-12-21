import { Injectable } from '@nestjs/common';
import type {
  ListSupportFaqQuery,
  SupportFaqDetailResponse,
  SupportFaqListResponse,
} from '@repo/shared/support';
import { SupportFaqQuery } from '../queries/support-faq.query.js';

/** An edit or an unpublish in the backoffice shows here at the latest after this time (support-communication.md). */
export const SUPPORT_FAQ_CACHE_TTL_MS = 30_000;
/** Every list key (surface by category) fits many times over; article ids come from the request, so the size is bounded. */
export const SUPPORT_FAQ_CACHE_MAX_ENTRIES = 200;

interface CacheEntry {
  expiresAtMs: number;
  value: Promise<unknown>;
}

/**
 * Public FAQ answers kept in this API process, in front of `SupportFaqQuery`. Requests for the same key share one
 * database read, also while it is under way. The time counts from the start of the read on the monotonic clock, so an
 * answer is never older than the limit. A failed read, a missing article included, is not kept.
 */
@Injectable()
export class SupportFaqCache {
  private readonly entries = new Map<string, CacheEntry>();

  constructor(private readonly query: SupportFaqQuery) {}

  list(query: ListSupportFaqQuery): Promise<SupportFaqListResponse> {
    const surface = query.surface ?? 'SUPPORT_CENTER';
    const category = query.category ?? null;
    return this.read(`list:${surface}:${category ?? ''}`, () =>
      this.query.list({ surface, category }),
    );
  }

  get(articleId: string): Promise<SupportFaqDetailResponse> {
    return this.read(`article:${articleId}`, () => this.query.get(articleId));
  }

  /** Forgets every answer. Integration cases share one app and empty the database between them. */
  clear(): void {
    this.entries.clear();
  }

  private read<T>(key: string, load: () => Promise<T>): Promise<T> {
    const nowMs = performance.now();
    const kept = this.entries.get(key);
    if (kept && nowMs < kept.expiresAtMs) {
      return kept.value as Promise<T>;
    }

    const value = load();
    const entry: CacheEntry = { expiresAtMs: nowMs + SUPPORT_FAQ_CACHE_TTL_MS, value };
    this.entries.delete(key);
    this.dropOldestWhenFull();
    this.entries.set(key, entry);
    value.catch(() => {
      if (this.entries.get(key) === entry) {
        this.entries.delete(key);
      }
    });
    return value;
  }

  private dropOldestWhenFull(): void {
    if (this.entries.size < SUPPORT_FAQ_CACHE_MAX_ENTRIES) return;
    const oldestKey = this.entries.keys().next().value;
    if (oldestKey !== undefined) this.entries.delete(oldestKey);
  }
}
