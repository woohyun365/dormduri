import { describe, expect, it } from 'vitest';

import { accountProblems, nextSerial } from './run-checks.mjs';
import { decide, repeats, runSeries, settingsProblems } from './series.mjs';
import type { JournalEntry, StageAnswer } from './series.mjs';
import { RUN_ORDER, STAGES } from './stages.js';

// 실제 단계 표와 번호 규칙으로 가짜 실행기를 돌려 차례·멈춤·건너뛰기를 본다.
const ended = (exit: number, more: Readonly<Record<string, unknown>> = {}): StageAnswer => {
  const { k6 = 0, images = true, mail = 'same', undo = 'done' } = more;
  return {
    exit,
    lines: [
      'STARTED x',
      `ENDED x k6=${String(k6)} images=${String(images)} during=done mail=${String(mail)} undo=${String(undo)}`,
    ],
  };
};
const refused = (...reasons: string[]): StageAnswer => ({
  exit: 1,
  lines: reasons.map((reason) => `REFUSED ${reason}`),
});
const SHORT = 'CPU burst left 3%, the stage may use 16.7%';
const LATE = 'the stage would not end within 31 hours of making the reference host';
const MEMORY = 'memory left 700000 KiB, two APIs need 786432 KiB';
const DIFFERENT_MAIL = { mail: 'the mail server received 1 and the API counted 2' };
type Report = Awaited<ReturnType<Parameters<typeof runSeries>[0]['report']>>;
const report = (needsAnother: readonly string[] = [], needsComparison = false): Report => ({
  stages: needsComparison ? [{ needsComparison }] : [],
  criteria: Object.fromEntries(
    ['cpu', 'credit', 'writes', 'instance'].map((name) => [
      name,
      { needsAnother: needsAnother.includes(name) },
    ]),
  ),
});
const quiet = report();
const SETTINGS = 'SETTINGS swap=0 swappiness=60 overcommit=0 cpus=2 memory=4G docker=28.2.2';

interface Directory {
  readonly name: string;
  readonly completed: boolean;
  readonly refused: boolean | undefined;
}
interface Given {
  answers?: Record<string, StageAnswer | StageAnswer[]>;
  reports?: Report[];
  earlier?: JournalEntry[];
  metrics?: boolean[];
  startBurst?: number;
  acceptBurst?: boolean;
  skipShort?: boolean;
  acceptSettings?: boolean;
  directories?: Directory[];
  reference?: string;
}
async function series({
  answers = {},
  reports = [quiet],
  earlier = [],
  metrics = [true],
  startBurst = 90,
  acceptBurst = false,
  skipShort = false,
  acceptSettings = false,
  directories = [],
  reference = SETTINGS,
}: Given = {}) {
  const ran: string[] = [];
  const journal: JournalEntry[] = [];
  const waits: number[] = [];
  const resets: string[] = [];
  let measured = 0;
  const reset = (name: string) => () => {
    resets.push(name);
    return Promise.resolve();
  };
  const outcome = await runSeries({
    ...{ order: RUN_ORDER, stages: STAGES, earlier, acceptBurst, skipShort, acceptSettings },
    productionSettings: SETTINGS,
    settings: () => Promise.resolve(reference),
    startBurst: () => Promise.resolve(startBurst),
    wait: (ms) => {
      waits.push(ms / 60_000);
      return Promise.resolve();
    },
    record: (entry) => journal.push(entry),
    metrics: () => Promise.resolve(metrics[Math.min(measured++, metrics.length - 1)]!),
    report: () => Promise.resolve(reports.length > 1 ? reports.shift()! : reports[0]!),
    resetApi: reset('api'),
    resetMailDelay: reset('mail-delay'),
    resetRollout: reset('rollout'),
    resetNotifications: reset('notifications'),
    runStage: (stage) => {
      const numbers = nextSerial(directories, stage);
      const missing = accountProblems({ stage: STAGES[stage]!, ...numbers });
      if (missing.length) return Promise.resolve(refused(...missing));
      ran.push(stage);
      const given = answers[stage];
      const answer = (Array.isArray(given) ? given.shift() : given) ?? ended(0);
      directories.push({
        name: `${String(numbers.serial).padStart(2, '0')}-${stage}`,
        completed: answer.exit === 0,
        refused: answer.lines[0]?.startsWith('REFUSED') || undefined,
      });
      return Promise.resolve(answer);
    },
  });
  return { outcome, ran, journal, waits, resets, directories };
}
type Outcome = Awaited<ReturnType<typeof series>>;
const turns = ({ journal }: Outcome) => journal.filter(({ turn }) => turn);
const resume = (first: Outcome) => ({ earlier: turns(first), directories: first.directories });
const without = (...names: string[]) => RUN_ORDER.filter((name) => !names.includes(name));
const from = (stage: string) => {
  const order = without('compare-237');
  return order.slice(order.indexOf(stage));
};
/** 그 단계가 시작한 뒤 답 없이 죽은 회차. */
async function killedAt(stage: string) {
  const all = await series();
  const started = turns(all).findIndex(
    (entry) => entry.stage === stage && entry.result === 'started',
  );
  const own = all.directories.findIndex(({ name }) => name.endsWith(`-${stage}`));
  return {
    earlier: turns(all).slice(0, started + 1),
    directories: all.directories.slice(0, own).concat({
      ...all.directories[own]!,
      completed: false,
    }),
  };
}

describe('단계 실행기의 답', () => {
  it.each<[string, StageAnswer]>([
    ['done', ended(0)],
    ['incomplete', ended(2, { k6: 99 })],
    ['incomplete', ended(0, { images: null })],
    ['stop', ended(0, { images: false })],
    ['mail', ended(3, DIFFERENT_MAIL)],
    ['mail', ended(3, { ...DIFFERENT_MAIL, undo: 'x' })],
    ['stop', ended(2, { undo: 'the API setting did not return' })],
    ['stop', { exit: 2, lines: ['STARTED x', 'FAILED the mail queue did not become empty'] }],
    ['stop', { exit: null, lines: [] }],
    ['short', refused(SHORT)],
    ['short', refused(LATE, SHORT)],
    ['memory', refused(MEMORY)],
    ['renew', refused('these accounts allow 1 runs, run the accounts stage again')],
    ['stop', refused('the mail server is not of this run')],
    ['stop', refused(LATE, 'the egress rules of the k6 user are missing or changed')],
  ])('확인 줄이 모두 맞을 때만 이어 간다(%s, %#)', (verdict, answer) => {
    expect(decide(answer)).toBe(verdict);
  });
});

describe('차례', () => {
  it('모두 끝나면 차례대로 돌고 비교 구간은 뺀다', async () => {
    const { outcome, ran, waits, resets } = await series();
    expect(outcome).toBe('finished');
    expect(ran).toEqual(without('compare-237'));
    expect(waits).toEqual([10]);
    expect(resets).toEqual([]);
  });

  it('기준 5가 넘었으면 비교 구간을 차례에 돌린다', async () => {
    const { ran } = await series({ reports: [report([], true), quiet] });
    expect(ran).toEqual([...RUN_ORDER]);
  });

  it('unknown-email이 빠지면 잠긴 계정이 풀릴 5분을 기다린다', async () => {
    const { waits, ran } = await series({
      skipShort: true,
      answers: { 'unknown-email': refused(SHORT) },
    });
    expect(waits).toEqual([5, 10]);
    expect(ran[ran.indexOf('unknown-email') + 1]).toBe('h1');
  });

  it('두 API를 띄울 memory가 모자란 단계는 못 잰 것으로 두고 이어 간다', async () => {
    const { outcome, ran, journal } = await series({ answers: { 'two-apis': refused(MEMORY) } });
    expect(outcome).toBe('finished');
    expect(ran[ran.indexOf('two-apis') + 1]).toBe('reconnect-60');
    const skipped = journal.filter(({ result }) => result === 'skipped');
    expect(skipped.map(({ stage }) => stage)).toEqual(['compare-237', 'two-apis']);
    expect(skipped.at(-1)!.detail).toEqual([`REFUSED ${MEMORY}`]);
  });
});

describe('멈춤', () => {
  it.each([
    ['메일 수가 다름', ended(3, DIFFERENT_MAIL)],
    ['되돌리지 못함', ended(2, { undo: 'the API setting did not return' })],
    ['대상 확인 거절', refused('the mail server is not of this run')],
  ])('%s: 그 단계에서 멈추고 뒤를 돌리지 않는다', async (_, answer) => {
    const { outcome, ran } = await series({ answers: { attack: answer } });
    expect([outcome, ran.at(-1)]).toEqual(['stopped', 'attack']);
  });

  it('한 단계가 끝나지 않으면 이어 가고, 이어서 둘이면 멈춘다', async () => {
    const bad = ended(2, { k6: 1 });
    expect((await series({ answers: { h1: bad, h3: bad } })).outcome).toBe('finished');
    const { outcome, ran } = await series({ answers: { h1: bad, h2: bad } });
    expect([outcome, ran.at(-1)]).toEqual(['stopped', 'h2']);
  });

  it.each([ended(2, { k6: 99 }), refused(SHORT)])(
    '계정 단계가 끝나지 않거나 시작하지 못하면 바로 멈춘다(%#)',
    async (answer) => {
      const { outcome, ran } = await series({ answers: { accounts: answer } });
      expect([outcome, ran]).toEqual(['stopped', ['accounts']]);
    },
  );

  it('시간이나 burst로 거절되면 멈추고, 빼기로 하고 다시 부르면 이어 간다', async () => {
    const first = await series({ answers: { 'journey-100-long': refused(SHORT) } });
    expect([first.outcome, first.ran.at(-1), first.journal.at(-1)!.cause]).toEqual([
      'stopped',
      'journey-100-long',
      'short',
    ]);
    const { outcome, journal } = await series({
      ...resume(first),
      skipShort: true,
      answers: { 'journey-100-long': refused(SHORT) },
    });
    expect(outcome).toBe('finished');
    expect(journal.filter(({ result }) => result === 'skipped').map(({ stage }) => stage)).toEqual(
      expect.arrayContaining(['journey-100-long']),
    );
  });

  it('메일 수가 달라 멈춘 회차는 어떤 선택을 주어도 다시 시작하지 않는다', async () => {
    const first = await series({ answers: { 'journey-50': ended(3, DIFFERENT_MAIL) } });
    expect([first.outcome, first.journal.at(-1)!.cause]).toEqual(['stopped', 'mail']);
    const { ran, outcome } = await series({
      earlier: turns(first),
      acceptBurst: true,
      skipShort: true,
    });
    expect([outcome, ran]).toEqual(['refused', []]);
  });
});

describe('시작 조건', () => {
  it.each([54.9, Number.NaN])(
    '시작 burst가 55%보다 적거나 읽지 못하면 아무 단계도 돌리지 않는다(%d)',
    async (startBurst) => {
      const { outcome, ran, journal } = await series({ startBurst });
      expect([outcome, ran, journal[1]!.result]).toEqual(['refused', [], 'burst']);
      expect((await series({ startBurst, acceptBurst: true })).outcome).toBe('finished');
    },
  );

  it('시작 burst가 55%면 시작한다', async () => {
    expect((await series({ startBurst: 55 })).outcome).toBe('finished');
  });

  it('참조 host의 설정이 운영과 다르거나 읽지 못하면 시작하지 않는다', async () => {
    expect(settingsProblems(SETTINGS, SETTINGS.replace('28.2.2', '27.5.1'))).toEqual([]);
    expect(settingsProblems(undefined, undefined)).toHaveLength(5);
    const swapped = SETTINGS.replace('swap=0', 'swap=2097148');
    expect(settingsProblems(SETTINGS, swapped)).toEqual(['swap']);
    for (const reference of [swapped, 'not read']) {
      const { outcome, ran } = await series({ reference });
      expect([outcome, ran]).toEqual(['refused', []]);
      expect((await series({ reference, acceptSettings: true })).outcome).toBe('finished');
    }
  });
});

describe('두 번의 판정이 갈렸을 때', () => {
  it('그 기준의 단계만 한 번 더 돌리고 지표를 다시 받는다', async () => {
    const split = report(['cpu', 'writes', 'credit']);
    expect(repeats(split)).toEqual(['journey-237', 'journey-100-long']);
    const { ran, waits, outcome } = await series({ reports: [quiet, split, quiet] });
    expect(outcome).toBe('finished');
    expect(ran.slice(-2)).toEqual(['journey-237', 'journey-100-long']);
    expect(waits).toEqual([10, 10]);
  });

  it('세 번째 실행에서 비로소 기준 5가 넘으면 비교 구간을 돌린다', async () => {
    const { ran } = await series({
      reports: [quiet, report(['instance']), report([], true), quiet],
    });
    expect(ran.slice(-2)).toEqual(['journey-237', 'compare-237']);
  });

  it('세 번째 실행이 모자라면 못 잰 것으로 두고 끝난다', async () => {
    const { outcome, journal } = await series({
      reports: [quiet, report(['credit']), quiet],
      answers: { 'journey-100-long': [ended(0), ended(0), refused(LATE)] },
    });
    expect(outcome).toBe('finished');
    expect(
      journal.filter(({ turn }) => turn === 'again-journey-100-long').map(({ result }) => result),
    ).toEqual(['started', 'skipped']);
  });
});

describe('지표', () => {
  it('비면 5분 간격으로 다시 받고, 끝내 비면 표만 남기고 끝난다', async () => {
    expect((await series({ metrics: [false, false, true] })).waits).toEqual([10, 5, 5]);
    const { waits, outcome, journal } = await series({ metrics: [false] });
    expect([waits, outcome]).toEqual([[10, 5, 5, 5, 5, 5], 'finished']);
    expect(journal.findLast(({ result }) => result === 'metrics')!.detail).toEqual(['incomplete']);
  });

  it('다 찼으면 그렇게 기록한다', async () => {
    const { journal } = await series();
    expect(journal.findLast(({ result }) => result === 'metrics')!.detail).toEqual(['complete']);
  });
});

describe('다시 부르기', () => {
  it('끝난 차례를 건너뛰고 멈춘 차례부터 돈다', async () => {
    const first = await series({ answers: { h4: ended(2, { undo: 'x' }) } });
    expect(first.outcome).toBe('stopped');
    const { ran, outcome, resets } = await series(resume(first));
    expect([outcome, resets]).toEqual(['finished', []]);
    expect(ran).toEqual(from('h4'));
  });

  it('attack에서 멈췄으면 계정을 새로 만들고 attack부터 끝까지 간다', async () => {
    const first = await series({ answers: { attack: ended(2, { undo: 'x' }) } });
    const { ran, outcome, journal } = await series(resume(first));
    expect(outcome).toBe('finished');
    expect(ran).toEqual(['accounts', ...from('attack')]);
    expect(journal.filter(({ result }) => result === 'renewal')).toHaveLength(1);
  });

  it.each<[StageAnswer, string]>([
    [ended(2, { k6: 99 }), 'stop'],
    [refused(SHORT), 'short'],
    [ended(3, DIFFERENT_MAIL), 'mail'],
  ])('새 계정을 만들지 못하면 멈춘다(%#)', async (answer, cause) => {
    const first = await series({ answers: { attack: ended(2, { undo: 'x' }) } });
    const { ran, outcome, journal } = await series({
      ...resume(first),
      answers: { accounts: answer },
    });
    expect([outcome, ran, journal.at(-1)!.cause]).toEqual(['stopped', ['accounts'], cause]);
  });

  it.each([
    ['threadpool-8', ['api', 'notifications']],
    ['mail-delay-1000', ['mail-delay', 'notifications']],
    ['two-apis', ['rollout', 'notifications']],
    ['reconnect-60', ['rollout', 'notifications']],
    ['journey-237', ['notifications']],
    ['h1', []],
  ])('%s이 도중에 죽었으면 그 단계가 바꾼 것을 되돌리고 거기서부터 돈다', async (stage, reset) => {
    const { ran, outcome, resets } = await series(await killedAt(stage));
    expect([outcome, resets, ran[0]]).toEqual(['finished', reset, stage]);
  });
});
