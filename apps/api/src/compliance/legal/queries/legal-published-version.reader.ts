import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { LegalDocumentKind } from '@repo/legal-contract';
import { legalEffectiveInstant, toLegalKstDate } from '@repo/legal-util';
import {
  DOMAIN_METRICS_PORT,
  type DomainMetricsPort,
} from '#platform/observability/metrics/domain-metrics.port.js';
import { errorType } from '#platform/observability/logging/error-type.js';
import legalConfig from '../config/legal.config.js';
import { toLegalVersion, type LegalVersion } from '../domain/legal-version.js';
import { legalErrors } from '../errors/legal.errors.js';
import {
  LEGAL_DOCUMENT_READS_METRIC,
  type LegalReadEndpoint,
  type LegalReadOutcome,
  type LegalReadSource,
} from '../observability/legal-metric.definitions.js';
import { LegalDocumentRepository } from '../repositories/legal-document.repository.js';

interface KindSnapshot {
  readonly versions: readonly LegalVersion[];
  readonly databaseNow: Date;
  /** `performance.now()` when `databaseNow` was read: a monotonic clock, unlike the server wall clock. */
  readonly monotonicMs: number;
  /** `performance.now()` until which a reading answers from this snapshot without the database. */
  readonly reuseUntilMs: number;
}

/** One database read that concurrent readings of the same kinds wait on together. */
interface DatabaseRead {
  readonly result: Promise<Map<LegalDocumentKind, KindSnapshot>>;
  readonly progress: { step: ReadStep };
  /** `performance.now()` when the read misses its limit: every request that waits on it gives it up then. */
  readonly deadlineMs: number;
}

export interface LegalPublishedRead {
  readonly endpoint: LegalReadEndpoint;
  readonly source: LegalReadSource;
  versionsOf(kind: LegalDocumentKind): readonly LegalVersion[];
  /** The clock the version state is computed with: the database time, or for reused and memory answers the last database time plus the monotonic time since. */
  nowOf(kind: LegalDocumentKind): Date;
}

/**
 * Reads published versions for public legal reading and keeps the last successful read of each kind in
 * process memory. When the database read fails it answers from memory with the same calculation, so
 * a scheduled version still takes effect on time; with nothing in memory it fails with 503. A failed
 * read logs its step and error class and code (never the driver message). Versions
 * change only through an approval, which needs the database, so a memory answer stays correct
 * (single user API instance, docs/architecture/backend/runtime-composition-and-process-state.md).
 *
 * Every rendered public page reads here, so a burst of requests would be a burst of database reads (D-LC17). For a
 * short window after a database read (`LEGAL_PUBLIC_READ_REUSE_WINDOW_MS`, 0 turns it off) readings of the same kinds
 * answer from that read (source `reused`), and readings that arrive while a database read of the same kinds is under
 * way wait on it until that read's limit, counted from its start; a reading that arrives after the limit starts a new
 * read. The window never reaches past the next 00:00 KST after the database time, when a version can take effect, so a
 * version still takes effect on time; a newly approved or withdrawn version shows at most a window late.
 */
type ReadStep = 'database_time' | 'published_versions' | 'version_rows';

const DAY_MS = 24 * 60 * 60 * 1_000;

/** The next 00:00 KST after an instant: the next moment the version state of a kind can change on its own. */
function nextKstMidnight(instant: Date): Date {
  const today = Date.parse(`${toLegalKstDate(instant)}T00:00:00.000Z`);
  return legalEffectiveInstant(new Date(today + DAY_MS).toISOString().slice(0, 10));
}

/**
 * The longest a public reading waits for the database before it answers from memory. It is shorter than the Web
 * request timeout (3 s, apps/web/src/legal/api/legal-document.server.ts), so a database that stops answering never
 * makes the Web give up on an API that still holds the versions.
 */
export const LEGAL_DATABASE_READ_TIMEOUT_MS = 1_500;

class LegalDatabaseReadTimeout extends Error {
  override readonly name = 'LegalDatabaseReadTimeout';
}

/** Error class and its code (a Prisma code or a SQLSTATE) only: a driver message can carry query values. */
function describeReadFailure(error: unknown): { errorType: string; errorCode: string } {
  const code =
    error !== null && typeof error === 'object' && 'code' in error
      ? (error as { code?: unknown }).code
      : undefined;
  return {
    errorType: errorType(error),
    errorCode: typeof code === 'string' && /^[A-Z0-9]{4,8}$/u.test(code) ? code : 'none',
  };
}

@Injectable()
export class LegalPublishedVersionReader {
  private readonly logger = new Logger(LegalPublishedVersionReader.name);
  private readonly snapshots = new Map<LegalDocumentKind, KindSnapshot>();
  /** Database reads under way, by their sorted kinds; only with a reuse window. */
  private readonly databaseReads = new Map<string, DatabaseRead>();
  private readonly reuseWindowMs: number;

  constructor(
    private readonly repository: LegalDocumentRepository,
    @Inject(DOMAIN_METRICS_PORT) private readonly metrics: DomainMetricsPort,
    @Inject(legalConfig.KEY)
    config: Pick<ConfigType<typeof legalConfig>, 'publicReadReuseWindowMs'>,
  ) {
    this.reuseWindowMs = config.publicReadReuseWindowMs;
  }

  async read(
    kinds: readonly LegalDocumentKind[],
    endpoint: LegalReadEndpoint,
  ): Promise<LegalPublishedRead> {
    const reusable = this.reusableSnapshots(kinds);
    if (reusable) {
      return this.answer(endpoint, 'reused', reusable);
    }

    let fresh: Map<LegalDocumentKind, KindSnapshot> | null;
    const databaseRead = this.databaseReadOf(kinds);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // A read that misses its limit is given up by every request waiting on it; its late result is not used.
      fresh = await Promise.race([
        databaseRead.result,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new LegalDatabaseReadTimeout()),
            Math.max(0, Math.ceil(databaseRead.deadlineMs - performance.now())),
          );
        }),
      ]);
    } catch (error) {
      const fallback = kinds.every((kind) => this.snapshots.has(kind)) ? 'memory' : 'unavailable';
      const { errorType, errorCode } = describeReadFailure(error);
      this.logger.warn(
        `[LegalPublishedVersionReader] database read failed endpoint=${endpoint} step=${databaseRead.progress.step} kinds=${kinds.join(',')} errorType=${errorType} errorCode=${errorCode} fallback=${fallback}`,
      );
      fresh = null;
    } finally {
      clearTimeout(timer);
    }

    if (fresh) {
      for (const [kind, snapshot] of fresh) {
        // A read that started earlier can finish later; memory keeps the newest database time.
        const held = this.snapshots.get(kind);
        if (!held || held.databaseNow.getTime() <= snapshot.databaseNow.getTime()) {
          this.snapshots.set(kind, snapshot);
        }
      }
      return this.answer(endpoint, 'database', fresh);
    }

    const held = new Map<LegalDocumentKind, KindSnapshot>();
    for (const kind of kinds) {
      const snapshot = this.snapshots.get(kind);
      if (!snapshot) {
        this.record(endpoint, 'memory', 'unavailable');
        throw legalErrors.documentsUnavailable();
      }
      held.set(kind, snapshot);
    }
    return this.answer(endpoint, 'memory', held);
  }

  /**
   * The held snapshots of every kind when all are inside their reuse window, else null. Without a window a snapshot's
   * window ends when it is read, so nothing is reused.
   */
  private reusableSnapshots(
    kinds: readonly LegalDocumentKind[],
  ): Map<LegalDocumentKind, KindSnapshot> | null {
    const nowMs = performance.now();
    const held = new Map<LegalDocumentKind, KindSnapshot>();
    for (const kind of kinds) {
      const snapshot = this.snapshots.get(kind);
      if (!snapshot || nowMs >= snapshot.reuseUntilMs) {
        return null;
      }
      held.set(kind, snapshot);
    }
    return held;
  }

  /**
   * The database read of these kinds under way and inside its limit, or a new one. Without a reuse window every request
   * reads alone. A read past its limit is not joined, so a read that never settles does not hold later requests.
   */
  private databaseReadOf(kinds: readonly LegalDocumentKind[]): DatabaseRead {
    const start = (): DatabaseRead => {
      const progress: { step: ReadStep } = { step: 'database_time' };
      const deadlineMs = performance.now() + LEGAL_DATABASE_READ_TIMEOUT_MS;
      return { result: this.readFromDatabase(kinds, progress), progress, deadlineMs };
    };
    if (this.reuseWindowMs <= 0) {
      return start();
    }
    const key = [...kinds].sort().join(',');
    const underWay = this.databaseReads.get(key);
    if (underWay && performance.now() < underWay.deadlineMs) {
      return underWay;
    }
    const databaseRead = start();
    this.databaseReads.set(key, databaseRead);
    const forget = () => {
      if (this.databaseReads.get(key) === databaseRead) {
        this.databaseReads.delete(key);
      }
    };
    databaseRead.result.then(forget, forget);
    return databaseRead;
  }

  private async readFromDatabase(
    kinds: readonly LegalDocumentKind[],
    progress: { step: ReadStep },
  ): Promise<Map<LegalDocumentKind, KindSnapshot>> {
    const databaseNow = await this.repository.getDatabaseNow();
    // The monotonic time of the database time, so the reader's clock does not lag by the version query.
    const monotonicMs = performance.now();
    progress.step = 'published_versions';
    const records = await this.repository.listPublishedVersions(kinds, databaseNow);
    progress.step = 'version_rows';
    // The window ends at the next 00:00 KST on the reader's clock (database time plus monotonic time since).
    const reuseUntilMs =
      monotonicMs +
      Math.min(this.reuseWindowMs, nextKstMidnight(databaseNow).getTime() - databaseNow.getTime());
    const versionsByKind = new Map<LegalDocumentKind, LegalVersion[]>(
      kinds.map((kind) => [kind, []]),
    );
    for (const record of records) {
      versionsByKind.get(record.kind)?.push(toLegalVersion(record));
    }
    return new Map(
      [...versionsByKind].map(([kind, versions]) => [
        kind,
        { versions, databaseNow, monotonicMs, reuseUntilMs },
      ]),
    );
  }

  /** One read outcome per request, after the response is decided. */
  record(endpoint: LegalReadEndpoint, source: LegalReadSource, outcome: LegalReadOutcome): void {
    this.metrics.incrementCounter({
      name: LEGAL_DOCUMENT_READS_METRIC,
      labels: { endpoint, source, outcome },
    });
  }

  private answer(
    endpoint: LegalReadEndpoint,
    source: LegalReadSource,
    snapshots: ReadonlyMap<LegalDocumentKind, KindSnapshot>,
  ): LegalPublishedRead {
    const snapshotOf = (kind: LegalDocumentKind) => {
      const snapshot = snapshots.get(kind);
      if (!snapshot) {
        throw new Error(`[LegalPublishedVersionReader] ${kind} was not read`);
      }
      return snapshot;
    };
    return {
      endpoint,
      source,
      versionsOf: (kind) => snapshotOf(kind).versions,
      nowOf: (kind) => {
        const snapshot = snapshotOf(kind);
        if (source === 'database') {
          return snapshot.databaseNow;
        }
        const elapsedMs = Math.max(0, performance.now() - snapshot.monotonicMs);
        return new Date(snapshot.databaseNow.getTime() + elapsedMs);
      },
    };
  }
}
