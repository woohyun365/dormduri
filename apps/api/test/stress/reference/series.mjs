#!/usr/bin/env node
// 단계를 RUN_ORDER 차례로 이어 돌린다. 부하 host에서 root로 돈다(README.md '이어 돌리기'). 단계 하나의 확인·표본·메일 대조·되돌리기는
// run-stage.mjs가 하고, 여기는 그 답을 보고 이어 갈지 멈출지만 정한다.
//   node series.mjs --created-at <묶음을 전체로 켠 UTC 시각> --host-created-at <참조 host를 만든 UTC 시각>
//     --production-settings '<운영 host의 SETTINGS 줄>' [--accept-settings] [--accept-burst] [--skip-short]
//   node series.mjs --collect        멈춘 뒤나 지표가 비었을 때 지표·표를 다시 받아 묶는다. 부하는 보내지 않는다
// 시작할 때마다 참조 host의 swap 등 설정을 운영 host의 값과 견준다. 다르면 시작하지 않고, 그대로 하기로 하면 --accept-settings를 준다.
// 처음 시작할 때 참조 host의 남은 burst가 55%보다 적거나 읽지 못하면 시작하지 않는다. 그대로 하기로 하면 --accept-burst를 준다.
// 시간이나 burst가 모자란 단계에서는 멈춘다. 빼고 이어 가기로 하면 --skip-short를 준다. API를 둘 띄울 memory가 모자란 단계는 못 잰
// 것으로 두고 이어 간다. 다시 부르면 끝난 차례는 건너뛰고 멈춘 차례부터 돈다. 메일 수가 달라 멈춘 회차는 다시 시작하지 않는다. 진행은
// results/series.jsonl에 한 줄씩 남고, 끝나거나 멈추면 results/bundle.tgz로 묶는다.
import { execFile, spawn } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
} from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';

import { problemText, redact } from './run-checks.mjs';
import { RUN_ORDER, STAGES } from './stages.js';

const HOUR = 3_600_000;
const MINUTE = 60_000;
/** 판정 단계까지 참조 host CPU를 100%로 쓸 때 드는 52.5%에 여유를 둔 값. */
const START_BURST_PERCENT = 55;
/** 두 host에서 같아야 하는 값. docker 판은 다를 수 있어 견주지 않고 기록만 한다. */
const SETTINGS = ['swap', 'swappiness', 'overcommit', 'cpus', 'memory'];
const JUDGED_BY = { credit: 'journey-100-long' };

/** 단계 실행기의 답. 메일 수·되돌리기·image를 확인했다는 줄이 없으면 이어 가지 않는다. */
export function decide({ exit, lines }) {
  const ended = lines.find((line) => line.startsWith('ENDED '));
  if (ended) {
    if (!/ mail=same undo=/u.test(ended)) return 'mail';
    if (!/ undo=done$/u.test(ended) || / images=false /u.test(ended)) return 'stop';
    if (exit === 0 && / images=true /u.test(ended)) return 'done';
    return exit === 0 || exit === 2 ? 'incomplete' : 'stop';
  }
  const refused = lines.filter((line) => line.startsWith('REFUSED '));
  const only = (pattern) =>
    exit === 1 && refused.length > 0 && refused.every((line) => pattern.test(line));
  if (only(/would not end within|CPU burst left/u)) return 'short';
  if (only(/memory left/u)) return 'memory';
  return only(/these accounts allow \d+ runs/u) ? 'renew' : 'stop';
}

/** 운영과 다른 설정 이름. 한쪽이라도 읽지 못한 값은 다른 것으로 센다. */
export function settingsProblems(production, reference) {
  const read = (line, name) => new RegExp('(?:^| )' + name + '=(\\S+)', 'u').exec(line ?? '')?.[1];
  return SETTINGS.filter(
    (name) => !read(production, name) || read(production, name) !== read(reference, name),
  );
}

/** 두 번의 판정이 갈린 기준마다 한 번 더 돌릴 단계. */
export const repeats = ({ criteria }) => [
  ...new Set(
    Object.entries(criteria)
      .filter(([, { needsAnother }]) => needsAnother)
      .map(([name]) => JUDGED_BY[name] ?? 'journey-237'),
  ),
];
const comparisonNeeded = ({ stages }) => stages.some(({ needsComparison }) => needsComparison);

/** earlier는 앞서 부른 때의 차례 기록 전부('started' 포함)다. */
export async function runSeries({
  order,
  stages,
  earlier,
  acceptBurst,
  skipShort,
  productionSettings,
  acceptSettings,
  ...host
}) {
  if (earlier.some(({ cause }) => cause === 'mail')) {
    host.record({ result: 'refused', detail: ['the mail counts differed'] });
    return 'refused';
  }
  const reference = await host.settings();
  const differing = settingsProblems(productionSettings, reference);
  host.record({
    result: 'settings',
    detail: [reference, ...differing.map((name) => name + ' differs')],
  });
  if (differing.length && !acceptSettings) return 'refused';
  const finished = new Map(
    earlier
      .filter(({ result }) => result !== 'stop' && result !== 'started')
      .map(({ turn, result }) => [turn, result]),
  );
  if (!finished.size) {
    const burst = await host.startBurst();
    host.record({ result: 'burst', detail: [String(burst)] });
    if (!(burst >= START_BURST_PERCENT) && !acceptBurst) return 'refused';
  }
  // 설정을 바꾼 단계가 도중에 죽었으면 바뀐 채일 수 있다. 단계 실행기는 시작할 때의 API 설정을 원래 값으로 읽으므로 먼저 되돌린다.
  const last = earlier.at(-1);
  if (last && !finished.has(last.turn)) {
    if (stages[last.stage].apiSetting) await host.resetApi();
    if (stages[last.stage].mailDelayMilliseconds !== undefined) await host.resetMailDelay();
    if (stages[last.stage].rollout) await host.resetRollout();
    if (stages[last.stage].members) await host.resetNotifications();
  }
  let missed = 0;
  const note = (turn, stage, result, detail, cause) => {
    if (result !== 'stop') finished.set(turn, result);
    host.record({ turn, stage, result, cause, detail });
  };
  const attempt = async (stage) => {
    const answer = await host.runStage(stage);
    if (decide(answer) !== 'renew') return answer;
    // 멈춘 시도가 계정 한 벌의 횟수를 다 썼다. 계정을 새로 만들고 한 번만 다시 부른다.
    const renewal = await host.runStage('accounts');
    host.record({ stage: 'accounts', result: 'renewal', detail: renewal.lines.slice(-3) });
    const verdict = decide(renewal);
    if (verdict === 'done') return host.runStage(stage);
    return verdict === 'incomplete'
      ? { exit: null, lines: renewal.lines.concat('the new accounts are not complete') }
      : renewal;
  };
  const step = async (turn, stage, third = false) => {
    if (finished.has(turn)) return true;
    host.record({ turn, stage, result: 'started' });
    const answer = await attempt(stage);
    const verdict = decide(answer);
    missed = verdict === 'incomplete' ? missed + 1 : 0;
    let result = verdict === 'done' || verdict === 'incomplete' ? verdict : 'stop';
    // 갈린 판정의 세 번째 실행과 API를 둘 띄울 수 없는 단계는 '못 잼'이다. 그 밖에는 멈추고 묻는다.
    if (verdict === 'memory' || (verdict === 'short' && (third || skipShort))) result = 'skipped';
    // 계정이 없으면 뒤 단계가 돌지 못하고, 두 번 이어서 끝나지 않으면 환경 탓일 수 있다.
    if ((stage === 'accounts' && result !== 'done') || missed === 2) result = 'stop';
    note(turn, stage, result, answer.lines.slice(-3), result === 'stop' ? verdict : undefined);
    // attack이 잠근 계정은 5분 뒤에 풀린다. 그 사이를 채우는 단계가 빠지면 기다린다.
    if (stage === 'unknown-email' && result !== 'done') await host.wait(5 * MINUTE);
    return result !== 'stop';
  };

  for (const [index, stage] of order.entries()) {
    const turn = String(index + 1).padStart(2, '0') + '-' + stage;
    if (finished.has(turn)) continue;
    if (stage === 'compare-237' && !comparisonNeeded(await host.report())) {
      note(turn, stage, 'skipped', ['not needed']);
      continue;
    }
    if (!(await step(turn, stage))) return 'stopped';
  }

  const close = async () => {
    await host.wait(10 * MINUTE);
    let complete = await host.metrics();
    for (let attempt = 1; !complete && attempt < 6; attempt += 1) {
      await host.wait(5 * MINUTE);
      complete = await host.metrics();
    }
    host.record({ result: 'metrics', detail: [complete ? 'complete' : 'incomplete'] });
    return host.report();
  };
  const report = await close();
  const again = repeats(report);
  for (const stage of again) if (!(await step('again-' + stage, stage, true))) return 'stopped';
  if (again.length) {
    const compared = [...finished].some(
      ([turn, result]) => turn.endsWith('compare-237') && result === 'done',
    );
    if (!compared && comparisonNeeded(await host.report()))
      if (!(await step('again-compare-237', 'compare-237', true))) return 'stopped';
    await close();
  }
  return 'finished';
}

async function main() {
  const root = '/opt/dormduri-load-test';
  const results = join(root, 'results');
  const samples = join(root, 'tools/infra/load-test/scripts/samples.mjs');
  const context = pathToFileURL(join(root, 'tools/infra/load-test/scripts/run-context.mjs')).href;
  const { values } = parseArgs({
    options: {
      'created-at': { type: 'string' },
      'host-created-at': { type: 'string' },
      collect: { type: 'boolean', default: false },
      'production-settings': { type: 'string' },
      'accept-settings': { type: 'boolean', default: false },
      'accept-burst': { type: 'boolean', default: false },
      'skip-short': { type: 'boolean', default: false },
    },
  });
  const [createdAt, hostCreatedAt] = ['created-at', 'host-created-at'].map((name) =>
    Date.parse(values[name]),
  );
  if (!values.collect && !(createdAt <= Date.now() && createdAt > Date.now() - 12 * HOUR))
    throw new Error(
      '--created-at must be the UTC time the whole stack was turned on, within 12 hours',
    );
  // 처음부터 전체로 만든 묶음은 두 시각이 같다.
  if (!values.collect && !(hostCreatedAt <= createdAt && hostCreatedAt > Date.now() - 32 * HOUR))
    throw new Error(
      '--host-created-at must be the UTC time the reference host was made, not after --created-at and within 32 hours',
    );

  mkdirSync(results, { recursive: true });
  const journal = join(results, 'series.jsonl');
  const record = (entry) =>
    appendFileSync(journal, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n');
  const earlier = existsSync(journal)
    ? readFileSync(journal, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
        .filter(({ turn }) => turn)
    : [];
  const records = () =>
    readdirSync(results)
      .sort()
      .map((name) => join(results, name, 'stage.json'))
      .filter((path) => existsSync(path))
      .map((path) => JSON.parse(readFileSync(path, 'utf8')));
  const shell = (script, ...args) => promisify(execFile)('bash', ['-c', script, 'bash', ...args]);
  /**
   * 끝 시각을 적지 못하고 죽은 단계의 원출력을 <단계>/k6/에 둔다. 표는 원출력이 단계 자리에 있으면 나머지 파일도 다 있다고 보고 읽다가
   * 실패하고, 이 자리는 읽지 않는다. 도중에 죽은 k6가 끝맺지 못한 압축 파일은 읽히는 데까지만 남긴 온전한 파일로 바꾼다. 받는 쪽은 끝까지
   * 풀어 볼 수 있다. 끝난 단계의 파일은 건드리지 않는다.
   */
  const mend = async () => {
    for (const name of readdirSync(results).filter((entry) => /^\d{2}-/u.test(entry))) {
      const path = join(results, name, 'stage.json');
      const { completed, to } = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
      if (completed) continue;
      const aside = join(results, name, 'k6/k6.csv.gz');
      for (const file of ['k6.csv.gz', 'k6/k6.csv.gz'].map((one) => join(results, name, one))) {
        if (!existsSync(file)) continue;
        const whole = await shell('gzip -t "$1"', file).then(
          () => true,
          () => false,
        );
        if (whole && (to || file === aside)) continue;
        mkdirSync(join(results, name, 'k6'), { recursive: true });
        if (whole) renameSync(file, aside);
        else
          await shell(
            '{ gzip -dc "$1" 2>/dev/null || true; } | sed \'$d\' | gzip >"$2.part" && rm "$1" && mv "$2.part" "$2"',
            file,
            aside,
          );
        record({ result: whole ? 'aside' : 'cut', detail: [name] });
      }
    }
  };
  const call = (file, args) =>
    promisify(execFile)('node', [file, ...args], {
      cwd: import.meta.dirname,
      maxBuffer: 64 * 1024 * 1024,
    });

  const onReference = async (command) => {
    const { readRunEnvironment, referenceCommand } = await import(context);
    return referenceCommand(readRunEnvironment(), command);
  };

  const host = {
    record,
    wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    runStage: (stage) =>
      new Promise((done) => {
        const child = spawn(
          'node',
          [
            ...['run-stage.mjs', stage, '--created-at', values['created-at']],
            ...['--host-created-at', values['host-created-at']],
          ],
          { cwd: import.meta.dirname },
        );
        let text = '';
        for (const stream of [child.stdout, child.stderr])
          stream.setEncoding('utf8').on('data', (chunk) => (text += chunk));
        child.on('close', (exit) =>
          done({ exit, lines: redact(text).split('\n').filter(Boolean) }),
        );
      }),
    resetApi: async () => {
      await onReference('recreate-api');
      record({ result: 'api-reset' });
    },
    resetRollout: async () => {
      await onReference('api-single');
      record({ result: 'rollout-reset' });
    },
    // 단계가 알림 명령을 켜기 전에 죽었으면 멈출 것이 없다.
    resetNotifications: async () => {
      const stopped = await onReference('stop-notifications').then(
        () => true,
        () => false,
      );
      record({ result: 'notifications-reset', detail: [stopped ? 'stopped' : 'not running'] });
    },
    resetMailDelay: async () => {
      const { INPUTS, readRunEnvironment } = await import(context);
      const token = readFileSync(join(INPUTS, 'reference/mail-sink/token'), 'utf8').trim();
      const url = 'http://' + readRunEnvironment().LOAD_TEST_REFERENCE_ADDRESS + ':8026/v1/delay';
      const response = await fetch(url, {
        method: 'PUT',
        headers: { authorization: 'Bearer ' + token },
        body: JSON.stringify({ delayMs: 200 }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error('the mail server answered ' + response.status);
      record({ result: 'mail-delay-reset' });
    },
    settings: async () => {
      const { readRunEnvironment, sshArguments } = await import(context);
      const script = readFileSync(join(import.meta.dirname, 'host-settings.sh'), 'utf8');
      return promisify(execFile)('ssh', [...sshArguments(readRunEnvironment()), script], {
        timeout: 60_000,
      }).then(
        ({ stdout }) => stdout.trim(),
        () => 'not read',
      );
    },
    startBurst: async () => {
      const out = join(root, 'burst-before.json');
      const [from, to] = [Date.now() - 40 * MINUTE, Date.now()].map((at) =>
        new Date(at).toISOString(),
      );
      // 끝 구간은 아직 비어 있어 exit 1일 수 있다.
      await call(samples, ['aws', '--from', from, '--to', to, '--out', out]).catch(() => null);
      if (!existsSync(out)) return NaN;
      const { series } = JSON.parse(readFileSync(out, 'utf8'));
      return (
        series.find(({ metric }) => metric === 'BurstCapacityPercentage')?.points.at(-1)?.value ??
        NaN
      );
    },
    metrics: async () => {
      const ran = records().filter(({ from, to }) => from && to);
      if (!ran.length) return false;
      const args = ['aws', '--from', ran[0].from, '--to', ran.at(-1).to];
      return call(samples, [...args, '--out', join(results, 'aws.json')]).then(
        () => true,
        () => false,
      );
    },
    report: async () => {
      await mend();
      const aws = existsSync(join(results, 'aws.json')) ? ['--aws', join(results, 'aws.json')] : [];
      await call('report.mjs', ['--results', results, ...aws, '--out', results]);
      return JSON.parse(readFileSync(join(results, 'report.json'), 'utf8'));
    },
  };
  const pack = async () => {
    const bundle = join(root, 'bundle.tgz');
    await promisify(execFile)('tar', [
      '-czf',
      bundle,
      '--exclude=bundle.tgz',
      '-C',
      root,
      'results',
    ]);
    renameSync(bundle, join(results, 'bundle.tgz'));
  };
  if (values.collect) {
    // 도는 단계의 파일을 건드리지 않게, 실행이 끝난 것을 먼저 본다.
    if (
      await shell('systemctl is-active --quiet dormduri-load-series').then(
        () => true,
        () => false,
      )
    )
      throw new Error('the series is still running');
    const complete = await host.metrics();
    record({ result: 'metrics', detail: [complete ? 'complete' : 'incomplete'] });
    await mend();
    const made = await host.report().then(
      () => 'made',
      () => 'not made',
    );
    await pack();
    record({ result: 'packed' });
    process.stdout.write(
      'COLLECTED metrics=' + (complete ? 'complete' : 'incomplete') + ' report=' + made + '\n',
    );
    return;
  }
  const outcome = await runSeries({
    ...{ order: RUN_ORDER, stages: STAGES, earlier },
    ...{ acceptBurst: values['accept-burst'], skipShort: values['skip-short'] },
    ...{
      productionSettings: values['production-settings'],
      acceptSettings: values['accept-settings'],
    },
    ...host,
  }).catch((error) => {
    record({ result: 'failed', detail: [problemText(error)] });
    return 'failed';
  });
  record({ result: outcome });
  await pack().then(
    () => record({ result: 'packed' }),
    (error) => record({ result: 'pack failed', detail: [problemText(error)] }),
  );
  process.stdout.write('SERIES ' + outcome + '\n');
  process.exitCode = outcome === 'finished' ? 0 : 1;
}

if (import.meta.main) await main();
