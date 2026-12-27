import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { acquireTransactionAdvisoryLock } from '@repo/database/sql';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

describe('backoffice transactions', () => {
  let sandbox: IntegrationSandbox;
  let prisma: BackofficeRuntimePrisma;

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_tx_retry');
    prisma = new BackofficeRuntimePrisma({
      url: sandbox.runtimeUrl,
      poolMax: 2,
      applicationName: 'backoffice-transaction-retry-test',
    });
  });

  afterAll(async () => {
    await prisma?.close();
    await sandbox?.cleanup();
  });

  it('PostgreSQL이 교착으로 취소한 transaction은 다시 시도해 둘 다 끝난다', async () => {
    const holding = [signal(), signal()] as const;
    let attempts = 0;
    // Each transaction holds its own key before it asks for the other's, so PostgreSQL cancels one (SQLSTATE 40P01).
    const lockBoth = (own: 0 | 1, other: 0 | 1) =>
      prisma.serializable(async (tx) => {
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

  it('COMMIT 때 드러난 직렬화 충돌도 다시 시도해 둘 다 끝난다', async () => {
    const written = [signal(), signal()] as const;
    const winnerCommitted = signal();
    const before = await prisma.supportFaqArticle.count();
    let attempts = 0;
    // Each counts what the other adds, and both have written before either commits, so PostgreSQL refuses one COMMIT.
    // The retry reads only after the winner's COMMIT has returned: a slow COMMIT would make it lose once more.
    const addCounted = async (own: 0 | 1, other: 0 | 1) => {
      const counted = await prisma.serializable(async (tx) => {
        attempts += 1;
        if (attempts > 2) await winnerCommitted.promise;
        const seen = await tx.supportFaqArticle.count();
        await tx.supportFaqArticle.create({
          data: { category: 'OTHER', question: `question ${own}`, answer: 'answer' },
        });
        written[own].resolve();
        await written[other].promise;
        return seen;
      });
      winnerCommitted.resolve();
      return counted;
    };

    const seen = await Promise.all([addCounted(0, 1), addCounted(1, 0)]);

    expect(Math.min(...seen)).toBe(before);
    expect(Math.max(...seen)).toBe(before + 1);
    expect(attempts).toBe(3);
  });

  it('권한이 없어 난 DB 오류는 다시 시도하지 않는다', async () => {
    let attempts = 0;

    await expect(
      prisma.serializable(async (tx) => {
        attempts += 1;
        return tx.userPasswordCredential.findFirst({ select: { userId: true } });
      }),
    ).rejects.toThrow(/permission denied|denied access/u);
    expect(attempts).toBe(1);
  });

  it('빈 연결을 2초 넘게 기다린 transaction도 실패하지 않고 끝난다', async () => {
    const released = signal();
    const taken = [signal(), signal()] as const;
    const holders = taken.map((mine) =>
      prisma.$transaction(async () => {
        mine.resolve();
        await released.promise;
      }),
    );
    await Promise.all(taken.map((mine) => mine.promise));
    const outcome = prisma
      .serializable(() => Promise.resolve('done'))
      .catch((error: unknown) => error);

    await new Promise((resolve) => setTimeout(resolve, 2_500));
    released.resolve();
    await Promise.all(holders);

    expect(await outcome).toBe('done');
  });
});

function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
