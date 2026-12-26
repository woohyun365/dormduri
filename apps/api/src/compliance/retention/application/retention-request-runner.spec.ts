import { describe, expect, it, vi } from 'vitest';
import type { RetentionRequestTask } from '../requests/retention-request-task.js';
import {
  RETENTION_REQUEST_RUN_LIMIT,
  runRetentionRequestTask,
} from './retention-request-runner.js';

vi.mock('@repo/database/sql', () => ({
  setTransactionStatementTimeout: (timeoutMilliseconds: string) => ({ timeoutMilliseconds }),
}));

const now = new Date('2026-06-01T00:00:00.000Z');

function makeWorker() {
  const tx = { $queryRawTyped: vi.fn().mockResolvedValue([]) };
  type Work = (client: typeof tx) => Promise<unknown>;
  return {
    tx,
    $transaction: vi.fn((work: Work) => work(tx)),
    runSerializableTransaction: vi.fn((work: Work) => work(tx)),
  };
}

function makeTask(ids: string[], handle: (step: { id: string }) => Promise<void>) {
  return {
    name: 'safety-retention-request',
    listWaiting: vi.fn().mockResolvedValue(ids),
    handle: vi.fn(handle),
  } satisfies RetentionRequestTask;
}

describe('runRetentionRequestTask', () => {
  it('요청마다 Serializable transaction 하나로 차례대로 처리하고 처리한 수를 돌려준다', async () => {
    const worker = makeWorker();
    const task = makeTask(['first', 'second'], () => Promise.resolve());

    await expect(
      runRetentionRequestTask(worker as never, task, {
        now,
        runDeadlineMs: 1_000,
        onFailure: vi.fn(),
        clock: () => 0,
      }),
    ).resolves.toEqual({ handledCount: 2 });

    expect(task.listWaiting).toHaveBeenCalledExactlyOnceWith({
      tx: worker.tx,
      now,
      limit: RETENTION_REQUEST_RUN_LIMIT,
    });
    expect(task.handle.mock.calls).toEqual([
      [{ tx: worker.tx, now, id: 'first' }],
      [{ tx: worker.tx, now, id: 'second' }],
    ]);
    expect(worker.runSerializableTransaction).toHaveBeenCalledTimes(2);
    expect(worker.$transaction).toHaveBeenCalledTimes(1);
  });

  it('하나가 실패해도 나머지를 처리하고, 실패한 요청의 id와 수를 알리며 실패한다', async () => {
    const failure = new Error('injected');
    const onFailure = vi.fn();
    const task = makeTask(['bad', 'good'], ({ id }) =>
      id === 'bad' ? Promise.reject(failure) : Promise.resolve(),
    );

    await expect(
      runRetentionRequestTask(makeWorker() as never, task, {
        now,
        runDeadlineMs: 1_000,
        onFailure,
        clock: () => 0,
      }),
    ).rejects.toThrow('[safety-retention-request] 1 of 2 requests failed');

    expect(task.handle).toHaveBeenCalledTimes(2);
    expect(onFailure).toHaveBeenCalledExactlyOnceWith('bad', failure);
  });

  it('준비 단계가 있으면 처리 transaction을 열기 전에 끝내고 그 결과를 넘긴다', async () => {
    const worker = makeWorker();
    const order: string[] = [];
    const task = {
      name: 'account-deletion-request',
      listWaiting: vi.fn().mockResolvedValue(['first']),
      prepare: vi.fn(({ id }: { id: string }) => {
        order.push('prepare');
        expect(worker.runSerializableTransaction).not.toHaveBeenCalled();
        return Promise.resolve(`${id}-prepared`);
      }),
      handle: vi.fn(() => {
        order.push('handle');
        return Promise.resolve();
      }),
    } satisfies RetentionRequestTask<string>;

    await runRetentionRequestTask(worker as never, task, {
      now,
      runDeadlineMs: 1_000,
      onFailure: vi.fn(),
      clock: () => 0,
    });

    expect(order).toEqual(['prepare', 'handle']);
    expect(task.handle).toHaveBeenCalledExactlyOnceWith({
      tx: worker.tx,
      now,
      id: 'first',
      prepared: 'first-prepared',
    });
  });

  it('준비가 실패한 요청은 처리하지 않고 실패로 센다', async () => {
    const worker = makeWorker();
    const failure = new Error('injected');
    const onFailure = vi.fn();
    const task = {
      name: 'account-deletion-request',
      listWaiting: vi.fn().mockResolvedValue(['bad', 'good']),
      prepare: vi.fn(({ id }: { id: string }) =>
        id === 'bad' ? Promise.reject(failure) : Promise.resolve(id),
      ),
      handle: vi.fn(() => Promise.resolve()),
    } satisfies RetentionRequestTask<string>;

    await expect(
      runRetentionRequestTask(worker as never, task, {
        now,
        runDeadlineMs: 1_000,
        onFailure,
        clock: () => 0,
      }),
    ).rejects.toThrow('[account-deletion-request] 1 of 2 requests failed');

    expect(onFailure).toHaveBeenCalledExactlyOnceWith('bad', failure);
    expect(task.handle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'good' }));
  });

  it('실행 마감이 지나면 남은 요청을 다음 실행에 둔다', async () => {
    let clockMs = 0;
    const task = makeTask(['first', 'second'], () => {
      clockMs = 1_000;
      return Promise.resolve();
    });

    await expect(
      runRetentionRequestTask(makeWorker() as never, task, {
        now,
        runDeadlineMs: 1_000,
        onFailure: vi.fn(),
        clock: () => clockMs,
      }),
    ).resolves.toEqual({ handledCount: 1 });
    expect(task.handle).toHaveBeenCalledTimes(1);
  });
});
