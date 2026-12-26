type Bucket = {
  count: number;
  windowStartMs: number;
};

type StoredBucket = Bucket & { windowMs: number };

/** The least time between two drops of ended keys. Only a read drops them, so without reads they stay. */
const SWEEP_INTERVAL_MS = 60_000;

/**
 * Instance-local counts per key in fixed windows. A key whose window ended counts from zero again, and reads drop such
 * keys on an interval, so the map holds the keys of the last windows and not every key since the process started.
 */
export class FixedWindowBuckets {
  private readonly buckets = new Map<string, StoredBucket>();
  private nextSweepAtMs = 0;

  /** The bucket of the key's running window, or an empty one that starts now. Nothing is stored. */
  read(key: string, windowMs: number, nowMs: number): Bucket {
    this.sweepIfDue(nowMs);
    const current = this.buckets.get(key);
    return !current || nowMs - current.windowStartMs >= windowMs
      ? { count: 0, windowStartMs: nowMs }
      : current;
  }

  /** Counts one more in a bucket that `read` returned. */
  add(key: string, windowMs: number, bucket: Bucket) {
    this.buckets.set(key, {
      count: bucket.count + 1,
      windowStartMs: bucket.windowStartMs,
      windowMs,
    });
  }

  clear() {
    this.buckets.clear();
    this.nextSweepAtMs = 0;
  }

  get size() {
    return this.buckets.size;
  }

  private sweepIfDue(nowMs: number) {
    if (nowMs < this.nextSweepAtMs) return;
    this.nextSweepAtMs = nowMs + SWEEP_INTERVAL_MS;
    for (const [key, bucket] of this.buckets) {
      if (nowMs - bucket.windowStartMs >= bucket.windowMs) this.buckets.delete(key);
    }
  }
}
