import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BackofficeRuntimePrisma,
  type BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

// A save that keeps meeting another one. The conflicts are PostgreSQL's own: the rival reads what the save is about to
// change, writes what the save has read, and commits first.
describe('a backoffice save that meets several conflicts', () => {
  let sandbox: IntegrationSandbox;
  let prisma: BackofficeRuntimePrisma;

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_tx_repeat');
    prisma = new BackofficeRuntimePrisma({
      url: sandbox.runtimeUrl,
      poolMax: 2,
      applicationName: 'backoffice-transaction-repeat-test',
    });
  });

  afterAll(async () => {
    await prisma?.close();
    await sandbox?.cleanup();
  });

  const add = (tx: BackofficeTransaction, question: string) =>
    tx.supportFaqArticle.create({
      data: { category: 'OTHER', question, answer: 'waiting' },
      select: { id: true },
    });

  it('세 번 이어 충돌해도 네 번째에 새로 읽어 저장한다', async () => {
    const before = await prisma.supportFaqArticle.count();
    let attempts = 0;

    const seen = await prisma.serializable(async (tx) => {
      attempts += 1;
      const counted = await tx.supportFaqArticle.count();
      await add(tx, 'own');
      if (attempts <= 3) {
        await prisma.serializable(async (rival) => {
          await rival.supportFaqArticle.count();
          await add(rival, 'rival');
        }, 1);
      }
      return counted;
    });

    expect(attempts).toBe(4);
    expect(seen).toBe(before + 3);
    expect(await prisma.supportFaqArticle.count()).toBe(before + 4);
  });

  it('두 결정이 겹치면 진 쪽은 새로 읽고 물러나 한쪽만 남는다', async () => {
    const { id } = await prisma.$transaction((tx) => add(tx, 'decided once'));
    let attempts = 0;
    const decide = async (
      tx: BackofficeTransaction,
      answer: string,
      beforeWrite?: () => Promise<void>,
    ) => {
      const row = await tx.supportFaqArticle.findUniqueOrThrow({ where: { id } });
      if (row.answer !== 'waiting') throw new Error('already decided: ' + row.answer);
      await beforeWrite?.();
      await tx.supportFaqArticle.update({ where: { id }, data: { answer } });
    };

    const lost = prisma.serializable((tx) => {
      attempts += 1;
      return decide(tx, 'second', () => prisma.serializable((rival) => decide(rival, 'first'), 1));
    });

    await expect(lost).rejects.toThrow('already decided: first');
    expect(attempts).toBe(2);
    await expect(
      prisma.supportFaqArticle.findUniqueOrThrow({ where: { id }, select: { answer: true } }),
    ).resolves.toEqual({ answer: 'first' });
  });
});
