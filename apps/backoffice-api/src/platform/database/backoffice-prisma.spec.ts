import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@repo/database/client';
import { BackofficeRuntimePrisma } from './backoffice-prisma.js';

const conflict = () =>
  new Prisma.PrismaClientKnownRequestError('write conflict', {
    code: 'P2034',
    clientVersion: 'test',
  });

/** Attempts of one transaction, each given its start in milliseconds after the first. */
function attemptsOf(prisma: BackofficeRuntimePrisma, outcomes: (Error | string)[]) {
  const began = Date.now();
  const starts: number[] = [];
  vi.spyOn(prisma, '$transaction').mockImplementation(() => {
    starts.push(Date.now() - began);
    const outcome = outcomes.shift()!;
    return typeof outcome === 'string' ? Promise.resolve(outcome) : Promise.reject(outcome);
  });
  return starts;
}

// The wait between two attempts. That PostgreSQL's conflicts are tried again at all is
// test/integration/transaction-retry.integration.spec.ts.
describe('BackofficePrismaClient.serializable', () => {
  let prisma: BackofficeRuntimePrisma;

  beforeEach(() => {
    vi.useFakeTimers();
    prisma = new BackofficeRuntimePrisma({
      url: 'postgresql://nobody@127.0.0.1:1/none',
      poolMax: 1,
      applicationName: 'backoffice-prisma-spec',
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it.each([
    ['짧으면 25 ms와 50 ms', 0, [0, 25, 75]],
    ['길면 50 ms와 100 ms', 1, [0, 50, 150]],
  ])('충돌한 시도 사이에 %s를 기다린다', async (_name, random, expected) => {
    vi.spyOn(Math, 'random').mockReturnValue(random);
    const starts = attemptsOf(prisma, [conflict(), conflict(), 'saved']);

    const outcome = prisma.serializable(() => Promise.resolve('unused'));
    await vi.runAllTimersAsync();

    await expect(outcome).resolves.toBe('saved');
    expect(starts).toEqual(expected);
  });

  it('앞 저장이 늦게 끝나도 그동안의 충돌을 지나 저장한다', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const winnerEnds = Date.now() + 700;
    vi.spyOn(prisma, '$transaction').mockImplementation(() =>
      Date.now() < winnerEnds ? Promise.reject(conflict()) : Promise.resolve('saved'),
    );

    const outcome = prisma.serializable(() => Promise.resolve('unused')).catch((e: unknown) => e);
    await vi.runAllTimersAsync();

    expect(await outcome).toBe('saved');
  });

  it('충돌이 끝나지 않으면 정한 상한까지만 기다리고 그 오류로 끝난다', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const last = conflict();
    const starts = attemptsOf(prisma, [...Array.from({ length: 5 }, conflict), last]);

    const outcome = prisma.serializable(() => Promise.resolve('unused')).catch((e: unknown) => e);
    await vi.runAllTimersAsync();

    expect(await outcome).toBe(last);
    expect(starts).toEqual([0, 50, 150, 350, 750, 1_550]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('시도 하나가 오래 걸리면 늦은 시도를 시작하지 않아 요청 시간을 넘기지 않는다', async () => {
    let attempts = 0;
    vi.spyOn(prisma, '$transaction').mockImplementation(async () => {
      attempts += 1;
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      throw conflict();
    });

    const outcome = prisma.serializable(() => Promise.resolve('unused')).catch((e: unknown) => e);
    await vi.runAllTimersAsync();

    expect(await outcome).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect(attempts).toBe(3);
  });

  it('마지막 시도가 충돌하면 더 기다리지 않고 그 오류로 끝난다', async () => {
    const last = conflict();
    const starts = attemptsOf(prisma, [conflict(), last]);

    const outcome = prisma
      .serializable(() => Promise.resolve('unused'), 2)
      .catch((e: unknown) => e);
    await vi.runAllTimersAsync();

    expect(await outcome).toBe(last);
    expect(starts).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('한 번만 시도하는 transaction과 충돌이 아닌 오류는 기다리지 않는다', async () => {
    const other = new Error('not a conflict');
    const starts = attemptsOf(prisma, [conflict(), other]);

    await expect(prisma.serializable(() => Promise.resolve('unused'), 1)).rejects.toThrow(
      'write conflict',
    );
    await expect(prisma.serializable(() => Promise.resolve('unused'))).rejects.toBe(other);
    expect(starts).toEqual([0, 0]);
  });
});
