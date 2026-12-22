import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { Prisma } from '@repo/database/client';
import {
  buildPrismaSessionOptions,
  PRISMA_SESSION_TIME_ZONE,
  PrismaService,
  recordPrismaConnectionAdapterError,
  resolveManagedPrismaClientSettings,
  stripPrismaConnectionOptions,
} from './prisma.service.js';
import databaseConfig from './database.config.js';
import { SerializableTransactionRetryExhaustedError } from './serializable-transaction-retry.js';
import type { AppLoggerService } from '../observability/logging/app-logger.service.js';
import { PrismaPoolMetricsService } from '../observability/metrics/prisma-pool-metrics.service.js';
import type { DomainMetricsPort } from '../observability/metrics/domain-metrics.port.js';

type TransactionCallback = (tx: unknown) => Promise<unknown>;
type TransactionOptions = { isolationLevel?: unknown; timeout?: number };

type PrismaServiceHarness = Omit<PrismaService, '$transaction' | '$queryRawTyped'> & {
  $transaction: Mock<(arg0: TransactionCallback, arg1?: TransactionOptions) => Promise<unknown>>;
  $queryRawTyped: Mock<(...args: unknown[]) => Promise<unknown[]>>;
};

function makeHarness(
  input: {
    poolMetrics?: Pick<PrismaPoolMetricsService, 'recordSerializableTransactionRetry'>;
  } = {},
): PrismaServiceHarness {
  const harness = Object.create(PrismaService.prototype) as PrismaServiceHarness;
  harness.$transaction =
    vi.fn<(arg0: TransactionCallback, arg1?: TransactionOptions) => Promise<unknown>>();
  harness.$queryRawTyped = vi.fn<(...args: unknown[]) => Promise<unknown[]>>();
  Object.defineProperty(harness, 'poolMetrics', {
    configurable: true,
    value: input.poolMetrics,
  });
  return harness;
}

function makeSerializationConflict() {
  return new Error('serialization failure', {
    cause: { originalCode: '40001', kind: 'TransactionWriteConflict' },
  });
}

describe('PrismaService serializable transaction retry', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('serialization conflict는 Serializable isolation으로 재시도하고 성공 값을 반환한다', async () => {
    const poolMetrics = { recordSerializableTransactionRetry: vi.fn() };
    const harness = makeHarness({ poolMetrics });
    const tx = { tx: true };
    const operation = vi.fn().mockResolvedValue('committed');
    let attempt = 0;

    harness.$transaction.mockImplementation(async (callback) => {
      attempt += 1;
      if (attempt === 1) {
        throw makeSerializationConflict();
      }
      return callback(tx);
    });

    await expect(harness.runSerializableTransaction(operation, 2)).resolves.toBe('committed');

    expect(harness.$transaction).toHaveBeenCalledTimes(2);
    expect(operation).toHaveBeenCalledTimes(1);
    expect(operation).toHaveBeenCalledWith(tx);
    for (const [, options] of harness.$transaction.mock.calls) {
      expect(options).toEqual({ isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    }
    expect(poolMetrics.recordSerializableTransactionRetry).toHaveBeenCalledWith('retry');
    expect(poolMetrics.recordSerializableTransactionRetry).not.toHaveBeenCalledWith('exhausted');
  });

  it('기본은 네 번 시도하고, 충돌마다 두 배씩 늘어나는 시간을 기다린 뒤 다시 시작한다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const harness = makeHarness();
    harness.$transaction
      .mockRejectedValueOnce(makeSerializationConflict())
      .mockRejectedValueOnce(makeSerializationConflict())
      .mockRejectedValueOnce(makeSerializationConflict())
      .mockResolvedValueOnce('committed');

    const outcome = harness
      .runSerializableTransaction(() => Promise.resolve('unused'))
      .catch((error: unknown) => error);

    for (const [index, waitMs] of [25, 50, 100].entries()) {
      await vi.advanceTimersByTimeAsync(waitMs - 1);
      expect(harness.$transaction).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      expect(harness.$transaction).toHaveBeenCalledTimes(index + 2);
    }
    await expect(outcome).resolves.toBe('committed');
  });

  it('retry 횟수를 소진하면 더 기다리지 않고 마지막 충돌을 cause로 둔 재시도 소진 오류를 던진다', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const poolMetrics = { recordSerializableTransactionRetry: vi.fn() };
    const harness = makeHarness({ poolMetrics });
    const lastConflict = makeSerializationConflict();
    const operation = vi.fn().mockResolvedValue('unreachable');

    harness.$transaction
      .mockRejectedValueOnce(makeSerializationConflict())
      .mockRejectedValueOnce(lastConflict);

    const failure = harness
      .runSerializableTransaction(operation, 2)
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(25);
    const error = await failure;

    expect(vi.getTimerCount()).toBe(0);
    expect(error).toBeInstanceOf(SerializableTransactionRetryExhaustedError);
    expect((error as SerializableTransactionRetryExhaustedError).cause).toBe(lastConflict);
    expect(harness.$transaction).toHaveBeenCalledTimes(2);
    expect(operation).not.toHaveBeenCalled();
    expect(poolMetrics.recordSerializableTransactionRetry.mock.calls).toEqual([
      ['retry'],
      ['retry'],
      ['exhausted'],
    ]);
  });

  it('충돌이 아닌 오류는 다시 시도하지 않고 그대로 던진다', async () => {
    const poolMetrics = { recordSerializableTransactionRetry: vi.fn() };
    const harness = makeHarness({ poolMetrics });
    const failure = new Error('constraint violation');
    harness.$transaction.mockRejectedValue(failure);

    await expect(
      harness.runSerializableTransaction(() => Promise.resolve('unreachable')),
    ).rejects.toBe(failure);
    expect(harness.$transaction).toHaveBeenCalledTimes(1);
    expect(poolMetrics.recordSerializableTransactionRetry).not.toHaveBeenCalled();
  });

  it('timeoutMs를 주면 Prisma 기본 상한 대신 그 시간을 매 시도의 transaction 상한으로 쓴다', async () => {
    const harness = makeHarness();
    let attempt = 0;

    harness.$transaction.mockImplementation(async (callback) => {
      attempt += 1;
      if (attempt === 1) {
        throw makeSerializationConflict();
      }
      return callback({});
    });

    await expect(
      harness.runSerializableTransaction(() => Promise.resolve('committed'), 2, {
        timeoutMs: 60_000,
      }),
    ).resolves.toBe('committed');
    expect(harness.$transaction.mock.calls.map(([, options]) => options)).toStrictEqual([
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000 },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 60_000 },
    ]);
  });

  it('timeoutMs가 없으면 isolation만 넘겨 Prisma 기본 상한을 쓴다', async () => {
    const harness = makeHarness();
    harness.$transaction.mockImplementation(async (callback) => callback({}));

    await harness.runSerializableTransaction(() => Promise.resolve('committed'));
    expect(harness.$transaction.mock.calls[0]?.[1]).toStrictEqual({
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    });
  });
});

describe('PrismaService read committed transaction', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('Read Committed로 실행하고 deadlock이면 같은 isolation으로 다시 시도한다', async () => {
    vi.useFakeTimers();
    const poolMetrics = { recordSerializableTransactionRetry: vi.fn() };
    const harness = makeHarness({ poolMetrics });
    const tx = { tx: true };
    const operation = vi.fn().mockResolvedValue('committed');
    harness.$transaction
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('write conflict or deadlock', {
          code: 'P2034',
          clientVersion: 'test',
        }),
      )
      .mockImplementationOnce(async (callback) => callback(tx));

    const outcome = harness.runReadCommittedTransaction(operation);
    await vi.advanceTimersByTimeAsync(50);

    await expect(outcome).resolves.toBe('committed');
    expect(operation).toHaveBeenCalledExactlyOnceWith(tx);
    expect(harness.$transaction.mock.calls.map(([, options]) => options)).toStrictEqual([
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    ]);
    expect(poolMetrics.recordSerializableTransactionRetry.mock.calls).toEqual([['retry']]);
  });
});

describe('PrismaService database clock', () => {
  it('Prisma pg session timezone은 timestamptz adapter 경계를 위해 UTC로 고정한다', () => {
    expect(PRISMA_SESSION_TIME_ZONE).toBe('UTC');
    expect(buildPrismaSessionOptions('public')).toBe('-c timezone=UTC -c search_path=public');
    expect(buildPrismaSessionOptions(null)).toBe('-c timezone=UTC');
    expect(() => buildPrismaSessionOptions('public -c role=admin')).toThrow(
      '[PrismaService] invalid database schema identifier',
    );
    expect(
      stripPrismaConnectionOptions(
        'postgresql://user:secret@localhost:5432/app?schema=test&options=-c+search_path%3Dtest',
      ),
    ).toBe('postgresql://user:secret@localhost:5432/app?schema=test');
  });

  it('timezone 해석에 의존하지 않는 epoch seconds를 UTC Date로 변환한다', async () => {
    const harness = makeHarness();
    const expected = new Date('2026-07-30T04:31:36.742Z');
    harness.$queryRawTyped.mockResolvedValue([{ epochSeconds: expected.getTime() / 1_000 }]);

    await expect(harness.getDatabaseNow()).resolves.toEqual(expected);
  });

  it.each([
    { rows: [] },
    { rows: [{ epochSeconds: Number.NaN }] },
    { rows: [{ epochSeconds: '1787569896' }] },
  ])('유효한 epoch seconds가 없으면 fail-closed 처리한다', async ({ rows }) => {
    const harness = makeHarness();
    harness.$queryRawTyped.mockResolvedValue(rows);

    await expect(harness.getDatabaseNow()).rejects.toThrow(
      '[PrismaService] failed to resolve database current timestamp',
    );
  });
});

describe('Prisma role pool budget', () => {
  it('runtime·worker client는 role마다 자기 pool max를 쓰고 기본값은 6·3이다', () => {
    const previous = {
      DATABASE_POOL_MAX: process.env.DATABASE_POOL_MAX,
      RETENTION_WORKER_DATABASE_POOL_MAX: process.env.RETENTION_WORKER_DATABASE_POOL_MAX,
    };
    try {
      delete process.env.DATABASE_POOL_MAX;
      delete process.env.RETENTION_WORKER_DATABASE_POOL_MAX;
      const defaults = databaseConfig();
      expect(
        (['runtime', 'retention_worker'] as const).map(
          (role) => resolveManagedPrismaClientSettings(defaults, role).poolMax,
        ),
      ).toEqual([6, 3]);

      process.env.DATABASE_POOL_MAX = '9';
      process.env.RETENTION_WORKER_DATABASE_POOL_MAX = '2';
      const overridden = databaseConfig();
      expect(
        (['runtime', 'retention_worker'] as const).map(
          (role) => resolveManagedPrismaClientSettings(overridden, role).poolMax,
        ),
      ).toEqual([9, 2]);
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });
});

describe('PrismaService pg adapter compatibility', () => {
  it('Prisma adapter와 runtime은 동일한 pg Pool constructor를 사용한다', async () => {
    const pool = new Pool();
    const adapter = await new PrismaPg(pool, { disposeExternalPool: false }).connect();

    try {
      expect(adapter.underlyingDriver()).toBe(pool);
    } finally {
      await adapter.dispose();
      await pool.end();
    }
  });
});

describe('PrismaPoolMetricsService', () => {
  it('pool snapshot과 transaction retry를 bounded labels로 기록한다', () => {
    const domainMetrics = makeDomainMetrics();
    const service = new PrismaPoolMetricsService(domainMetrics, {
      metricsEnabled: true,
    } as never);

    const unregister = service.registerPool({
      snapshotPoolMetrics: () => ({ total: 5, idle: 2, waiting: 1 }),
    });
    service.recordSerializableTransactionRetry('retry');
    unregister();

    expect(domainMetrics.setGauge).toHaveBeenCalledWith({
      name: 'api_prisma_pool_connections',
      labels: { state: 'total' },
      value: 5,
    });
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_prisma_transaction_retries_total',
      labels: { outcome: 'retry' },
    });
    expect(JSON.stringify(domainMetrics.setGauge.mock.calls)).not.toContain('DATABASE_URL');
    expect(JSON.stringify(domainMetrics.setGauge.mock.calls)).not.toContain('postgresql://');
  });
});

describe('recordPrismaConnectionAdapterError', () => {
  it('records pg adapter errors without dumping raw error details', () => {
    const write = vi.fn();
    const logger = {
      write,
    } as unknown as AppLoggerService;
    const error = new Error('connection string postgresql://user:password@db leaked');

    recordPrismaConnectionAdapterError(logger, {
      error,
      label: 'PrismaService',
      operation: 'pg_pool_error',
    });

    expect(write).toHaveBeenCalledWith(
      'error',
      {
        context: 'PrismaService',
        domain: 'system',
        errorName: 'Error',
        operation: 'pg_pool_error',
        outcome: 'failure',
      },
      'database connection adapter error',
    );
    expect(JSON.stringify(write.mock.calls)).not.toContain('postgresql://');
    expect(JSON.stringify(write.mock.calls)).not.toContain('password');
  });
});

function makeDomainMetrics() {
  return {
    incrementCounter: vi.fn(),
    setGauge: vi.fn(),
    observeHistogram: vi.fn(),
  } satisfies DomainMetricsPort;
}
