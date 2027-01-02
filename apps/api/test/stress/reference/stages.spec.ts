import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_GAP_SECONDS,
  ACCOUNT_LIMITS,
  ACCOUNT_POOL_SIZE,
  ADDRESS_LIMITS,
  ATTACK_ACCOUNTS,
  ATTACK_ADDRESSES,
  CODE_CHECK_GAP_SECONDS,
  DISTRIBUTED_FAILURES,
  FAILURE_FROM,
  JOURNEY_SECONDS,
  LOAD_ADDRESS_COUNT,
  MEMBER_PACES,
  NORMAL_LOGIN_SECONDS,
  RUN_ORDER,
  STAGES,
  burstAccount,
  burstNeeded,
  distributedFailureAccount,
  joinSeconds,
  loginFailurePlan,
  loginsPerAddress,
  memberAccount,
  resendWhenBusy,
  usesAccounts,
  waitBeforeFirstLogin,
  waitBeforeUsingCode,
  worstAccountReads,
  worstAddressRequests,
  wrongPasswordTurn,
} from './stages.js';

const journeys = Object.entries(STAGES).filter(([, stage]) => stage.script === 'journey');

describe('계정 준비', () => {
  it('가입이 부딪히던 간격(13초)보다 넓고, 단계 안에 계정을 모두 만든다', () => {
    expect(ACCOUNT_GAP_SECONDS).toBeGreaterThanOrEqual(30);
    const { users = 0, minutes = 0 } = STAGES.accounts ?? {};
    const rounds = Math.ceil(ACCOUNT_POOL_SIZE / users);
    expect(rounds * ACCOUNT_GAP_SECONDS).toBeLessThanOrEqual(minutes * 60);
  });

  it('부딪혀 503이면 기다렸다 다시 보내고, 여섯 번까지만 보낸다', () => {
    const sending = (...statuses: number[]) => {
      let [sent, waited] = [0, 0];
      const answer = resendWhenBusy(
        () => ({ status: statuses[Math.min(sent++, statuses.length - 1)] ?? 0 }),
        () => void (waited += 1),
      );
      return { status: answer.status, sent, waited };
    };
    expect(sending(201)).toEqual({ status: 201, sent: 1, waited: 0 });
    expect(sending(503, 503, 201)).toEqual({ status: 201, sent: 3, waited: 2 });
    // 저장됐는지 모르는 답은 다시 보내지 않는다.
    expect(sending(504, 201)).toEqual({ status: 504, sent: 1, waited: 0 });
    expect(sending(503)).toEqual({ status: 503, sent: 6, waited: 5 });
  });

  it('준비 요청만 code를 쓰기 전에 1~2초 기다린다', () => {
    expect(waitBeforeUsingCode('prepare-check-code', 0)).toBe(1);
    expect(waitBeforeUsingCode('prepare-check-code', 0.5)).toBe(1.5);
    expect(waitBeforeUsingCode('send-code', 0.5)).toBe(0);
  });
});

describe('대입 단계의 정상 로그인', () => {
  it('첫 로그인이 한 간격 안에 고르게 흩어지고, 틀리는 주소는 기다리지 않는다', () => {
    const slots = Array.from({ length: LOAD_ADDRESS_COUNT }, (_, slot) => slot);
    const waits = slots.slice(ATTACK_ADDRESSES).map(waitBeforeFirstLogin);
    for (const slot of slots.slice(0, ATTACK_ADDRESSES)) expect(waitBeforeFirstLogin(slot)).toBe(0);
    // 어느 1초에도 고르게 나눈 수보다 하나 넘게 몰리지 않는다.
    const even = Math.ceil(waits.length / NORMAL_LOGIN_SECONDS);
    for (let second = 0; second < NORMAL_LOGIN_SECONDS; second += 1)
      expect(
        waits.filter((wait) => Math.floor(wait) === second).length,
        `${second}초`,
      ).toBeLessThanOrEqual(even);
    expect(Math.max(...waits)).toBeLessThan(NORMAL_LOGIN_SECONDS);
    expect(NORMAL_LOGIN_SECONDS).toBeGreaterThanOrEqual(15);
  });
});

describe('H 단계의 틀린 비밀번호', () => {
  it('한 단계 안에서 같은 계정을 두 번 틀리지 않는다', () => {
    // 잠긴 계정은 hash를 부르지 않아, 겹치면 부하가 정한 것보다 가벼워진다.
    const iterations = Array.from({ length: 5 * 600 }, (_, index) => index);
    const turns = iterations.map(wrongPasswordTurn).filter((turn) => turn !== null);
    expect(turns).toHaveLength(iterations.length * 0.15);
    expect(new Set(turns.map((turn) => turn % 800)).size).toBe(turns.length);
  });
});

describe('미리 만든 계정의 몫', () => {
  const range = (length: number, account: (index: number) => number) =>
    new Set(Array.from({ length }, (_, index) => account(index)));
  const burst = (attempt: number) => range(240, (place) => burstAccount(attempt, place));
  const LOCK_MINUTES = 5;

  it('첫 몰림의 계정은 H1~H9가 틀리는 계정과 겹치지 않는다', () => {
    // 잠긴 계정은 준비 로그인을 못 한다. h9 바로 뒤가 burst다.
    const failures = DISTRIBUTED_FAILURES.perSecond * DISTRIBUTED_FAILURES.seconds;
    const failed = new Set([
      FAILURE_FROM,
      ...range(failures, distributedFailureAccount),
      ...range(3_000, (iteration) => FAILURE_FROM + (wrongPasswordTurn(iteration) ?? 0)),
    ]);
    expect(range(failures, distributedFailureAccount).size).toBe(failures);
    expect([...burst(1)].filter((account) => failed.has(account))).toEqual([]);
  });

  it('몰림 세 번이 서로 겹치지 않고 정상 로그인의 계정을 바꾸지 않는다', () => {
    expect(STAGES.burst?.runsPerAccounts).toBe(3);
    const used = [1, 2, 3].flatMap((attempt) => [...burst(attempt)]);
    expect(new Set(used).size).toBe(720);
    expect(Math.min(...used)).toBeGreaterThanOrEqual(FAILURE_FROM);
    expect(Math.max(...used)).toBeLessThan(ATTACK_ACCOUNTS);
  });

  it('대입이 잠근 계정은 다시 쓰기 전에 풀린다', () => {
    const attack = RUN_ORDER.indexOf('attack');
    for (const [index, name] of RUN_ORDER.entries()) {
      const stage = STAGES[name];
      if (index <= attack || !stage || !usesAccounts(stage) || name === 'unknown-email') continue;
      const between = RUN_ORDER.slice(attack + 1, index).reduce(
        (sum, entry) => sum + (STAGES[entry]?.minutes ?? 0),
        0,
      );
      expect({ name, unlocked: between >= LOCK_MINUTES }).toEqual({ name, unlocked: true });
    }
  });

  it('미리 만든 계정으로 로그인하는 단계를 가려낸다', () => {
    const names = Object.keys(STAGES).filter((name) => {
      const stage = STAGES[name];
      return stage && usesAccounts(stage);
    });
    expect(names).toEqual(
      expect.arrayContaining(['compare-237', 'addresses', 'burst', 'restart', 'journey-237']),
    );
    expect(names).not.toContain('auth-237');
    expect(names).not.toContain('accounts');
  });
});

describe('섞음의 회원', () => {
  const mixed = [
    ...['journey-25', 'journey-50', 'journey-100', 'journey-237', 'compare-237'],
    ...['journey-100-long', 'mail-delay-0', 'mail-delay-1000', 'threadpool-8', 'journey-500'],
  ];

  it('섞음 단계는 가입하는 사람과 같은 수의 회원을 두고, 인증만의 단계에는 회원이 없다', () => {
    for (const name of mixed) expect(STAGES[name]?.members).toBe(STAGES[name]?.users);
    expect(STAGES['public-read']?.members).toBe(STAGES['public-read']?.journeyUsers);
    for (const [name, users, minutes] of [
      ['auth-100', 100, 5],
      ['auth-237', 237, 15],
    ] as const) {
      expect(STAGES[name]).toMatchObject({ script: 'journey', users, minutes });
      expect(STAGES[name]?.members).toBeUndefined();
      expect(STAGES[name]?.judged).toBeUndefined();
    }
  });

  it('주소 하나의 로그인에 회원의 로그인이 든다', () => {
    const alone = worstAddressRequests({ users: 500 });
    const together = worstAddressRequests({ users: 500, members: 500 });
    expect(together.loginLong).toBe(alone.loginLong + 4);
    expect(together.loginShort).toBe(alone.loginShort + 4);
    expect(loginsPerAddress(STAGES['journey-500']!)).toBe(together.loginLong);
    // 한 주소만 쓰는 단계는 회원 모두가 그 주소로 로그인한다.
    expect(loginsPerAddress(STAGES['reconnect-60']!)).toBe(60);
    expect(loginsPerAddress(STAGES['two-apis']!)).toBe(2);
  });

  it('주소마다 ticket·접속·공지 목록·session을 실은 요청이 한도 안이고, 넘으면 계산이 잡아낸다', () => {
    const limits = ['ticket', 'connection', 'notices', 'session'] as const;
    for (const stage of Object.values(STAGES).filter(
      ({ members, addressIndex }) => members && addressIndex === undefined,
    )) {
      const worst = worstAddressRequests(stage);
      for (const limit of limits)
        expect(worst[limit]).toBeLessThanOrEqual(ADDRESS_LIMITS[limit].limit);
    }
    const crowded = worstAddressRequests({ users: 0, members: LOAD_ADDRESS_COUNT * 61 });
    for (const limit of ['ticket', 'connection', 'notices'] as const)
      expect(crowded[limit]).toBeGreaterThan(ADDRESS_LIMITS[limit].limit);
    expect(
      worstAddressRequests({ users: 0, members: LOAD_ADDRESS_COUNT * 201 }).session,
    ).toBeGreaterThan(ADDRESS_LIMITS.session.limit);
  });

  it('회원 한 명이 가장 많이 부르는 읽기가 계정 한도 안이고, 넘으면 계산이 잡아낸다', () => {
    for (const pace of Object.values(MEMBER_PACES))
      expect(worstAccountReads(pace)).toBeLessThanOrEqual(ACCOUNT_LIMITS.api.limit);
    expect(worstAccountReads({ ...MEMBER_PACES.mixed, screens: 60 })).toBeGreaterThan(
      ACCOUNT_LIMITS.api.limit,
    );
  });

  it('회원의 계정은 799번부터 거꾸로라 같은 단계의 다른 로그인과 겹치지 않는다', () => {
    expect(memberAccount(0)).toBe(FAILURE_FROM - 1);
    for (const { users, members = 0 } of Object.values(STAGES)) {
      if (!members) continue;
      const accounts = Array.from({ length: members }, (_, index) => memberAccount(index));
      expect(Math.min(...accounts)).toBeGreaterThanOrEqual(0);
      // 비교 구간은 0번부터 사용자 수만큼을 쓴다.
      if (users === 237) expect(Math.min(...accounts)).toBeGreaterThan(users);
    }
  });

  it('회원이 모두 붙는 시간은 초당 4명으로 로그인하고 30초를 더한 것이다', () => {
    expect(joinSeconds(STAGES['journey-100']!)).toBe(55);
    expect(joinSeconds(STAGES['reconnect-60']!)).toBe(180);
    expect(joinSeconds(STAGES['auth-100']!)).toBe(0);
    // 500명은 붙는 동안을 재지 않는다.
    expect(STAGES['journey-500']!.warmupMinutes * 60).toBeGreaterThanOrEqual(
      joinSeconds(STAGES['journey-500']!),
    );
  });
});

describe('API를 바꾸는 단계', () => {
  it('두 API를 5분 함께 두고도 옛 API를 멈춘 뒤 2분이 남는다', () => {
    const { rollout, minutes, members } = STAGES['two-apis']!;
    expect(members).toBe(237);
    expect(rollout).toMatchObject({ prepareAfterSeconds: 120, switchBySeconds: 300 });
    expect(rollout!.keepSeconds).toBe(300);
    expect(rollout!.switchBySeconds! + rollout!.keepSeconds + 120).toBeLessThanOrEqual(
      minutes * 60,
    );
  });

  it('한 주소 60명은 모두 붙은 뒤에 보낼 곳을 바꾸고 35초 뒤 옛 API를 멈춘다', () => {
    const stage = STAGES['reconnect-60']!;
    expect(stage).toMatchObject({ members: 60, minutes: 11 });
    expect(stage.rollout).toEqual({ switchAtSeconds: 210, keepSeconds: 35 });
    expect(joinSeconds(stage)).toBeLessThanOrEqual(stage.rollout!.switchAtSeconds!);
    const taken = Object.values(STAGES).filter(
      ({ addressIndex }) => addressIndex === stage.addressIndex,
    );
    expect(taken).toHaveLength(1);
  });

  it('판정하는 단계 뒤, API를 하나로 다시 만들기 전에 돈다', () => {
    const at = (name: string) => RUN_ORDER.indexOf(name);
    expect(RUN_ORDER.slice(at('threadpool-8'))).toEqual([
      ...['threadpool-8', 'two-apis', 'reconnect-60'],
      ...['heap-baseline', 'journey-500', 'settle'],
    ]);
    expect(RUN_ORDER.slice(RUN_ORDER.lastIndexOf('journey-100-long') + 1, at('addresses'))).toEqual(
      ['auth-100', 'auth-237'],
    );
    expect(Object.keys(STAGES)).not.toContain('h8');
  });
});

describe('단계 표', () => {
  it('정상 섞음은 주소 하나가 어느 창에서도 한도를 넘지 않는다', () => {
    for (const [, stage] of journeys) {
      const worst = worstAddressRequests(stage);
      expect(worst.codeCheck).toBeLessThanOrEqual(ADDRESS_LIMITS.codeCheck.limit);
      expect(worst.loginShort).toBeLessThanOrEqual(ADDRESS_LIMITS.loginShort.limit);
      expect(worst.loginLong).toBeLessThanOrEqual(ADDRESS_LIMITS.loginLong.limit);
    }
  });

  it('한도를 넘는 사용자 수는 위 계산이 잡아낸다', () => {
    expect(worstAddressRequests({ users: LOAD_ADDRESS_COUNT * 6 }).codeCheck).toBeGreaterThan(
      ADDRESS_LIMITS.codeCheck.limit,
    );
    expect(worstAddressRequests({ users: LOAD_ADDRESS_COUNT * 12 }).loginLong).toBeGreaterThan(
      ADDRESS_LIMITS.loginLong.limit,
    );
  });

  it('code 확인 간격과 반복 길이가 한도의 창보다 짧지 않다', () => {
    expect(CODE_CHECK_GAP_SECONDS).toBeGreaterThan(ADDRESS_LIMITS.codeCheck.seconds);
    expect(JOURNEY_SECONDS).toBeGreaterThanOrEqual(60);
  });

  it('틀린 비밀번호는 10%, 잠금은 2%이고 정한 사용자 수에서 실제 요청이 주소 한도 안이다', () => {
    const users = 500;
    const iterations = 200;
    let wrong = 0;
    let locked = 0;
    const perAddress = new Map<string, number>();
    for (let user = 1; user <= users; user += 1)
      for (let iteration = 0; iteration < iterations; iteration += 1) {
        const plan = loginFailurePlan(user, iteration);
        wrong += Number(plan.wrongFirst);
        locked += Number(plan.lockLast);
        const key = `${(user - 1) % LOAD_ADDRESS_COUNT}/${iteration}`;
        const logins = 1 + Number(plan.wrongFirst) + 5 * Number(plan.lockLast);
        perAddress.set(key, (perAddress.get(key) ?? 0) + logins);
      }
    expect(wrong / (users * iterations)).toBeCloseTo(0.1, 2);
    expect(locked / (users * iterations)).toBeCloseTo(0.02, 2);
    for (let address = 0; address < LOAD_ADDRESS_COUNT; address += 1)
      for (let first = 0; first + 11 <= iterations; first += 1) {
        const long = Array.from(
          { length: 11 },
          (_, step) => perAddress.get(`${address}/${first + step}`) ?? 0,
        );
        expect(long.reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(120);
        expect((long[0] ?? 0) + (long[1] ?? 0)).toBeLessThanOrEqual(30);
      }
  });

  it('한 주소의 로그인 한도를 다 쓰는 단계 뒤에는 저장소를 비운다', () => {
    const emptying = Object.entries(STAGES)
      .filter(([, stage]) => stage.exhaustsLoginLimit)
      .map(([name]) => name);
    expect(emptying).toEqual(
      expect.arrayContaining(['addresses', 'attack', 'unknown-email', 'h9']),
    );
    for (const name of emptying) expect(STAGES[name]?.after).toBe('restart-api');
  });

  it('이어지는 단계를 600초 창으로 더해도 주소 하나의 로그인이 한도 안이다', () => {
    for (const [index, name] of RUN_ORDER.entries()) {
      let total = 0;
      let minutes = 0;
      for (let back = index; back >= 0 && minutes < 10; back -= 1) {
        const stage = STAGES[RUN_ORDER[back] ?? ''];
        if (!stage || (back < index && stage.after)) break;
        total += loginsPerAddress(stage);
        if (back < index) minutes += stage.minutes;
        if (stage.before) break;
      }
      expect({ name, within: total <= ADDRESS_LIMITS.loginLong.limit }).toEqual({
        name,
        within: true,
      });
    }
  });

  it('한 주소로 한도를 채우는 단계는 빈 저장소에서 시작한다', () => {
    for (const [index, name] of RUN_ORDER.entries()) {
      const stage = STAGES[name];
      if (!stage?.exhaustsLoginLimit) continue;
      const previous = STAGES[RUN_ORDER[index - 1] ?? ''];
      // h9는 몇 번째에 막히는지를 보지 않고, 주소 하나 시험의 주소는 앞 단계가 거의 쓰지 않는다.
      if (['addresses', 'attack', 'unknown-email'].includes(name))
        expect(stage.before ?? previous?.after).toBe('restart-api');
    }
  });

  it('회차 순서는 모든 단계를 한 번 이상 부르고 500 단계와 그 heap 확인이 마지막이다', () => {
    expect([...new Set(RUN_ORDER)].toSorted()).toEqual(
      Object.keys(STAGES)
        .filter((name) => name !== 'smoke')
        .toSorted(),
    );
    expect(RUN_ORDER.slice(-3)).toEqual(['heap-baseline', 'journey-500', 'settle']);
    for (const name of ['journey-237', 'journey-100-long'])
      expect(RUN_ORDER.filter((entry) => entry === name)).toHaveLength(2);
  });

  it('부하 단계의 합이 착수 계획의 시간표를 넘지 않는다', () => {
    const minutes = RUN_ORDER.reduce((sum, name) => sum + (STAGES[name]?.minutes ?? 0), 0);
    expect(minutes).toBeLessThanOrEqual(400);
  });

  it('CPU 100%로 1분에 0.28%가 준다', () => {
    expect(burstNeeded({ minutes: 1 })).toBeCloseTo(0.278, 3);
    expect(burstNeeded({ minutes: 60 })).toBeCloseTo(16.67, 2);
  });

  it('대입 시나리오가 계정마다 5번까지만 틀리고도 주소 64개의 한도를 채울 계정이 있다', () => {
    expect(ACCOUNT_POOL_SIZE - 64).toBeGreaterThanOrEqual((64 * 119) / 5);
  });
});
