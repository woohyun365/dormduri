import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Prisma } from '@repo/database/client';
import { acquireTransactionAdvisoryLock } from '@repo/database/sql';
import { PrismaService } from '#platform/database/prisma.service.js';
import { SerializableTransactionRetryExhaustedError } from '#platform/database/serializable-transaction-retry.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';

describe('Serializable transaction retry integration', () => {
  let prisma: PrismaService;
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('serializable_retry');
    cleanupDb = sandbox.cleanup;

    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    prisma = prismaService;
  });

  afterAll(async () => {
    if (closeApp) {
      await closeApp();
    }
    if (cleanupDb) {
      await cleanupDb();
    }
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await seedBaseSeasonFixtures(prisma);
  });

  // Appends to the season name after another connection committed a change to the same row, which PostgreSQL
  // rejects with SQLSTATE 40001 on every attempt up to `conflictingAttempts`.
  async function appendToSeasonName(conflictingAttempts: number) {
    let attempts = 0;
    const outcome = await prisma
      .runSerializableTransaction(async (tx) => {
        attempts += 1;
        const season = await tx.season.findUniqueOrThrow({ where: { id: 'season-integration' } });
        if (attempts <= conflictingAttempts) {
          await prisma.season.update({
            where: { id: 'season-integration' },
            data: { name: `winner-${attempts}` },
          });
        }
        return tx.season.update({
          where: { id: 'season-integration' },
          data: { name: `${season.name}+loser` },
        });
      })
      .then(
        (season) => ({ name: season.name, error: null }),
        (error: unknown) => ({ name: null, error }),
      );
    const stored = await prisma.season.findUniqueOrThrow({ where: { id: 'season-integration' } });
    return { attempts, outcome, storedName: stored.name };
  }

  it('PostgreSQL 직렬화 충돌 뒤 다시 시도해 이긴 쪽이 저장한 값을 읽고 저장한다', async () => {
    await expect(appendToSeasonName(3)).resolves.toEqual({
      attempts: 4,
      outcome: { name: 'winner-3+loser', error: null },
      storedName: 'winner-3+loser',
    });
  });

  it('네 번 모두 충돌하면 재시도 소진 오류로 끝나고 진 쪽 변경을 남기지 않는다', async () => {
    const { attempts, outcome, storedName } = await appendToSeasonName(Number.POSITIVE_INFINITY);

    expect(attempts).toBe(4);
    expect(storedName).toBe('winner-4');
    expect(outcome.error).toBeInstanceOf(SerializableTransactionRetryExhaustedError);
    const { cause } = outcome.error as SerializableTransactionRetryExhaustedError;
    expect(cause).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((cause as Prisma.PrismaClientKnownRequestError).code).toBe('P2034');
  });

  it('Read Committed transaction도 PostgreSQL deadlock으로 취소되면 다시 시도해 둘 다 끝난다', async () => {
    const holding = [signal(), signal()] as const;
    let attempts = 0;
    // Each transaction holds its own key before it asks for the other's, so PostgreSQL cancels one (SQLSTATE 40P01).
    const lockBoth = (own: 0 | 1, other: 0 | 1) =>
      prisma.runReadCommittedTransaction(async (tx) => {
        attempts += 1;
        await tx.$queryRawTyped(acquireTransactionAdvisoryLock('deadlock-test', `key-${own}`));
        holding[own].resolve();
        await holding[other].promise;
        await tx.$queryRawTyped(acquireTransactionAdvisoryLock('deadlock-test', `key-${other}`));
        return own;
      });

    await expect(Promise.all([lockBoth(0, 1), lockBoth(1, 0)])).resolves.toEqual([0, 1]);
    expect(attempts).toBe(3);
  });
});

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
