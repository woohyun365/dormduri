import { Inject, Injectable, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool, type QueryResult, type QueryResultRow } from 'pg';
import { Prisma, PrismaClient } from '@repo/database/client';
import { getCurrentTimestamp } from '@repo/database/sql';
import databaseConfig from './database.config.js';
import {
  SerializableTransactionRetryExhaustedError,
  serializableRetryDelayMs,
} from './serializable-transaction-retry.js';
import { AppLoggerService } from '../observability/logging/app-logger.service.js';
import {
  PrismaPoolMetricsService,
  type PrismaPoolMetricProvider,
} from '../observability/metrics/prisma-pool-metrics.service.js';
import { errorType } from '../observability/logging/error-type.js';

type DatabaseSettings = ConfigType<typeof databaseConfig>;

export type PrismaConnectionRole = 'runtime' | 'retention_worker';
export const PRISMA_SESSION_TIME_ZONE = 'UTC';
const DEFAULT_TRANSACTION_ATTEMPTS = 4;
const PRISMA_SCHEMA_IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/u;

interface ManagedPrismaClientSettings {
  connectionString: string;
  schema: string | null;
  applicationName: string;
  poolMax: number;
}

export function buildPrismaSessionOptions(schema: string | null): string {
  const settings = [`-c timezone=${PRISMA_SESSION_TIME_ZONE}`];
  if (schema) {
    if (!PRISMA_SCHEMA_IDENTIFIER_PATTERN.test(schema)) {
      throw new Error('[PrismaService] invalid database schema identifier');
    }
    settings.push(`-c search_path=${schema}`);
  }
  return settings.join(' ');
}

export function stripPrismaConnectionOptions(connectionString: string): string {
  const url = new URL(connectionString);
  url.searchParams.delete('options');
  return url.toString();
}

export function recordPrismaConnectionAdapterError(
  logger: AppLoggerService,
  input: {
    error: unknown;
    label: string;
    operation: 'pg_pool_error' | 'pg_connection_error';
  },
): void {
  logger.write(
    'error',
    {
      context: input.label,
      domain: 'system',
      errorName: errorType(input.error),
      operation: input.operation,
      outcome: 'failure',
    },
    'database connection adapter error',
  );
}

function isRetryableTransactionConflict(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
    return true;
  }

  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2010' &&
    typeof error.meta === 'object' &&
    error.meta !== null &&
    'code' in error.meta &&
    error.meta.code === '40001'
  ) {
    return true;
  }

  if (!(error instanceof Error)) {
    return false;
  }

  const cause = error.cause as
    | {
        kind?: string;
        originalCode?: string;
      }
    | undefined;

  return (
    cause?.kind === 'TransactionWriteConflict' ||
    cause?.originalCode === '40001' ||
    error.message.includes('TransactionWriteConflict') ||
    error.message.includes('could not serialize access due to concurrent update') ||
    error.message.includes('Code: `40001`') ||
    // A raw query reports a deadlock as P2010 with the SQLSTATE only in the message; a model query as P2034.
    error.message.includes('Code: `40P01`')
  );
}

export function resolveManagedPrismaClientSettings(
  databaseSettings: DatabaseSettings,
  role: PrismaConnectionRole,
): ManagedPrismaClientSettings {
  switch (role) {
    case 'retention_worker':
      return {
        connectionString: databaseSettings.retentionWorkerDatabaseUrl,
        schema: databaseSettings.retentionWorkerSchema,
        applicationName: databaseSettings.retentionWorkerApplicationName,
        poolMax: databaseSettings.retentionWorkerPoolMax,
      };
    case 'runtime':
    default:
      return {
        connectionString: databaseSettings.runtimeDatabaseUrl,
        schema: databaseSettings.runtimeSchema,
        applicationName: databaseSettings.applicationName,
        poolMax: databaseSettings.poolMax,
      };
  }
}

export abstract class ManagedPrismaClient
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy, PrismaPoolMetricProvider
{
  private readonly pool: Pool;
  private readonly unregisterPoolMetrics: (() => void) | null;

  protected constructor(
    databaseSettings: DatabaseSettings,
    role: PrismaConnectionRole,
    label: string,
    logger: AppLoggerService,
    private readonly poolMetrics?: PrismaPoolMetricsService,
  ) {
    const roleSettings = resolveManagedPrismaClientSettings(databaseSettings, role);
    const pool = new Pool({
      connectionString: stripPrismaConnectionOptions(roleSettings.connectionString),
      max: roleSettings.poolMax,
      min: databaseSettings.poolMin,
      connectionTimeoutMillis: databaseSettings.adapterConnectionTimeoutMs,
      idleTimeoutMillis: databaseSettings.adapterIdleTimeoutMs,
      query_timeout: databaseSettings.queryTimeoutMs,
      statement_timeout: databaseSettings.statementTimeoutMs,
      application_name: roleSettings.applicationName,
      options: buildPrismaSessionOptions(roleSettings.schema),
    });

    const queryLogEvents = databaseSettings.prismaQueryLogEvents
      ? [
          {
            emit: 'event' as const,
            level: 'query' as const,
          },
        ]
      : undefined;

    super({
      adapter: new PrismaPg(pool, {
        schema: roleSettings.schema ?? undefined,
        disposeExternalPool: false,
        onPoolError: (error) => {
          recordPrismaConnectionAdapterError(logger, {
            error,
            label,
            operation: 'pg_pool_error',
          });
        },
        onConnectionError: (error) => {
          recordPrismaConnectionAdapterError(logger, {
            error,
            label,
            operation: 'pg_connection_error',
          });
        },
      }),
      // A transaction waits for a free connection as long as any other query. Prisma's own 2 s limit is shorter than the
      // pool's, so a short CPU stall failed requests that never started (P2028, #1428).
      transactionOptions: { maxWait: databaseSettings.adapterConnectionTimeoutMs },
      ...(queryLogEvents ? { log: queryLogEvents } : {}),
    });

    this.pool = pool;
    this.unregisterPoolMetrics = this.poolMetrics?.registerPool(this) ?? null;
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    this.unregisterPoolMetrics?.();
    await this.$disconnect();
    await this.pool.end();
  }

  /**
   * One raw query on this client's pool, for a platform library that speaks `pg` and brings its own SQL (the
   * Socket.IO Postgres adapter). Product code uses TypedSQL instead.
   */
  queryPool<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<QueryResult<Row>> {
    return this.pool.query<Row>(text, values);
  }

  snapshotPoolMetrics() {
    return {
      total: this.pool.totalCount,
      idle: this.pool.idleCount,
      waiting: this.pool.waitingCount,
    };
  }

  /**
   * Runs `operation` in a Serializable transaction. After a serialization conflict it waits for a short random
   * time, without holding a connection, and runs `operation` again; when every attempt met a conflict it throws
   * `SerializableTransactionRetryExhaustedError`. `timeoutMs` replaces Prisma's interactive transaction limit
   * (5,000 ms) for a transaction whose work grows with the data, such as one row per member.
   */
  async runSerializableTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
    maxRetries: number = DEFAULT_TRANSACTION_ATTEMPTS,
    options: { timeoutMs?: number } = {},
  ): Promise<T> {
    return this.runTransactionWithRetry(
      Prisma.TransactionIsolationLevel.Serializable,
      operation,
      maxRetries,
      options,
    );
  }

  /**
   * Runs `operation` in a Read Committed transaction, for work that a lock already puts in order. `operation`
   * takes the lock in its first statement: every later statement then sees what the previous holder committed.
   * Unlike Serializable, rows of other subjects that share an index page are no conflict (#1385). A deadlock is
   * tried again like a serialization conflict.
   */
  async runReadCommittedTransaction<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.runTransactionWithRetry(
      Prisma.TransactionIsolationLevel.ReadCommitted,
      operation,
      DEFAULT_TRANSACTION_ATTEMPTS,
    );
  }

  private async runTransactionWithRetry<T>(
    isolationLevel: Prisma.TransactionIsolationLevel,
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
    maxRetries: number,
    options: { timeoutMs?: number } = {},
  ): Promise<T> {
    let lastConflict: unknown = null;

    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      try {
        return await this.$transaction(operation, {
          isolationLevel,
          ...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
        });
      } catch (error) {
        if (!isRetryableTransactionConflict(error)) {
          throw error;
        }
        this.recordTransactionRetryMetric('retry');
        lastConflict = error;
      }

      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, serializableRetryDelayMs(attempt)));
      }
    }

    this.recordTransactionRetryMetric('exhausted');
    throw new SerializableTransactionRetryExhaustedError(lastConflict);
  }

  async getDatabaseNow(): Promise<Date> {
    const [row] = await this.$queryRawTyped(getCurrentTimestamp());

    if (typeof row?.epochSeconds !== 'number' || !Number.isFinite(row.epochSeconds)) {
      throw new Error('[PrismaService] failed to resolve database current timestamp');
    }

    return new Date(row.epochSeconds * 1_000);
  }

  private recordTransactionRetryMetric(outcome: 'retry' | 'exhausted') {
    try {
      this.poolMetrics?.recordSerializableTransactionRetry(outcome);
    } catch {
      // Metrics recording must not affect transaction retry semantics.
    }
  }
}

@Injectable()
export class PrismaService extends ManagedPrismaClient {
  constructor(
    @Inject(databaseConfig.KEY)
    databaseSettings: DatabaseSettings,
    logger: AppLoggerService,
    @Optional()
    poolMetrics?: PrismaPoolMetricsService,
  ) {
    super(databaseSettings, 'runtime', PrismaService.name, logger, poolMetrics);
  }
}

@Injectable()
export class RetentionWorkerPrismaService extends ManagedPrismaClient {
  constructor(
    @Inject(databaseConfig.KEY)
    databaseSettings: DatabaseSettings,
    logger: AppLoggerService,
    @Optional()
    poolMetrics?: PrismaPoolMetricsService,
  ) {
    super(
      databaseSettings,
      'retention_worker',
      RetentionWorkerPrismaService.name,
      logger,
      poolMetrics,
    );
  }
}
