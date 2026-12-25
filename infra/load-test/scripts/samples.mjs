#!/usr/bin/env node
// 부하 동안의 표본(infra/load-test/README.md '표본'). 부하 host에서 root로 돈다. 값만 모으고 판정은 하지 않는다. 한 줄에 표본 하나인
// JSONL이고 주소·email·query 값이 없다.
//   collect --out <파일>                                       DB·참조 host·container·API·부하 host를 5초마다(SIGTERM까지)
//   check --file <파일> --from <ISO> --to <ISO>                 표본이 1분 넘게 빈 곳이 있으면 exit 1
//   statements --out <파일>                                     pg_stat_statements 상위 100개와 NOTIFY·알림 대기열의 것 모두
//   aws --from <ISO> --to <ISO> --out <파일>                    RDS·Lightsail 지표. 빈 구간이 있으면 exit 1(지우기 전에 다시 받는다)
import { execFile, spawn } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

import { databaseEnvironment } from './preflight.mjs';
import { readRunEnvironment, sshArguments } from './run-context.mjs';

const execute = promisify(execFile);
const INTERVAL_SECONDS = 5;
export const MAX_GAP_SECONDS = 60;
export const SOURCES = Object.freeze(['database', 'reference', 'load']);
// 지표는 늦게 들어온다. 끝에서 이만큼은 아직 비어 있어도 된다고 보지 않고, 부르는 쪽이 그만큼 기다린 뒤 받는다.
const DATABASE_METRICS = {
  60: [
    'CPUUtilization',
    'DatabaseConnections',
    'FreeableMemory',
    'SwapUsage',
    'ReadIOPS',
    'WriteIOPS',
    'DiskQueueDepth',
  ],
  300: [
    'CPUCreditUsage',
    'CPUCreditBalance',
    'CPUSurplusCreditBalance',
    'CPUSurplusCreditsCharged',
  ],
};
const HOST_METRICS = {
  CPUUtilization: 'Percent',
  BurstCapacityPercentage: 'Percent',
  NetworkIn: 'Bytes',
  NetworkOut: 'Bytes',
};

const DATABASE_SAMPLE = `
SELECT json_build_object(
  'source', 'database',
  'at', to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'connections', (SELECT json_object_agg(k, n) FROM (
    SELECT coalesce(usename, '-') || '/' || coalesce(state, '-') AS k, count(*) AS n
    FROM pg_stat_activity WHERE backend_type = 'client backend' GROUP BY 1) AS c),
  'activeWaits', (SELECT json_object_agg(k, n) FROM (
    SELECT coalesce(wait_event_type || '/' || wait_event, 'cpu') AS k, count(*) AS n
    FROM pg_stat_activity WHERE backend_type = 'client backend' AND state = 'active' AND pid <> pg_backend_pid() GROUP BY 1) AS w),
  'blocked', (SELECT count(*) FROM pg_locks WHERE NOT granted),
  'oldestTransactionSeconds', (SELECT coalesce(max(extract(epoch FROM clock_timestamp() - xact_start)), 0)
    FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()),
  'notifyQueue', pg_notification_queue_usage(),
  'database', (SELECT row_to_json(d) FROM (
    SELECT numbackends, xact_commit, xact_rollback, blks_read, blks_hit, tup_inserted, tup_updated, tup_deleted,
      temp_bytes, deadlocks FROM pg_stat_database WHERE datname = current_database()) AS d),
  'wal', (SELECT row_to_json(l) FROM (SELECT wal_records, wal_bytes FROM pg_stat_wal) AS l)
)`.replace(/\s+/gu, ' ');
export const STATEMENTS = `
SELECT json_build_object('queryid', queryid::text, 'role', (SELECT rolname FROM pg_roles WHERE oid = userid), 'calls', calls, 'totalMs', total_exec_time, 'meanMs', mean_exec_time,
  'maxMs', max_exec_time, 'rows', rows, 'query', left(regexp_replace(query, '\\s+', ' ', 'g'), 400))
FROM (SELECT *, row_number() OVER (ORDER BY total_exec_time DESC) AS place FROM pg_stat_statements
  WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())) AS s
WHERE place <= 100 OR query LIKE '%pg_notify(%' OR query LIKE '%"NotificationOutboxEvent"%'
ORDER BY place`.replace(/\n/gu, ' ');

const number = (value) =>
  value === '-' || value === undefined || value === '' ? null : Number(value);

/** /proc/stat의 cpu 줄. 이용률은 두 표본의 차이로 읽는다. */
export function parseCpu(line) {
  const [, user, nice, system, idle, iowait, irq, softirq, steal] = line
    .trim()
    .split(/\s+/u)
    .map(Number);
  return {
    total: user + nice + system + idle + iowait + irq + softirq + steal,
    idle: idle + iowait,
    steal,
  };
}

/** container 줄을 이름과 번호로 나눈다. 가장 낮은 번호가 service 이름이고 그 밖은 '<service>-<번호>'다. 번호 없는 줄은 1이다. */
function parseContainers(lines) {
  const parsed = lines.map((line) => {
    const [service, state, memoryBytes, cpuMicroseconds, oomKills, container = '1'] =
      line.split(' ');
    return {
      ...{ service, container: Number(container) },
      values: {
        state,
        memoryBytes: number(memoryBytes),
        cpuMicroseconds: number(cpuMicroseconds),
        oomKills: number(oomKills),
      },
    };
  });
  const named = {};
  for (const { service, container, values } of parsed.sort(
    (left, right) => left.container - right.container,
  ))
    named[Object.hasOwn(named, service) ? `${service}-${container}` : service] = values;
  return named;
}

const parseMetrics = (lines) =>
  Object.fromEntries(
    lines.map((line) => [
      line.slice(0, line.lastIndexOf(' ')),
      number(line.slice(line.lastIndexOf(' ') + 1)),
    ]),
  );

/**
 * reference-sample.sh의 한 묶음(@@sample부터 @@end 앞까지)을 표본 하나로 바꾼다. API가 둘이면 apis에 container 번호 차례로 모두 있고
 * api는 답한 API 가운데 첫째다.
 */
export function parseReferenceSample(lines) {
  const sections = {};
  const apiLines = [];
  let current = null;
  for (const line of lines) {
    const marker = /^@@(\w+)(?: (.*))?$/u.exec(line);
    if (marker?.[1] === 'api') {
      current = [];
      apiLines.push({ container: Number(marker[2] ?? 1), lines: current });
    } else if (marker) current = sections[marker[1]] = marker[2] ? [marker[2]] : [];
    else if (current && line) current.push(line);
  }
  const apis = apiLines
    .map(({ container, lines: own }) => ({ container, values: parseMetrics(own) }))
    .sort((left, right) => left.container - right.container);
  const memory = Object.fromEntries(
    (sections.memory ?? []).map((line) => [line.split(':')[0], number(line.split(/\s+/u)[1])]),
  );
  return {
    source: 'reference',
    at: new Date(Number(sections.sample[0]) * 1000).toISOString(),
    cpu: parseCpu(sections.cpu[0]),
    memoryKiB: {
      total: memory.MemTotal,
      available: memory.MemAvailable,
      swapFree: memory.SwapFree,
    },
    load: number(sections.load?.[0]?.split(' ')[0]),
    containers: parseContainers(sections.containers ?? []),
    // 둘일 때 작업을 넘긴 옛 API는 지표에 404로 답한다. 답한 API 가운데 번호가 가장 낮은 것의 값이다.
    api: apis.find(({ values }) => Object.keys(values).length)?.values ?? {},
    apis,
  };
}

/** source마다 표본이 1분 넘게 빈 구간. 시작과 끝도 센다. 표본이 없는 source는 구간 전체가 빈 것이다. */
export function sampleGaps(
  samples,
  { from, to, sources = SOURCES, maxGapSeconds = MAX_GAP_SECONDS },
) {
  const [start, end] = [Date.parse(from), Date.parse(to)];
  if (!(end > start)) throw new Error('--to must be after --from');
  return sources.flatMap((source) => {
    // API 값이 빈 참조 host 표본은 API 표본이 아니다.
    const times = samples
      .filter(
        (sample) =>
          sample.source === source &&
          !sample.error &&
          (source !== 'reference' || Object.keys(sample.api).length),
      )
      .map(({ at }) => Date.parse(at))
      .filter((at) => at >= start && at <= end)
      .sort((left, right) => left - right);
    return [start, ...times]
      .map((at, index, all) => ({
        source,
        from: at,
        seconds: ((all[index + 1] ?? end) - at) / 1000,
      }))
      .filter(({ seconds }) => seconds > maxGapSeconds)
      .map((gap) => ({ ...gap, from: new Date(gap.from).toISOString() }));
  });
}

/** 지표를 물을 시작 시각. 받은 시각부터 period씩 자르므로 가장 긴 period(5분) 경계로 앞당겨야 점이 벽시계 구간과 맞는다. */
export function metricStart(from) {
  const step = 300_000;
  return new Date(Math.floor(Date.parse(from) / step) * step).toISOString();
}

/** 지표 하나에서 빠진 구간의 시작 시각. 구간은 period 경계에 맞춘다. */
export function missingPeriods(timestamps, { from, to, period }) {
  const step = period * 1000;
  const seen = new Set(timestamps.map((value) => Math.floor(Date.parse(value) / step)));
  const missing = [];
  for (
    let slot = Math.ceil(Date.parse(from) / step);
    (slot + 1) * step <= Date.parse(to);
    slot += 1
  )
    if (!seen.has(slot)) missing.push(new Date(slot * step).toISOString());
  return missing;
}

function follow(command, args, { input, ...options }, onLine) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'ignore'], ...options });
  child.stdin.on('error', () => {});
  child.stdin.end(input);
  createInterface({ input: child.stdout }).on('line', onLine);
  return child;
}

async function collect(run, out) {
  const append = (sample) => appendFileSync(out, `${JSON.stringify(sample)}\n`, { mode: 0o600 });
  const children = new Map();
  let stopping = false;
  // 연결이 끊기면 그 사실을 한 줄로 남기고 다시 붙는다. 빈 구간은 check가 찾는다.
  const keep = (source, start) => {
    const child = start();
    children.set(source, child);
    child.on('error', () => {});
    child.on('close', (code) => {
      if (stopping) return;
      append({ source, at: new Date().toISOString(), error: `collector exited ${code}` });
      setTimeout(() => stopping || keep(source, start), 2_000);
    });
  };
  keep('database', () =>
    // \watch는 -c의 SQL과 한 문자열에 둘 수 없어 표준 입력으로 준다.
    follow(
      'psql',
      ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'],
      {
        env: { ...process.env, ...databaseEnvironment(run) },
        input: `SET statement_timeout = 4000;\n${DATABASE_SAMPLE} \\watch interval=${INTERVAL_SECONDS}\n`,
      },
      (line) => line.startsWith('{') && append(JSON.parse(line)),
    ),
  );
  let block = [];
  keep('reference', () =>
    follow(
      'ssh',
      [...sshArguments(run), 'sudo', 'bash', '/opt/dormduri/load-test/reference-host.sh', 'sample'],
      {},
      (line) => {
        if (line.startsWith('@@sample ')) block = [];
        if (line !== '@@end') return block.push(line);
        return append(parseReferenceSample(block));
      },
    ),
  );
  const loadSample = () =>
    append({
      source: 'load',
      at: new Date().toISOString(),
      cpu: parseCpu(readFileSync('/proc/stat', 'utf8').split('\n')[0]),
    });
  const timer = setInterval(loadSample, INTERVAL_SECONDS * 1000);
  loadSample();
  await new Promise((done) =>
    ['SIGTERM', 'SIGINT'].forEach((signal) => process.once(signal, done)),
  );
  stopping = true;
  clearInterval(timer);
  for (const child of children.values()) child.kill();
}

export async function awsMetrics(run, { from, to, out }) {
  const aws = async (...args) =>
    JSON.parse(
      (
        await execute('aws', [...args, '--region', 'ap-northeast-2', '--output', 'json'], {
          maxBuffer: 64 * 1024 * 1024,
        })
      ).stdout,
    );
  const name = `dormduri-load-test-${run.LOAD_TEST_RUN_ID}`;
  const start = metricStart(from);
  const series = [];
  const queries = Object.entries(DATABASE_METRICS).flatMap(([period, metrics]) =>
    metrics.map((metric) => ({
      Id: metric.replace(/^./u, (letter) => letter.toLowerCase()),
      MetricStat: {
        Metric: {
          Namespace: 'AWS/RDS',
          MetricName: metric,
          Dimensions: [{ Name: 'DBInstanceIdentifier', Value: name }],
        },
        Period: Number(period),
        Stat: 'Average',
      },
    })),
  );
  const { MetricDataResults } = await aws(
    ...['cloudwatch', 'get-metric-data', '--start-time', start, '--end-time', to],
    ...['--scan-by', 'TimestampAscending', '--metric-data-queries', JSON.stringify(queries)],
  );
  for (const { Id, MetricStat } of queries) {
    const result = MetricDataResults.find((entry) => entry.Id === Id);
    const points = (result?.Timestamps ?? []).map((at, index) => ({
      at: new Date(at).toISOString(),
      value: result.Values[index],
    }));
    series.push({
      target: 'database',
      metric: MetricStat.Metric.MetricName,
      period: MetricStat.Period,
      points,
    });
  }
  for (const [metric, unit] of Object.entries(HOST_METRICS)) {
    const { metricData } = await aws(
      ...[
        'lightsail',
        'get-instance-metric-data',
        '--instance-name',
        name,
        '--metric-name',
        metric,
        '--unit',
        unit,
      ],
      ...['--period', '300', '--statistics', 'Average', '--start-time', start, '--end-time', to],
    );
    const points = metricData.map(({ timestamp, average }) => ({
      at: new Date(timestamp).toISOString(),
      value: average,
    }));
    points.sort((left, right) => left.at.localeCompare(right.at));
    series.push({ target: 'reference', metric, period: 300, points });
  }
  writeFileSync(out, `${JSON.stringify({ from, to, series }, null, 1)}\n`, { mode: 0o600 });
  return series.map(({ target, metric, period, points }) => ({
    target,
    metric,
    missing: missingPeriods(
      points.map(({ at }) => at),
      { from, to, period },
    ),
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(
      ['out', 'file', 'from', 'to'].map((name) => [name, { type: 'string' }]),
    ),
  });
  const command = positionals[0];
  if (command === 'collect') await collect(readRunEnvironment(), values.out);
  else if (command === 'check') {
    const samples = readFileSync(values.file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const gaps = sampleGaps(samples, values);
    for (const { source, from, seconds } of gaps)
      process.stdout.write(`gap ${source} from ${from} for ${seconds}s\n`);
    process.stdout.write(
      `SAMPLES ${gaps.length ? 'incomplete' : 'complete'} samples=${samples.length} gaps=${gaps.length}\n`,
    );
    process.exitCode = gaps.length ? 1 : 0;
  } else if (command === 'statements') {
    const { stdout } = await execute('psql', ['-X', '-q', '-At', '-c', STATEMENTS], {
      env: { ...process.env, ...databaseEnvironment(readRunEnvironment()) },
      maxBuffer: 16 * 1024 * 1024,
    });
    writeFileSync(values.out, stdout, { mode: 0o600 });
    process.stdout.write(`STATEMENTS rows=${stdout.split('\n').filter(Boolean).length}\n`);
  } else if (command === 'aws') {
    const results = await awsMetrics(readRunEnvironment(), values);
    for (const { target, metric, missing } of results)
      if (missing.length)
        process.stdout.write(
          `missing ${target} ${metric} ${missing.length} periods, first ${missing[0]}\n`,
        );
    const incomplete = results.filter(({ missing }) => missing.length).length;
    process.stdout.write(
      `AWS_METRICS ${incomplete ? 'incomplete' : 'complete'} metrics=${results.length} incomplete=${incomplete}\n`,
    );
    process.exitCode = incomplete ? 1 : 0;
  } else {
    process.stderr.write('usage: samples.mjs collect|check|statements|aws\n');
    process.exitCode = 64;
  }
}
