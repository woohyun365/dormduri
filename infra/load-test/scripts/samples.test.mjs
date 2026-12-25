import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test, vi } from 'vitest';

import {
  awsMetrics,
  metricStart,
  missingPeriods,
  parseReferenceSample,
  sampleGaps,
  STATEMENTS,
} from './samples.mjs';

const START = Date.parse('2026-12-21T03:00:00Z');
const at = (seconds) => new Date(START + seconds * 1000).toISOString();
const samples = (source, seconds) =>
  seconds.map((value) => ({ source, at: at(value), api: { up: 1 } }));
const WINDOW = { from: at(0), to: at(300), sources: ['database'] };
const every = (step) => Array.from({ length: 300 / step + 1 }, (_, index) => index * step);

test('the statement query folds white space and keeps every letter', () => {
  assert.ok(STATEMENTS.includes(String.raw`regexp_replace(query, '\s+', ' ', 'g')`));
});

test('samples at most a minute apart leave no gap', () => {
  assert.deepEqual(sampleGaps(samples('database', every(5)), WINDOW), []);
  assert.deepEqual(sampleGaps(samples('database', every(60)), WINDOW), []);
});

test('a hole of more than a minute is reported with its start', () => {
  const seconds = every(5).filter((value) => value <= 100 || value > 161);
  assert.deepEqual(sampleGaps(samples('database', seconds), WINDOW), [
    { source: 'database', from: at(100), seconds: 65 },
  ]);
});

test('a late start and an early end are holes too', () => {
  assert.deepEqual(
    sampleGaps(
      samples(
        'database',
        every(5).filter((value) => value >= 70 && value <= 230),
      ),
      WINDOW,
    ).map(({ seconds }) => seconds),
    [70, 70],
  );
});

test('a source without samples is one hole, and an error line is not a sample', () => {
  const errors = every(5).map((value) => ({
    source: 'load',
    at: at(value),
    error: 'collector exited 1',
  }));
  assert.deepEqual(sampleGaps(errors, { ...WINDOW, sources: ['load'] }), [
    { source: 'load', from: at(0), seconds: 300 },
  ]);
});

test('a reference sample whose API values are missing does not count', () => {
  const empty = samples('reference', every(5)).map((sample) => ({ ...sample, api: {} }));
  assert.equal(sampleGaps(empty, { ...WINDOW, sources: ['reference'] }).length, 1);
});

test('the window must have a length', () => {
  assert.throws(() => sampleGaps([], { ...WINDOW, to: at(0) }));
});

test('a reference block becomes one sample', () => {
  const sample = parseReferenceSample([
    '@@sample 1797822000.250',
    '@@cpu',
    'cpu  100 0 50 800 40 0 5 5 0 0',
    '@@memory',
    'MemTotal:        4000000 kB',
    'MemAvailable:    2000000 kB',
    'SwapFree:              0 kB',
    '@@load',
    '0.50 0.40 0.30 1/200 999',
    '@@containers',
    'api running 104857600 5000000 0',
    'web exited - - -',
    '@@api',
    'api_prisma_pool_connections{state="idle"} 3',
    'api_auth_login_throttle_total{outcome="blocked reason"} 1.5e+1',
  ]);
  assert.equal(sample.at, new Date(1797822000250).toISOString());
  assert.deepEqual(sample.cpu, { total: 1000, idle: 840, steal: 5 });
  assert.deepEqual(sample.memoryKiB, { total: 4000000, available: 2000000, swapFree: 0 });
  assert.equal(sample.load, 0.5);
  assert.deepEqual(sample.containers.api, {
    state: 'running',
    memoryBytes: 104857600,
    cpuMicroseconds: 5000000,
    oomKills: 0,
  });
  assert.deepEqual(sample.containers.web, {
    state: 'exited',
    memoryBytes: null,
    cpuMicroseconds: null,
    oomKills: null,
  });
  assert.deepEqual(sample.api, {
    'api_prisma_pool_connections{state="idle"}': 3,
    'api_auth_login_throttle_total{outcome="blocked reason"}': 15,
  });
});

test('a metric name without a series yet is kept without a number', () => {
  const sample = parseReferenceSample([
    '@@sample 1797822000',
    '@@cpu',
    'cpu  1 0 0 1 0 0 0 0 0 0',
    '@@api',
    '# TYPE api_auth_session_renewals_total counter',
    'api_http_request_duration_seconds_bucket{le="0.5",route="/auth/login"} 7',
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(sample.api)), {
    '# TYPE api_auth_session_renewals_total': null,
    'api_http_request_duration_seconds_bucket{le="0.5",route="/auth/login"}': 7,
  });
});

const twoApis = [
  '@@sample 1797822000',
  '@@cpu',
  'cpu  1 0 0 1 0 0 0 0 0 0',
  '@@containers',
  'api running 200 20 0 2',
  'web running 300 30 0 1',
  'api running 100 10 0 1',
];

test('two API containers keep their own values, in the order of their numbers', () => {
  const sample = parseReferenceSample([
    ...twoApis,
    '@@api 1',
    'api_realtime_connected_sockets{namespace="/notifications"} 200',
    '@@api 2',
    'api_realtime_connected_sockets{namespace="/notifications"} 37',
  ]);
  const connected = (value) => ({
    'api_realtime_connected_sockets{namespace="/notifications"}': value,
  });
  assert.deepEqual(sample.apis, [
    { container: 1, values: connected(200) },
    { container: 2, values: connected(37) },
  ]);
  assert.deepEqual(sample.api, connected(200));
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(sample.containers).map(([name, { memoryBytes }]) => [name, memoryBytes]),
    ),
    { api: 100, 'api-2': 200, web: 300 },
  );
});

test('the API that is left alone after a switch keeps its number', () => {
  const sample = parseReferenceSample([
    '@@sample 1797822000',
    '@@cpu',
    'cpu  1 0 0 1 0 0 0 0 0 0',
    '@@containers',
    'api running 200 20 0 2',
    '@@api 2',
    'api_realtime_listen_connected 1',
  ]);
  assert.deepEqual(sample.apis, [{ container: 2, values: { api_realtime_listen_connected: 1 } }]);
  assert.deepEqual(sample.api, { api_realtime_listen_connected: 1 });
  assert.deepEqual(Object.keys(sample.containers), ['api']);
});

test('an API that did not answer has no values, and lines without a number are container 1', () => {
  const silent = parseReferenceSample([...twoApis, '@@api 1', '@@api 2', 'up 1']);
  assert.deepEqual(silent.apis, [
    { container: 1, values: {} },
    { container: 2, values: { up: 1 } },
  ]);
  assert.deepEqual(silent.api, { up: 1 });
  const old = parseReferenceSample([...twoApis.slice(0, 3), '@@api', 'up 1']);
  assert.deepEqual(old.apis, [{ container: 1, values: { up: 1 } }]);
  const none = parseReferenceSample(twoApis);
  assert.deepEqual([none.api, none.apis], [{}, []]);
});

test('the statement query names the role and keeps every NOTIFY and notification outbox statement', () => {
  assert.match(STATEMENTS, /'role', \(SELECT rolname FROM pg_roles WHERE oid = userid\)/u);
  assert.match(STATEMENTS, /place <= 100 OR query LIKE '%pg_notify\(%'/u);
  assert.match(STATEMENTS, /OR query LIKE '%"NotificationOutboxEvent"%'/u);
});

test('a missing metric period is named', () => {
  const minutes = [0, 60, 180, 240].map(at);
  assert.deepEqual(missingPeriods(minutes, { from: at(0), to: at(300), period: 60 }), [at(120)]);
  assert.deepEqual(missingPeriods([], { from: at(0), to: at(120), period: 60 }), [at(0), at(60)]);
  // 구간 경계에 맞지 않는 앞뒤 조각은 세지 않는다.
  assert.deepEqual(missingPeriods([at(60)], { from: at(10), to: at(130), period: 60 }), []);
});

test('metrics are asked from the five minute boundary at or before the start', () => {
  assert.equal(metricStart(at(205)), at(0));
  assert.equal(metricStart(at(300)), at(300));
});

// 실제 API처럼 받은 시작 시각부터 period씩 자르고, 끝을 넘는 칸은 주지 않는다.
const FAKE_AWS = `#!/usr/bin/env node
const args = process.argv.slice(2);
const value = (name) => args[args.indexOf(name) + 1];
const [start, end] = [value('--start-time'), value('--end-time')].map((at) => Date.parse(at));
const times = (period) => {
  const found = [];
  for (let at = start; at + period * 1000 <= end; at += period * 1000)
    found.push(new Date(at).toISOString());
  return found;
};
const answer =
  args[0] === 'cloudwatch'
    ? {
        MetricDataResults: JSON.parse(value('--metric-data-queries')).map(({ Id, MetricStat }) => {
          const Timestamps = times(MetricStat.Period);
          return { Id, Timestamps, Values: Timestamps.map(() => 1) };
        }),
      }
    : { metricData: times(Number(value('--period'))).map((timestamp) => ({ timestamp, average: 1 })) };
process.stdout.write(JSON.stringify(answer));
`;

test('a stage that starts between boundaries gets every metric period', async () => {
  const root = mkdtempSync(join(tmpdir(), 'load-test-metrics-'));
  try {
    writeFileSync(join(root, 'aws'), FAKE_AWS, { mode: 0o755 });
    vi.stubEnv('PATH', `${root}${delimiter}${process.env.PATH}`);
    const [from, to, out] = [at(205), at(1836), join(root, 'aws.json')];
    const results = await awsMetrics({ LOAD_TEST_RUN_ID: 'run001' }, { from, to, out });
    assert.ok(results.length > 0);
    assert.deepEqual(
      results.filter(({ missing }) => missing.length),
      [],
    );
    // 파일은 물은 단계의 시각을 그대로 적는다.
    const written = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual([written.from, written.to], [from, to]);
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true });
  }
});
