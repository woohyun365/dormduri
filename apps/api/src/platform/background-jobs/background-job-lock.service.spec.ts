import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetricsScrapeGate } from '../platform/observability/metrics/metrics-scrape-gate.service.js';
import {
  BACKGROUND_JOB_LOCK_HAND_OVER_HOLD_OFF_MS,
  BACKGROUND_JOB_LOCK_RETRY_MS,
  BackgroundJobLockService,
} from './background-job-lock.service.js';

/** A session of the one lock in `database`, as PostgreSQL gives it: free, or held by one session. */
class FakeSession {
  static database: { holder: FakeSession | null } = { holder: null };
  readonly queries: { text: string; values: unknown[] | undefined }[] = [];
  failNext = false;
  query(text: string, values?: unknown[]): Promise<unknown> {
    this.queries.push({ text, values });
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new Error('query failed'));
    }
    const { database } = FakeSession;
    if (text.includes('pg_try_advisory_lock')) {
      const locked = database.holder === null || database.holder === this;
      if (locked) database.holder = this;
      return Promise.resolve({ rows: [{ locked }] });
    }
    if (database.holder === this) database.holder = null;
    return Promise.resolve({ rows: [{}] });
  }
}

function createLock(runtimeSchema: string | null = 'public', { joined = true } = {}) {
  const setGauge = vi.fn();
  const scrapeGate = new MetricsScrapeGate();
  const lock = new BackgroundJobLockService(
    { runtimeSchema },
    { setGauge, incrementCounter: vi.fn(), observeHistogram: vi.fn() },
    scrapeGate,
  );
  const acquired = vi.fn();
  if (joined) lock.join(acquired);
  return { lock, scrapeGate, setGauge, acquired };
}

describe('BackgroundJobLockService', () => {
  beforeEach(() => {
    FakeSession.database = { holder: null };
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('세션이 열리기 전에는 작업을 시작하지 못하고, 열리면 잠금을 쥐어 알린다', async () => {
    const { lock, scrapeGate, setGauge, acquired } = createLock();
    expect(lock.canStart()).toBe(false);
    expect(scrapeGate.refuses()).toBe(false);

    await lock.sessionOpened(new FakeSession());

    expect(lock.canStart()).toBe(true);
    expect(acquired).toHaveBeenCalledOnce();
    expect(setGauge).toHaveBeenLastCalledWith({ name: 'api_background_job_lock_held', value: 1 });
  });

  it('다른 API가 쥐고 있으면 metrics 응답을 거절하고, 1초마다 다시 물어 풀리면 이어받는다', async () => {
    const holder = new FakeSession();
    FakeSession.database.holder = holder;
    const { lock, scrapeGate, setGauge, acquired } = createLock();

    await lock.sessionOpened(new FakeSession());
    await vi.advanceTimersByTimeAsync(BACKGROUND_JOB_LOCK_RETRY_MS * 3);
    expect(lock.canStart()).toBe(false);
    expect(scrapeGate.refuses()).toBe(true);
    expect(setGauge).toHaveBeenLastCalledWith({ name: 'api_background_job_lock_held', value: 0 });

    FakeSession.database.holder = null;
    await vi.advanceTimersByTimeAsync(BACKGROUND_JOB_LOCK_RETRY_MS);
    expect(lock.canStart()).toBe(true);
    expect(acquired).toHaveBeenCalledOnce();
    expect(scrapeGate.refuses()).toBe(false);
  });

  it('잠금 key는 runtime schema를 담는다', async () => {
    const [named, unnamed] = [new FakeSession(), new FakeSession()];
    await createLock('it_suite_0123').lock.sessionOpened(named);
    await createLock(null).lock.sessionOpened(unnamed);

    expect(named.queries[0]?.values).toEqual(['api-background-jobs', 'it_suite_0123']);
    expect(unnamed.queries[0]?.values).toEqual(['api-background-jobs', 'public']);
  });

  it('세션을 잃으면 작업을 멈추고 metrics에는 답하며, 새 세션에서 다시 쥔다', async () => {
    const { lock, scrapeGate, acquired } = createLock();
    await lock.sessionOpened(new FakeSession());

    lock.sessionLost();
    expect(lock.canStart()).toBe(false);
    expect(scrapeGate.refuses()).toBe(false);

    // PostgreSQL still has the lost session: the new one waits until the server ends it.
    await lock.sessionOpened(new FakeSession());
    expect(lock.canStart()).toBe(false);
    FakeSession.database.holder = null;
    await vi.advanceTimersByTimeAsync(BACKGROUND_JOB_LOCK_RETRY_MS);
    expect(lock.canStart()).toBe(true);
    expect(acquired).toHaveBeenCalledTimes(2);
  });

  it('잃은 세션의 늦은 답은 새 세션의 상태를 바꾸지 않는다', async () => {
    const { lock } = createLock();
    let answer!: (result: unknown) => void;
    const slow = { query: () => new Promise((resolve) => (answer = resolve)) };
    const opened = lock.sessionOpened(slow);
    lock.sessionLost();

    answer({ rows: [{ locked: true }] });
    await opened;

    expect(lock.canStart()).toBe(false);
  });

  it('잠금을 묻는 query가 실패하면 다시 묻는다', async () => {
    const { lock, scrapeGate } = createLock();
    const session = new FakeSession();
    session.failNext = true;

    await lock.sessionOpened(session);
    expect(lock.canStart()).toBe(false);
    expect(scrapeGate.refuses()).toBe(false);

    await vi.advanceTimersByTimeAsync(BACKGROUND_JOB_LOCK_RETRY_MS);
    expect(lock.canStart()).toBe(true);
  });

  it('넘길 때는 새 실행을 바로 막고, 돌던 실행이 모두 끝난 뒤에 잠금을 푼다', async () => {
    const { lock, scrapeGate } = createLock();
    const session = new FakeSession();
    await lock.sessionOpened(session);
    let finish!: () => void;
    let fail!: (error: Error) => void;
    lock.track(new Promise<void>((resolve) => (finish = resolve)));
    lock.track(new Promise<void>((_, reject) => (fail = reject)));

    const handedOver = lock.handOver();
    expect(lock.canStart()).toBe(false);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSession.database.holder).toBe(session);
    expect(scrapeGate.refuses()).toBe(false);

    fail(new Error('run failed'));
    await handedOver;
    expect(FakeSession.database.holder).toBeNull();
    expect(scrapeGate.refuses()).toBe(true);
  });

  it('넘긴 뒤 90초 동안은 비어 있어도 다시 쥐지 않고, 지나면 다시 쥔다', async () => {
    const { lock } = createLock();
    await lock.sessionOpened(new FakeSession());
    await lock.handOver();

    // A reconnect inside the hold-off does not take the lock back either.
    lock.sessionLost();
    await lock.sessionOpened(new FakeSession());
    await vi.advanceTimersByTimeAsync(BACKGROUND_JOB_LOCK_HAND_OVER_HOLD_OFF_MS - 1);
    expect(FakeSession.database.holder).toBeNull();
    expect(lock.canStart()).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(lock.canStart()).toBe(true);
  });

  it('쥐지 않은 API도 넘기라는 요청 뒤에는 90초 동안 쥐지 않는다', async () => {
    FakeSession.database.holder = new FakeSession();
    const { lock } = createLock();
    await lock.sessionOpened(new FakeSession());

    await lock.handOver();
    FakeSession.database.holder = null;
    await vi.advanceTimersByTimeAsync(BACKGROUND_JOB_LOCK_HAND_OVER_HOLD_OFF_MS - 1);
    expect(lock.canStart()).toBe(false);
  });

  it('잠금을 묻는 사이 넘기기가 시작되면 얻은 잠금을 돌려준다', async () => {
    const { lock } = createLock();
    let answer!: (result: unknown) => void;
    const queries: string[] = [];
    const session = {
      query: (text: string) => {
        queries.push(text);
        return text.includes('pg_try_advisory_lock')
          ? new Promise((resolve) => (answer = resolve))
          : Promise.resolve();
      },
    };
    const opened = lock.sessionOpened(session);
    await lock.handOver();

    answer({ rows: [{ locked: true }] });
    await opened;

    expect(lock.canStart()).toBe(false);
    expect(queries.at(-1)).toContain('pg_advisory_unlock');
  });

  it('도는 실행이 오래 걸려도 끝나기 전에는 풀지 않는다', async () => {
    const { lock } = createLock();
    const session = new FakeSession();
    await lock.sessionOpened(session);
    let finish!: () => void;
    lock.track(new Promise<void>((resolve) => (finish = resolve)));

    const handedOver = lock.handOver();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(FakeSession.database.holder).toBe(session);
    expect(lock.canStart()).toBe(false);

    finish();
    await handedOver;
    expect(FakeSession.database.holder).toBeNull();
  });

  it('켜진 작업이 없는 API는 잠금을 묻지 않고, 작업이 들어오면 그때 쥔다', async () => {
    const { lock, scrapeGate, acquired } = createLock('public', { joined: false });
    const session = new FakeSession();
    await lock.sessionOpened(session);
    await vi.advanceTimersByTimeAsync(BACKGROUND_JOB_LOCK_RETRY_MS * 3);
    expect(session.queries).toEqual([]);
    expect(lock.canStart()).toBe(false);
    expect(scrapeGate.refuses()).toBe(false);

    lock.join(acquired);
    lock.join();
    await vi.advanceTimersByTimeAsync(0);
    expect(lock.canStart()).toBe(true);
    expect(acquired).toHaveBeenCalledOnce();
    expect(session.queries).toHaveLength(1);
  });

  it('답을 기다리는 동안 같은 세션에서 두 번 묻지 않는다', async () => {
    const { lock } = createLock('public', { joined: false });
    let answer!: (result: unknown) => void;
    const query = vi.fn((text: string) =>
      text.includes('pg_try_advisory_lock')
        ? new Promise((resolve) => (answer = resolve))
        : Promise.resolve(),
    );
    await lock.sessionOpened({ query });
    lock.join();
    await lock.handOver();

    // The hold-off ends while the first answer is still out: two locks of one session would need two unlocks.
    await vi.advanceTimersByTimeAsync(BACKGROUND_JOB_LOCK_HAND_OVER_HOLD_OFF_MS);
    expect(query).toHaveBeenCalledTimes(1);

    answer({ rows: [{ locked: true }] });
    await vi.advanceTimersByTimeAsync(0);
    expect(lock.canStart()).toBe(true);
  });

  it('잠금을 풀지 못하면 쥔 채로 작업을 이어 간다', async () => {
    const { lock, scrapeGate } = createLock();
    const session = new FakeSession();
    await lock.sessionOpened(session);
    session.failNext = true;

    await lock.handOver();

    expect(lock.canStart()).toBe(true);
    expect(scrapeGate.refuses()).toBe(false);
  });

  it('넘기는 중에 다시 부르면 같은 넘기기를 기다린다', async () => {
    const { lock } = createLock();
    const session = new FakeSession();
    await lock.sessionOpened(session);

    await Promise.all([lock.handOver(), lock.handOver()]);

    expect(session.queries.filter(({ text }) => text.includes('unlock'))).toHaveLength(1);
  });
});
