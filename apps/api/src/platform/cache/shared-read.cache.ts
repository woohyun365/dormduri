interface KeptRead {
  /** On the monotonic clock (`performance.now()`). */
  endsAtMs: () => number;
  value: Promise<unknown>;
}

/** Ends the reuse of the answer being read earlier than the time limit. A later time than the limit changes nothing. */
export type EndReuseAt = (monotonicMs: number) => void;

/**
 * Answers kept in this process by key. Requests for the same key share one read, also while it is under way. The time
 * counts from the start of the read on the monotonic clock, so an answer is never older than the limit. A failed read is
 * not kept. Over the entry limit the answer read first goes first.
 */
export class SharedReadCache {
  private readonly entries = new Map<string, KeptRead>();

  constructor(private readonly limits: { ttlMs: number; maxEntries: number }) {}

  read<T>(key: string, load: (endReuseAt: EndReuseAt) => Promise<T>): Promise<T> {
    const nowMs = performance.now();
    const kept = this.entries.get(key);
    if (kept && nowMs < kept.endsAtMs()) {
      return kept.value as Promise<T>;
    }

    let endsAtMs = nowMs + this.limits.ttlMs;
    const value = load((monotonicMs) => {
      endsAtMs = Math.min(endsAtMs, monotonicMs);
    });
    const entry: KeptRead = { endsAtMs: () => endsAtMs, value };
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

  clear(): void {
    this.entries.clear();
  }

  private dropOldestWhenFull(): void {
    if (this.entries.size < this.limits.maxEntries) return;
    const oldestKey = this.entries.keys().next().value;
    if (oldestKey !== undefined) this.entries.delete(oldestKey);
  }
}
