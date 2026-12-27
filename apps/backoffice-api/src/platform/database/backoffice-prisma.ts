import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { Prisma, PrismaClient } from '@repo/database/client';
import { getCurrentTimestamp } from '@repo/database/sql';

const SCHEMA_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;

export interface BackofficeDatabaseConnection {
  readonly url: string;
  readonly poolMax: number;
  readonly applicationName: string;
}

export type BackofficeTransaction = Prisma.TransactionClient;

export interface TransactionLimits {
  /** Milliseconds to wait for a free connection. */
  readonly maxWait?: number;
  /** Milliseconds one transaction may take. */
  readonly timeout?: number;
}

/**
 * Reads the optional `schema` query parameter (integration suites run in their own schema) and
 * returns the pg connection string without the Prisma-only parameters.
 */
export function splitConnectionUrl(url: string): {
  connectionString: string;
  schema: string | null;
} {
  const parsed = new URL(url);
  const schema = parsed.searchParams.get('schema');
  parsed.searchParams.delete('schema');
  parsed.searchParams.delete('options');
  if (schema !== null && !SCHEMA_IDENTIFIER.test(schema)) {
    throw new Error('backoffice database URL has an invalid schema identifier');
  }
  return { connectionString: parsed.toString(), schema: schema === 'public' ? null : schema };
}

/** How long a query or a transaction waits for a free connection of its pool. */
const CONNECTION_WAIT_MS = 5_000;

function isRetryableConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2034') {
      return true;
    }
    const meta = error.meta as { code?: unknown } | undefined;
    if (error.code === 'P2010' && meta?.code === '40001') {
      return true;
    }
  }
  if (!(error instanceof Error)) return false;
  // A conflict PostgreSQL finds at COMMIT comes from the adapter, with what it is only in the cause.
  const cause = error.cause as { kind?: unknown } | undefined;
  if (cause?.kind === 'TransactionWriteConflict') return true;
  // A raw query reports a deadlock as P2010 with the SQLSTATE only in the message; a model query as P2034.
  return /40001|could not serialize access|Code: `40P01`/u.test(error.message);
}

// PostgreSQL cancels the losing transaction while the winner is still writing its commit, so a retry that starts right
// away can meet the same winner again and spend every attempt inside that one commit. The wait gives that commit time to
// finish, and its random half separates losers that failed at the same moment (the user API waits the same way, #703).
const RETRY_BACKOFF_BASE_MS = 50;

/** The waits between six attempts add up to 1.55 s at most. */
const DEFAULT_ATTEMPTS = 6;
/** Attempts that always run. A later one starts only within the time below, as the BFF gives a whole request ten seconds. */
const SURE_ATTEMPTS = 3;
const LATE_ATTEMPT_WITHIN_MS = 3_000;

/** Wait after the `failedAttempts`-th conflict: 25-50 ms, then twice as long each time. */
function retryDelayMs(failedAttempts: number): number {
  const upperBound = RETRY_BACKOFF_BASE_MS * 2 ** (failedAttempts - 1);
  return (upperBound * (1 + Math.random())) / 2;
}

/**
 * One PrismaClient over its own pg pool. The backoffice API opens three: the runtime client as `dormduri_backoffice`, the
 * cleanup client as `dormduri_backoffice_retention` and, when its settings exist, the disclosure client as
 * `dormduri_backoffice_disclosure` (infra/database/README.md grant 표). Each holds only its LOGIN user's grants, so a query
 * outside the grant table fails at the database.
 */
export class BackofficePrismaClient extends PrismaClient {
  private readonly pool: Pool;

  constructor(connection: BackofficeDatabaseConnection) {
    const { connectionString, schema } = splitConnectionUrl(connection.url);
    const options = ['-c timezone=UTC'];
    if (schema) {
      options.push(`-c search_path=${schema}`);
    }
    const pool = new Pool({
      connectionString,
      max: connection.poolMax,
      application_name: connection.applicationName,
      connectionTimeoutMillis: CONNECTION_WAIT_MS,
      idleTimeoutMillis: 30_000,
      statement_timeout: 15_000,
      options: options.join(' '),
    });
    super({
      adapter: new PrismaPg(pool, {
        schema: schema ?? undefined,
        disposeExternalPool: false,
      }),
      // Prisma's own 2 s limit is shorter than the pool's, so a transaction would give up first (P2028, #1428).
      transactionOptions: { maxWait: CONNECTION_WAIT_MS },
    });
    this.pool = pool;
  }

  async close(): Promise<void> {
    await this.$disconnect();
    await this.pool.end();
  }

  /** Database clock; cleanup cutoffs compare against rows the database stamped. */
  async databaseNow(): Promise<Date> {
    const [row] = await this.$queryRawTyped(getCurrentTimestamp());
    if (typeof row?.epochSeconds !== 'number' || !Number.isFinite(row.epochSeconds)) {
      throw new Error('database clock is unavailable');
    }
    return new Date(row.epochSeconds * 1_000);
  }

  /**
   * Serializable transaction with retries on serialization conflicts and deadlocks. Decisions that count
   * approvers or change roles use it so two concurrent decisions cannot both see a stale count: `work` runs again from
   * its first read. Between two attempts it waits for a short random time without holding a connection. `limits`
   * replaces the wait for a connection and the time of each attempt.
   */
  async serializable<T>(
    work: (tx: BackofficeTransaction) => Promise<T>,
    attempts = DEFAULT_ATTEMPTS,
    limits: TransactionLimits = {},
  ): Promise<T> {
    const began = performance.now();
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.$transaction(work, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          ...limits,
        });
      } catch (error) {
        if (!isRetryableConflict(error) || attempt >= attempts) {
          throw error;
        }
        const delayMs = retryDelayMs(attempt);
        const startsAfterMs = performance.now() - began + delayMs;
        if (attempt >= SURE_ATTEMPTS && startsAfterMs > LATE_ATTEMPT_WITHIN_MS) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
}

/** Runtime client: every request path (dormduri_backoffice, group backoffice_runtime). */
export class BackofficeRuntimePrisma extends BackofficePrismaClient {}

/** Cleanup client: only the backoffice records cleanup job (dormduri_backoffice_retention). */
export class BackofficeRetentionPrisma extends BackofficePrismaClient {}

/**
 * Disclosure client: the only one that reaches retained personal data (dormduri_backoffice_disclosure, group
 * retention_disclosure, OA-R11). One connection, so two disclosures never run side by side.
 */
export class BackofficeDisclosurePrisma extends BackofficePrismaClient {}
