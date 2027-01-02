import { describe, expect, it } from 'vitest';

import {
  decideRepeats,
  invalidReasons,
  judgeConflicts,
  judgeConnections,
  judgeCpu,
  judgeCredit,
  judgeInstance,
  judgeWriteLatency,
  databaseWaitShare,
} from './judge.mjs';

const minutes = (values: readonly number[]) =>
  values.map((value, index) => ({
    at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    value,
  }));
const window = (length: number) => ({
  from: '2026-01-01T00:00:00.000Z',
  to: new Date(Date.UTC(2026, 0, 1, 0, length)).toISOString(),
});

describe('기준 1a: DB CPU 5분 평균 70%', () => {
  it.each([
    [[70, 70, 70, 70, 70, 10], '걸림'],
    [[69.9, 69.9, 69.9, 69.9, 69.9, 69.9], '안 걸림'],
    [[100, 100, 100, 10, 10, 10], '안 걸림'],
  ])('%j → %s', (values, verdict) => {
    expect(judgeCpu({ points: minutes(values), ...window(6) }).verdict).toBe(verdict);
  });

  it('1분 값이 하나라도 비면 못 잼이다', () => {
    const points = minutes([90, 90, 90, 90, 90, 90]).toSpliced(2, 1);
    expect(judgeCpu({ points, ...window(6) }).verdict).toBe('못 잼');
  });
});

describe('기준 1b: credit 순 소비 시간당 12', () => {
  const fiveMinutes = (values: readonly number[]) =>
    values.map((value, index) => ({
      at: new Date(Date.UTC(2026, 0, 1, 0, index * 5)).toISOString(),
      value,
    }));

  it.each([
    [2, '안 걸림'],
    [2.01, '걸림'],
  ])('5분 값 %s 열둘 → %s', (value, verdict) => {
    const result = judgeCredit({
      points: fiveMinutes(Array(12).fill(value) as number[]),
      ...window(60),
    });
    expect(result.verdict).toBe(verdict);
  });

  it.each([60, 55])('구간 %i분에 5분 값이 열하나면 못 잼이다', (length) => {
    const points = fiveMinutes(Array(11).fill(9) as number[]);
    expect(judgeCredit({ points, ...window(length) }).verdict).toBe('못 잼');
  });
});

describe('기준 2: 연결', () => {
  const samples = (busy: (index: number) => number, total: (index: number) => number) =>
    Array.from({ length: 60 }, (_, index) => ({
      at: Date.UTC(2026, 0, 1) + index * 5_000,
      busy: busy(index),
      total: total(index),
    }));

  it.each([
    [
      '표본 90%가 5',
      samples(
        (i) => (i % 10 ? 5 : 0),
        () => 10,
      ),
      '걸림',
    ],
    [
      '표본 88%가 5',
      samples(
        (i) => (i % 8 ? 5 : 0),
        () => 10,
      ),
      '안 걸림',
    ],
    [
      '백오피스 몫 7을 더해 63',
      samples(
        () => 0,
        () => 56,
      ),
      '걸림',
    ],
    [
      '백오피스 몫 7을 더해 62',
      samples(
        () => 0,
        () => 55,
      ),
      '안 걸림',
    ],
  ])('%s → %s', (_name, value, verdict) => {
    expect(judgeConnections({ samples: value }).verdict).toBe(verdict);
  });

  it('5분보다 짧은 구간은 못 잼이다', () => {
    expect(
      judgeConnections({
        samples: samples(
          () => 6,
          () => 10,
        ).slice(0, 40),
      }).verdict,
    ).toBe('못 잼');
  });
});

describe('DB 대기 몫(LT-G2)', () => {
  const base = {
    seconds: 60,
    busyAverage: 1,
    waitingAverage: null,
    databaseWaitingAverage: null,
    idleBusyAverage: 0,
    apiRequestSeconds: 100,
    hashSeconds: 0,
    codeRequests: 0,
    otherHashQueued: 0,
    dispatcherSeconds: 0,
    crowdedRequestSeconds: 0,
  };

  it.each([
    ['아래값이 절반', { busyAverage: 50 / 60 }, '절반 이상'],
    ['위값이 절반보다 조금 작음', { busyAverage: 29.9 / 60 }, '절반 미만'],
    [
      '위값이 절반이고 아래값은 절반 아래',
      { busyAverage: 0.5, apiRequestSeconds: 60, dispatcherSeconds: 1 },
      '모름',
    ],
    ['hash를 빼면 남는 요청 시간이 없음', { hashSeconds: 100 }, '모름'],
    ['발송기 몫을 빼면 절반 아래지만 위값은 절반 위', { dispatcherSeconds: 20 }, '모름'],
    ['code 요청이 일부러 늦춘 시간', { busyAverage: 0.5, codeRequests: 125 }, '모름'],
  ])('%s → %s', (_name, change, share) => {
    expect(databaseWaitShare({ ...base, ...change }).share).toBe(share);
  });

  it('짧게 몰린 pool 대기를 놓치지 않는다(시간의 20%에 요청 40개가 연결 6개를 기다림)', () => {
    const result = databaseWaitShare({
      ...base,
      busyAverage: 2,
      apiRequestSeconds: 576,
      crowdedRequestSeconds: 480,
    });
    expect(result.low).toBeCloseTo(0.21, 2);
    expect(result).toMatchObject({ high: 1, share: '모름' });
  });

  it('줄 선 가입 hash가 많아 짧은 값이 0 이하면 절반 미만이라고 하지 않는다', () => {
    const result = databaseWaitShare({
      ...base,
      busyAverage: 20 / 60,
      apiRequestSeconds: 147,
      codeRequests: 210,
      otherHashQueued: 42,
    });
    expect(result).toMatchObject({ high: 1, share: '모름' });
  });

  it('DB가 일하던 때의 pool 대기는 두 값에 모두 넣고 추정 구간은 쓰지 않는다', () => {
    const result = databaseWaitShare({
      ...base,
      busyAverage: 0.1,
      waitingAverage: 1,
      databaseWaitingAverage: 1,
      crowdedRequestSeconds: 1_000,
    });
    expect(result.low).toBeCloseTo(0.66);
    expect(result.high).toBeCloseTo(0.66);
    expect(result.share).toBe('절반 이상');
  });

  it('DB가 일하고 있지 않던 때의 pool 대기는 위값에만 넣는다', () => {
    const result = databaseWaitShare({
      ...base,
      busyAverage: 0.1,
      waitingAverage: 1,
      databaseWaitingAverage: 0.25,
    });
    expect(result.low).toBeCloseTo(0.21);
    expect(result.high).toBeCloseTo(0.66);
    expect(result.share).toBe('모름');
  });

  it('읽지 못한 값이 있으면 모름이다', () => {
    expect(databaseWaitShare({ ...base, hashSeconds: null }).share).toBe('모름');
  });
});

describe('기준 3: 쓰기 지연', () => {
  const operation = (change = {}) => ({
    operation: 'renew',
    count: 100,
    p95Ms: 300,
    routeAverageMs: 50,
    apiAverageMs: 50,
    hashAverageMs: 0,
    ...change,
  });

  it.each([
    ['300 ms', {}, '절반 이상', '안 걸림'],
    ['301 ms, DB 절반 이상', { p95Ms: 301 }, '절반 이상', '걸림'],
    ['301 ms, DB 절반 미만', { p95Ms: 301 }, '절반 미만', '안 걸림'],
    ['301 ms, 몫을 모름', { p95Ms: 301 }, '모름', '못 잼'],
    ['BFF와 망의 몫을 뺌', { p95Ms: 340, routeAverageMs: 90 }, '절반 이상', '안 걸림'],
    ['hash 시간을 뺌', { p95Ms: 500, hashAverageMs: 200 }, '절반 이상', '안 걸림'],
    ['code 요청은 420 ms까지', { operation: 'send-code', p95Ms: 420 }, '절반 이상', '안 걸림'],
    ['code 요청 421 ms', { operation: 'send-code', p95Ms: 421 }, '절반 이상', '걸림'],
  ] as const)('%s, 몫 %s → %s', (_name, change, share, verdict) => {
    expect(judgeWriteLatency({ operations: [operation(change)], share }).verdict).toBe(verdict);
  });

  it('표본이 없는 작업이 있으면 못 잼이다', () => {
    const operations = [operation(), operation({ operation: 'login', count: 0 })];
    expect(judgeWriteLatency({ operations, share: '절반 미만' }).verdict).toBe('못 잼');
  });
});

describe('기준 4: 충돌 0.1%', () => {
  const none = { retries: 0, exhausted: 0, deadlocks: 0, renewalConflicts: 0 };

  it.each([
    [{ ...none, retries: 1 }, 1_000, '걸림'],
    [{ ...none, exhausted: 1 }, 1_001, '안 걸림'],
    [{ retries: 1, exhausted: 1, deadlocks: 1, renewalConflicts: 1 }, 4_000, '걸림'],
    [none, 0, '못 잼'],
    [{ ...none, deadlocks: null }, 1_000, '못 잼'],
  ])('%j ÷ %d → %s', (counts, writes, verdict) => {
    expect(judgeConflicts({ ...counts, writes }).verdict).toBe(verdict);
  });
});

describe('기준 5: API instance', () => {
  const slow = Array.from({ length: 6 }, () => ({ count: 100, failed: 0, p95Ms: 1_501 }));
  const fine = Array.from({ length: 6 }, () => ({ count: 100, failed: 0, p95Ms: 1_500 }));
  const failing = Array.from({ length: 6 }, () => ({ count: 100, failed: 1, p95Ms: 10 }));

  it.each([
    ['넘지 않음', fine, '절반 미만', null, '안 걸림'],
    ['5분만 넘음', [...slow.slice(1), ...fine], '절반 미만', slow, '안 걸림'],
    ['DB가 원인', slow, '절반 이상', slow, '안 걸림'],
    ['DB 몫을 모름', slow, '모름', slow, '못 잼'],
    ['비교 구간이 없음', slow, '절반 미만', null, '못 잼'],
    ['비교 구간은 넘지 않음', slow, '절반 미만', fine, '안 걸림'],
    ['비교 구간도 넘음', slow, '절반 미만', slow, '걸림'],
    ['실패율 1%', failing, '절반 미만', failing, '걸림'],
  ] as const)('%s → %s', (_name, measured, share, compared, verdict) => {
    expect(judgeInstance({ minutes: measured, share, compared }).verdict).toBe(verdict);
  });

  it('DB 몫을 몰라도 비교 구간을 돌리고, hash를 빼서 넘지 않으면 안 걸림이다', () => {
    const judged = (compared: typeof slow | null) =>
      judgeInstance({ minutes: slow, share: '모름', compared });
    expect(judged(null)).toMatchObject({ verdict: '못 잼', needsComparison: true });
    expect(judged(fine).verdict).toBe('안 걸림');
    expect(judged(slow)).toMatchObject({ verdict: '못 잼', needsComparison: false });
    expect(
      judgeInstance({ minutes: slow, share: '절반 이상', compared: null }).needsComparison,
    ).toBe(false);
  });

  it('비교 구간을 돌려야 하는지 알려 준다', () => {
    expect(
      judgeInstance({ minutes: slow, share: '절반 미만', compared: null }).needsComparison,
    ).toBe(true);
    expect(
      judgeInstance({ minutes: fine, share: '절반 미만', compared: null }).needsComparison,
    ).toBe(false);
  });
});

describe('무효 조건', () => {
  const valid = {
    completed: true,
    imagesMatch: true,
    loadCpuMaxPercent: 80,
    droppedIterations: 0,
    limitedJourneyRequests: 0,
    sampleGaps: 0,
    missingAwsPeriods: 0,
    burstEmptied: false,
    unpreparedRatio: 0.01,
    rejectedLoginRatio: 0.01,
    entrySignalsLeftOut: 0,
    rehearsal: false,
  };

  it('모두 맞으면 이유가 없다', () => {
    expect(invalidReasons(valid)).toEqual([]);
  });

  it.each([
    ['completed', false],
    ['completed', undefined],
    ['imagesMatch', false],
    ['imagesMatch', null],
    ['loadCpuMaxPercent', 80.1],
    ['loadCpuMaxPercent', null],
    ['droppedIterations', 1],
    ['limitedJourneyRequests', 1],
    ['sampleGaps', 1],
    ['missingAwsPeriods', 1],
    ['missingAwsPeriods', null],
    ['burstEmptied', true],
    ['burstEmptied', null],
    ['unpreparedRatio', 0.011],
    ['unpreparedRatio', null],
    ['rejectedLoginRatio', 0.011],
    ['rejectedLoginRatio', null],
    ['entrySignalsLeftOut', 1],
    ['entrySignalsLeftOut', null],
    ['rehearsal', true],
  ] as const)('%s=%s이면 무효다', (key, value) => {
    expect(invalidReasons({ ...valid, [key]: value })).toHaveLength(1);
  });
});

describe('같은 단계의 반복', () => {
  it.each([
    [['안 걸림', '안 걸림'], '안 걸림'],
    [['걸림', '걸림'], '걸림'],
    [['걸림', '안 걸림'], '못 잼'],
    [['걸림', '안 걸림', '걸림'], '걸림'],
    [['걸림', '안 걸림', '못 잼'], '못 잼'],
    [['안 걸림'], '못 잼'],
  ] as const)('%j → %s', (verdicts, verdict) => {
    expect(decideRepeats(verdicts).verdict).toBe(verdict);
  });

  it('두 번의 판정이 다르면 세 번째를 돌리라고 한다', () => {
    expect(decideRepeats(['걸림', '안 걸림']).needsAnother).toBe(true);
    expect(decideRepeats(['걸림', '걸림']).needsAnother).toBe(false);
  });

  it('세 번 돌렸으면 더 돌리라고 하지 않는다', () => {
    expect(decideRepeats(['걸림', '안 걸림', '못 잼']).needsAnother).toBe(false);
  });
});
