import { describe, expect, it } from 'vitest';

import {
  accountProblems,
  alignedStart,
  clockOffset,
  k6Command,
  mailLedger,
  mailProblem,
  memoryProblems,
  nextSerial,
  notificationArguments,
  problemText,
  quietMailCounts,
  redact,
  startProblems,
  targetProblems,
} from './run-checks.mjs';
import { STAGES } from './stages.js';

const stageOf = (name: string) => {
  const stage = STAGES[name];
  if (!stage) throw new Error(`unknown stage: ${name}`);
  return stage;
};
const ADDRESS = '172.26.0.10';
const match = (field: object, right: unknown) => ({ match: { op: '==', left: field, right } });
const toReference = match({ payload: { protocol: 'ip', field: 'daddr' } }, ADDRESS);
const rule = (chain: string, ...expr: object[]) => ({ rule: { chain, expr } });
const RULES = {
  accept: rule('k6_out', toReference, { accept: null }),
  reject: rule('k6_out', { counter: 'k6_rejected' }, { reject: { type: 'icmpx' } }),
  jump: rule('output', match({ meta: { key: 'skuid' } }, 999), { jump: { target: 'k6_out' } }),
};
const target = {
  runId: 'run123',
  sinkRunId: 'run123',
  referenceAddress: ADDRESS,
  environment: {},
  k6UserId: 999,
  ruleset: { nftables: [RULES.accept, RULES.reject, RULES.jump] },
};

describe('대상 확인', () => {
  it('회차의 참조 host이고 차단 규칙이 있으면 통과한다', () => {
    expect(targetProblems(target)).toEqual([]);
  });

  const notPrivate = 'the target is not a private address the stress guard allows';
  const otherRun = 'the mail server is not of this run';
  const openEgress = 'the egress rules of the k6 user are missing or changed';
  const rules = (...nftables: object[]) => ({ ruleset: { nftables } });
  const counted = rule('k6_out', { counter: 'k6_rejected' });
  const partly = rule('k6_out', toReference, { reject: { type: 'icmpx' } });
  it.each([
    ['다른 회차의 메일 서버', { sinkRunId: 'other1' }, otherRun],
    ['회차 id를 읽지 못함', { runId: undefined, sinkRunId: undefined }, otherRun],
    [
      '운영 override',
      { environment: { STRESS_ALLOW_PRODUCTION: 'I_UNDERSTAND' } },
      'STRESS_ALLOW_PRODUCTION is set',
    ],
    [
      '허용 host에 운영 이름',
      { environment: { STRESS_ALLOWED_HOSTS: 'a.internal,Dormduri.com' } },
      'STRESS_ALLOWED_HOSTS has a production name',
    ],
    ['운영 이름', { referenceAddress: 'dormduri.com' }, notPrivate],
    ['공인 주소', { referenceAddress: '8.8.8.8' }, notPrivate],
    ['이 host 자신', { referenceAddress: '127.0.0.1' }, notPrivate],
    ['규칙을 읽지 못함', { ruleset: null }, openEgress],
    ['거절 규칙이 없음', rules(RULES.accept, RULES.jump), openEgress],
    ['끝 규칙이 세기만 함', rules(RULES.accept, counted, RULES.jump), openEgress],
    ['거절에 조건이 붙음', rules(RULES.accept, partly, RULES.jump), openEgress],
    ['k6 사용자를 고르는 규칙이 없음', rules(RULES.accept, RULES.reject), openEgress],
    ['다른 사용자에게 건 규칙', { k6UserId: 1_000 }, openEgress],
    [
      '다른 주소를 여는 규칙',
      rules(rule('k6_out', { accept: null }), RULES.accept, RULES.reject, RULES.jump),
      openEgress,
    ],
  ])('%s이면 시작하지 않는다', (_, change, problem) => {
    expect(targetProblems({ ...target, ...change })).toContain(problem);
  });

  it('허용 host 환경 변수로 운영 이름을 열 수 없다', () => {
    expect(
      targetProblems({
        ...target,
        referenceAddress: 'dormduri.com',
        environment: { STRESS_ALLOWED_HOSTS: 'dormduri.com' },
      }).length,
    ).toBeGreaterThan(0);
  });
});

describe('시작 조건', () => {
  const now = Date.parse('2027-01-05T10:00:00Z');
  const stage = stageOf('journey-100-long');
  const hoursAgo = (hours: number) => now - hours * 3_600_000;

  it('시간과 burst가 남으면 시작한다', () => {
    expect(startProblems({ stage, now, createdAt: hoursAgo(5), burstPercent: 60 })).toEqual([]);
  });

  it.each([
    ['11시간 전에 끝나지 않음', { createdAt: hoursAgo(10) }],
    ['만든 시각이 뒤', { createdAt: hoursAgo(-1) }],
    ['burst가 단계 몫보다 작음', { burstPercent: 17 }],
    ['burst를 읽지 못함', { burstPercent: null }],
  ])('%s이면 시작하지 않는다', (_, change) => {
    expect(
      startProblems({ stage, now, createdAt: hoursAgo(5), burstPercent: 60, ...change }),
    ).toHaveLength(1);
  });

  it('재는 구간의 시작을 5분 경계에 맞춘다', () => {
    const start = alignedStart(now + 1_000, stage);
    expect(new Date(start + 3 * 60_000).toISOString()).toBe('2027-01-05T10:05:00.000Z');
    expect(alignedStart(now + 1_000, stageOf('journey-25'))).toBe(now + 1_000);
  });
});

describe('참조 host를 먼저 만든 회차', () => {
  const HOUR = 3_600_000;
  const stage = { ...stageOf('journey-25'), minutes: 60 };
  const start = (hostHours: number) =>
    startProblems({
      ...{ stage, now: 40 * HOUR, burstPercent: 90 },
      createdAt: 39 * HOUR,
      hostCreatedAt: (40 - hostHours) * HOUR,
    });

  it('host를 만든 뒤 31시간 안에 끝나는 단계만 시작한다', () => {
    // 단계 60분에 앞뒤 2분을 더한다.
    expect(start(31 - 62 / 60)).toEqual([]);
    expect(start(31 - 61 / 60)).toEqual([
      'the stage would not end within 31 hours of making the reference host',
    ]);
  });
});

describe('메일 수 대조', () => {
  it('두 차이가 같을 때만 통과한다', () => {
    const sink = { before: 10, after: 30 };
    expect(mailProblem({ sink, api: { before: 100, after: 120 } })).toBeNull();
    expect(mailProblem({ sink, api: { before: 100, after: 121 } })).toContain('20');
  });

  it('결과를 모르는 메일은 그 수만큼 더 받은 것까지 맞는 것으로 본다', () => {
    const problem = (received: number, unknown: number) =>
      mailProblem({
        sink: { before: 10, after: 10 + received },
        api: { before: 100, after: 120, unknown },
      });
    for (const received of [20, 22, 24]) expect(problem(received, 4)).toBeNull();
    expect(problem(25, 4)).toContain('25');
    expect(problem(19, 4)).toContain('19');
    expect(problem(21, 0)).toContain('21');
  });

  it('견줄 때마다 그사이에 늘어난 수만 보고, 모르는 메일도 그사이의 몫만 넘긴다', () => {
    const mail = mailLedger({ sink: 10, api: 100, unknown: 7 });
    expect(mail.compare({ sink: 32, api: 120, unknown: 9 })).toBeNull();
    // 앞 구간의 모르는 메일 아홉은 이 구간의 차이를 덮지 않는다.
    expect(mail.compare({ sink: 53, api: 140, unknown: 9 })).toContain('21');
    expect(mail.compare({ sink: 63, api: 150, unknown: 9 })).toBeNull();
  });

  it('새 API가 0에서 세기 시작하면 API의 두 수만 0에서 견준다', () => {
    const mail = mailLedger({ sink: 30, api: 120, unknown: 4 });
    mail.countFromZero();
    expect(mail.compare({ sink: 35, api: 4, unknown: 1 })).toBeNull();
    mail.countFromZero();
    expect(mail.compare({ sink: 41, api: 4, unknown: 1 })).toContain('6');
  });

  const counted = (accepted: number, unknown: number, lag: number | null = 0) => ({
    'api_auth_mail_dispatch_total{outcome="accepted"}': accepted,
    'api_auth_mail_dispatch_total{outcome="unknown"}': unknown,
    'api_auth_mail_dispatch_total{outcome="failed"}': 9,
    ...(lag !== null && { api_auth_mail_outbox_lag_seconds: lag }),
  });
  const four = (...last: ReturnType<typeof counted>[]) =>
    [...Array.from({ length: 4 - last.length }, () => counted(20, 4)), ...last].map((api) => ({
      api,
    }));

  it('마지막 표본 넷에서 대기열이 비고 두 수가 그대로일 때만 수를 낸다', () => {
    expect(quietMailCounts([{ api: counted(3, 0, 5) }, ...four()])).toEqual({
      api: 20,
      unknown: 4,
    });
    expect(quietMailCounts(four().slice(1))).toBeNull();
    expect(quietMailCounts(four(counted(21, 4)))).toBeNull();
    expect(quietMailCounts(four(counted(20, 5)))).toBeNull();
    expect(quietMailCounts(four(counted(20, 4, 1)))).toBeNull();
  });

  it('API가 둘이면 두 수를 더하고, 대기열은 값을 낸 쪽만 본다', () => {
    const both = { apis: [{ values: counted(20, 1) }, { values: counted(5, 2, null) }] };
    expect(quietMailCounts([both, both, both, both])).toEqual({ api: 25, unknown: 3 });
  });
});

describe('실행 번호', () => {
  const ran = (name: string, more = {}) => ({ name, completed: true, ...more });

  it('이름 끝의 번호를 이어 세고 마지막 계정 단계와 같은 단계의 회수를 찾는다', () => {
    const earlier = ['01-accounts', '02-idle', '03-burst', 'notes'].map((name) => ran(name));
    expect(nextSerial(earlier, 'burst')).toEqual({ serial: 4, accountSerial: 1, attempt: 2 });
    expect(nextSerial([], 'accounts')).toEqual({ serial: 1, accountSerial: 1, attempt: 1 });
    expect(nextSerial([], 'idle')).toMatchObject({ accountSerial: null });
  });

  it('계정 단계를 다시 돌리면 새 번호로 새 계정을 만든다', () => {
    expect(nextSerial([ran('01-accounts'), ran('02-idle')], 'accounts')).toEqual({
      serial: 3,
      accountSerial: 3,
      attempt: 1,
    });
  });

  it('끝까지 가지 못한 계정 단계의 번호는 쓰지 않는다', () => {
    const failed = [
      ran('01-accounts'),
      ran('02-accounts', { completed: undefined, refused: true }),
      ran('03-accounts', { completed: false }),
    ];
    expect(nextSerial(failed, 'h1')).toEqual({ serial: 4, accountSerial: 1, attempt: 1 });
    expect(nextSerial(failed.slice(1), 'h1').accountSerial).toBeNull();
  });

  it('회수는 마지막 계정 단계 뒤에 시작한 것만 센다', () => {
    const earlier = [
      ran('01-accounts'),
      ran('02-burst'),
      ran('03-accounts'),
      ran('04-burst', { completed: undefined, refused: true }),
      ran('05-burst', { completed: false }),
    ];
    expect(nextSerial(earlier, 'burst')).toMatchObject({ accountSerial: 3, attempt: 2 });
  });
});

describe('미리 만든 계정', () => {
  const problems = (name: string, change = {}) =>
    accountProblems({ stage: stageOf(name), accountSerial: 1, attempt: 1, ...change });

  it('계정 단계가 끝나지 않았으면 그 계정을 쓰는 단계를 시작하지 않는다', () => {
    expect(problems('h1')).toEqual([]);
    expect(problems('h1', { accountSerial: null })).toHaveLength(1);
    expect(problems('journey-237', { accountSerial: null })).toHaveLength(1);
    expect(problems('auth-237', { accountSerial: null })).toEqual([]);
  });

  it('같은 계정으로 돌릴 수 있는 회수를 넘으면 계정을 다시 만들게 한다', () => {
    expect(problems('attack', { attempt: 2 })).toHaveLength(1);
    expect(problems('burst', { attempt: 3 })).toEqual([]);
    expect(problems('burst', { attempt: 4 })).toHaveLength(1);
    expect(problems('h1', { attempt: 9 })).toEqual([]);
  });
});

describe('k6 명령', () => {
  const token = 't'.repeat(40);
  const { args, environment } = k6Command({
    stage: stageOf('journey-25'),
    run: { LOAD_TEST_RUN_ID: 'run123', LOAD_TEST_REFERENCE_ADDRESS: ADDRESS },
    serial: 4,
    accountSerial: 1,
    attempt: 1,
    token,
    localAddresses: '10.0.0.0-10.0.0.15',
    scripts: '/scripts',
    output: '/out',
    environment: { PATH: '/bin', STRESS_ALLOWED_HOSTS: 'dormduri.com', K6_VUS: '1' },
  });

  it('token은 환경 변수로만 주고 인자에 넣지 않는다', () => {
    expect(args.join(' ')).not.toContain(token);
    expect(environment.LOAD_TEST_READER_TOKEN).toBe(token);
  });

  it('부른 쪽의 K6 설정과 허용 host를 물려받지 않는다', () => {
    expect(environment).toMatchObject({
      PATH: '/bin',
      LOAD_TEST_USERS: '25',
      LOAD_TEST_SECONDS: '120',
    });
    expect(environment.K6_VUS).toBeUndefined();
    expect(environment.STRESS_ALLOWED_HOSTS).toBeUndefined();
  });

  it('주소 하나를 쓰는 단계는 그 주소만 준다', () => {
    const shared = k6Command({
      stage: stageOf('shared-address-20'),
      run: {},
      serial: 1,
      accountSerial: 1,
      attempt: 1,
      token,
      localAddresses: '10.0.0.0-10.0.0.7,10.0.1.16-10.0.1.23',
      scripts: '/scripts',
      output: '/out',
      environment: {},
    });
    expect(shared.args).toContain('10.0.1.18');
    // 요청 기록의 주소 차례도 그 주소 하나여야 로그인 최대를 바르게 센다.
    expect(shared.environment.LOAD_TEST_ADDRESS_INDEX).toBe('10');
    expect(environment.LOAD_TEST_ADDRESS_INDEX).toBe('');
  });
});

describe('회원의 알림을 만드는 명령', () => {
  it('회원이 로그인하는 계정에 단계보다 길게 쓴다', () => {
    // 5분 경계를 기다리는 시간과 준비 2분을 더한다.
    expect(
      notificationArguments({
        stage: { ...stageOf('journey-237'), members: 3, minutes: 1, alignMinutes: 5 },
        accountSerial: 4,
      }),
    ).toEqual([4, 120, 480, '799,798,797']);
    expect(
      notificationArguments({
        stage: { ...stageOf('reconnect-60'), members: 2 },
        accountSerial: 4,
      }).slice(1),
    ).toEqual([240, 780, '799,798']);
  });

  it('적은 계정으로 돌리는 배선 확인은 k6와 같은 계정을 고른다', () => {
    expect(
      notificationArguments({
        stage: { ...stageOf('journey-25'), members: 3, accounts: 30 },
        accountSerial: 1,
      }).at(-1),
    ).toBe('19,18,17');
  });
});

describe('두 host의 시계 차이', () => {
  it('가장 빨리 돌아온 답의 가운데 시각과 견준다', () => {
    expect(
      clockOffset([
        { sentAt: 1_000, answeredAt: 1_200, remote: 1_900 },
        { sentAt: 2_000, answeredAt: 2_010, remote: 2_012 },
        { sentAt: 3_000, answeredAt: 3_030, remote: 3_500 },
      ]),
    ).toBe(7);
    expect(clockOffset([])).toBeNull();
  });
});

describe('오류 문구', () => {
  it('여러 줄을 한 줄로 만들고 값을 가린다', () => {
    const text = problemText(
      new Error('Command failed: ssh ubuntu@172.26.0.10\n  FAILED step=api-pair\r\n\nkey-value\n'),
      ['key-value'],
    );
    expect(text).toBe('Command failed: ssh <email> FAILED step=api-pair <secret>');
  });
});

describe('남은 memory', () => {
  it.each([
    [786_432, []],
    [786_431, ['memory left 786431 KiB, two APIs need 786432 KiB']],
    [Number.NaN, ['memory left not read, two APIs need 786432 KiB']],
  ])('운영 전환의 하한보다 적으면 두 API를 띄우지 않는다(%d)', (available, problems) => {
    expect(memoryProblems(available)).toEqual(problems);
  });
});

describe('출력 가리기', () => {
  it('주소·email·비밀번호·token·cookie·code를 남기지 않는다', () => {
    const secrets = ['s3cret-token-value'];
    const text = [
      'dial 172.26.0.10:443 from 10.0.0.9',
      'ltrun123-0400001@kangwon.ac.kr',
      'Lt.run123.0400001.0',
      's3cret-token-value',
      'Bearer abc.def-ghi',
      '__Host-auth-token=eyJhbGciOi.x.y; Path=/',
      '{"code":"123456"}',
    ].join('\n');
    const shown = redact(text, secrets);
    for (const hidden of [
      '172.26.0.10',
      '10.0.0.9',
      'kangwon',
      'Lt.run123',
      's3cret',
      'abc.def',
      'eyJhbGciOi',
      '123456',
    ])
      expect(shown).not.toContain(hidden);
  });
});
