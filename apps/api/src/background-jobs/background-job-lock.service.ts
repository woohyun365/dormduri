import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import databaseConfig from '../platform/database/database.config.js';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '../platform/observability/metrics/domain-metrics.port.js';
import { MetricsScrapeGate } from '../platform/observability/metrics/metrics-scrape-gate.service.js';

/** The database session that carries the lock; the LISTEN connection of this instance gives it. */
export interface BackgroundJobLockSession {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

/** What a scheduled job asks before a run. */
export interface BackgroundJobLock {
  /** False while another API holds the lock, while this one hands it over, and while its session is down. */
  canStart(): boolean;
  /** Counts a run in progress: the hand-over releases the lock only after every tracked run ended. */
  track(run: Promise<unknown>): void;
  /**
   * An enabled job asks for the lock when it starts; an API none of whose jobs is enabled leaves it to the others.
   * `onAcquired` runs each time this instance takes the lock from now on.
   */
  join(onAcquired?: () => void): void;
}

export const BACKGROUND_JOB_LOCK_RETRY_MS = 1_000;
/** After a hand-over this instance leaves the lock to the other API for this long. */
export const BACKGROUND_JOB_LOCK_HAND_OVER_HOLD_OFF_MS = 90_000;

// The lock space is one database, so the runtime schema is part of the key: a local slot or a test sandbox on
// another schema of the same database keeps its own lock.
const LOCK_NAMESPACE = 'api-background-jobs';
const TRY_LOCK_SQL = 'SELECT pg_try_advisory_lock(hashtext($1), hashtext($2)) AS "locked"';
const UNLOCK_SQL = 'SELECT pg_advisory_unlock(hashtext($1), hashtext($2))';

/**
 * Lets one API of a runtime schema run the scheduled jobs. A deploy starts the new API while the old one still
 * serves, so both would otherwise sweep and dispatch at once. The lock is a session advisory lock on the LISTEN
 * connection: PostgreSQL frees it when that session ends, so a process that died leaves nothing behind. An API
 * without the lock asks again every second.
 */
@Injectable()
export class BackgroundJobLockService implements BackgroundJobLock {
  private readonly logger = new Logger('BackgroundJobLock');
  private readonly key: readonly [string, string];
  private readonly activeRuns = new Set<Promise<unknown>>();
  private readonly acquiredListeners: (() => void)[] = [];
  private session: BackgroundJobLockSession | null = null;
  private tryingSession: BackgroundJobLockSession | null = null;
  private wanted = false;
  private held = false;
  private heldElsewhere = false;
  private handOverRun: Promise<void> | null = null;
  private heldOff = false;
  private holdOffTimer: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(databaseConfig.KEY)
    settings: Pick<ConfigType<typeof databaseConfig>, 'runtimeSchema'>,
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics: DomainMetricsPort,
    scrapeGate: MetricsScrapeGate,
  ) {
    this.key = [LOCK_NAMESPACE, settings.runtimeSchema ?? 'public'];
    // Two APIs behind one scrape target would mix their counters, so the one that knows it is not the job owner
    // leaves the answer to the other (infra/observability/gateway/nginx.conf). Not knowing is no reason to refuse.
    scrapeGate.refuseWhile(() => this.heldOff || (!this.held && this.heldElsewhere));
  }

  canStart(): boolean {
    return this.held && this.handOverRun === null;
  }

  track(run: Promise<unknown>): void {
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    this.activeRuns.add(settled);
    void settled.then(() => this.activeRuns.delete(settled));
  }

  join(onAcquired?: () => void): void {
    if (onAcquired) this.acquiredListeners.push(onAcquired);
    if (this.wanted) return;
    this.wanted = true;
    void this.tryAcquire();
  }

  /** A new session is up. Resolves after the first try. */
  async sessionOpened(session: BackgroundJobLockSession): Promise<void> {
    this.sessionLost();
    this.session = session;
    await this.tryAcquire();
  }

  /** The session is gone or about to close; PostgreSQL frees the lock with it. */
  sessionLost(): void {
    if (this.held) this.logger.warn('[BackgroundJobLock] session lost');
    this.session = null;
    this.heldElsewhere = false;
    this.stopRetry();
    this.setHeld(false);
  }

  /**
   * Leaves the scheduled jobs to another API: refuses new runs, waits for the runs in progress, frees the lock and
   * does not take it back for a while. A deploy asks for it with SIGUSR2 (hand-over-signal.ts).
   */
  handOver(): Promise<void> {
    this.handOverRun ??= this.releaseToAnotherApi().finally(() => {
      this.handOverRun = null;
    });
    return this.handOverRun;
  }

  private async releaseToAnotherApi(): Promise<void> {
    this.logger.log(`[BackgroundJobLock] hand-over started activeRuns=${this.activeRuns.size}`);
    while (this.activeRuns.size > 0) await Promise.all(this.activeRuns);

    const session = this.session;
    if (this.held && session) {
      try {
        await session.query(UNLOCK_SQL, [...this.key]);
      } catch (error) {
        if (this.session === session) {
          // The session still has the lock: keep working. The deploy sees no new owner and stops.
          this.logger.warn(`[BackgroundJobLock] release failed errorType=${errorType(error)}`);
          return;
        }
      }
    }
    this.holdOff();
    this.logger.log('[BackgroundJobLock] handed over');
  }

  private holdOff() {
    this.stopRetry();
    this.heldOff = true;
    this.setHeld(false);
    if (this.holdOffTimer) clearTimeout(this.holdOffTimer);
    this.holdOffTimer = setTimeout(() => {
      this.holdOffTimer = null;
      this.heldOff = false;
      void this.tryAcquire();
    }, BACKGROUND_JOB_LOCK_HAND_OVER_HOLD_OFF_MS);
    this.holdOffTimer.unref();
  }

  private async tryAcquire(): Promise<void> {
    const session = this.session;
    if (!session || this.held || !this.mayAcquire()) return;
    // One try at a time: a session that takes the lock twice also has to free it twice.
    if (this.tryingSession === session) return;
    this.tryingSession = session;
    let locked = false;
    try {
      locked = readLocked(await session.query(TRY_LOCK_SQL, [...this.key]));
      if (this.session === session) this.heldElsewhere = !locked;
    } catch (error) {
      this.logger.warn(`[BackgroundJobLock] try failed errorType=${errorType(error)}`);
    } finally {
      if (this.tryingSession === session) this.tryingSession = null;
    }
    // A session that ended meanwhile took the lock with it.
    if (this.session !== session) return;
    if (locked && !this.mayAcquire()) {
      // A hand-over began while the query ran.
      await session.query(UNLOCK_SQL, [...this.key]).catch(() => undefined);
      return;
    }
    if (locked) {
      this.setHeld(true);
      this.logger.log('[BackgroundJobLock] acquired');
      this.notifyAcquired();
      return;
    }
    this.scheduleRetry();
  }

  private mayAcquire() {
    return this.wanted && !this.heldOff && this.handOverRun === null;
  }

  private scheduleRetry() {
    this.stopRetry();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.tryAcquire();
    }, BACKGROUND_JOB_LOCK_RETRY_MS);
    this.retryTimer.unref();
  }

  private stopRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private setHeld(held: boolean) {
    this.held = held;
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.setGauge({ name: 'api_background_job_lock_held', value: held ? 1 : 0 }),
    );
  }

  private notifyAcquired() {
    for (const listener of this.acquiredListeners) {
      try {
        listener();
      } catch (error) {
        this.logger.warn(`[BackgroundJobLock] listener failed errorType=${errorType(error)}`);
      }
    }
  }
}

function readLocked(result: unknown): boolean {
  const rows = (result as { rows?: { locked?: unknown }[] } | undefined)?.rows;
  return rows?.[0]?.locked === true;
}

function errorType(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}
