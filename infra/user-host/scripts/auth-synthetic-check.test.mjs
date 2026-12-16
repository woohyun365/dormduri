import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

import { evaluate, jobs, permissions, runScript, stepEnv, steps } from './cd-workflow-text.mjs';
import {
  CHECK_JOB_NAME,
  checkConclusion,
  judgeAndAlert,
  previousRun,
  slackMessage,
  WORKFLOW_FILE,
} from './synthetic-check-alert.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const source = readFileSync(resolve(repoRoot, '.github/workflows', WORKFLOW_FILE), 'utf8');
const workflowJobs = jobs(source);
const SECRETS = [
  'DORMDURI_AUTH_SYNTHETIC_CHECK_EMAIL',
  'DORMDURI_AUTH_SYNTHETIC_CHECK_PASSWORD',
  'DORMDURI_AUTH_SYNTHETIC_CHECK_SLACK_WEBHOOK_URL',
];

test('the check runs hourly off the hour and by dispatch with a forced failure input', () => {
  const trigger = source.slice(source.indexOf('\non:\n'), source.search(/^permissions:/mu));
  assert.deepEqual(
    [...trigger.matchAll(/^ {2}([a-z_]+):/gmu)].map((match) => match[1]),
    ['schedule', 'workflow_dispatch'],
  );
  const crons = [...trigger.matchAll(/^ {4}- cron: '([^']+)'$/gmu)].map((match) => match[1]);
  assert.equal(crons.length, 1);
  const [minute, ...rest] = crons[0].split(' ');
  assert.ok(Number(minute) > 0 && Number(minute) < 60, 'not on the hour');
  assert.deepEqual(rest, ['*', '*', '*', '*']);
  assert.match(
    trigger,
    /^ {6}force-failure:\n(?: {8}.*\n)*? {8}type: boolean\n {8}default: false$/mu,
  );
  assert.match(
    source,
    /^concurrency:\n {2}group: auth-synthetic-check\n {2}cancel-in-progress: false$/mu,
  );
});

test('the switch job holds no environment, permission or secret and the check job needs its output', () => {
  assert.deepEqual(Object.keys(workflowJobs), ['gate', 'check']);
  const { gate, check } = workflowJobs;
  assert.doesNotMatch(gate, /environment:|secrets\./u);
  assert.match(gate, /^ {4}permissions: \{\}$/mu);
  assert.match(gate, /ENABLED: \$\{\{ vars\.DORMDURI_AUTH_SYNTHETIC_CHECK_ENABLED \}\}/u);
  assert.match(check, /^ {4}needs: gate$/mu);
  assert.match(check, /^ {4}environment: auth-synthetic-check$/mu);
  assert.deepEqual(permissions(check), { contents: 'read', actions: 'read' });
  assert.match(check, new RegExp(`^ {4}name: ${CHECK_JOB_NAME}$`, 'mu'));
  const condition = /^ {4}if: (.+)$/mu.exec(check)[1];
  for (const [enabled, runs] of [
    ['true', true],
    ['false', false],
    ['', false],
  ]) {
    const context = { needs: { gate: { outputs: { enabled } } } };
    assert.equal(Boolean(evaluate(condition, context)), runs, enabled);
  }
  const named = [...source.matchAll(/secrets\.([A-Z0-9_]+)/gu)].map((match) => match[1]);
  assert.deepEqual([...new Set(named)].sort(), [...SECRETS].sort());
});

test('the switch step turns the check on only for the exact value true and records a switched-off run', () => {
  const script = runScript(steps(workflowJobs.gate)[0].body);
  const directory = mkdtempSync(join(tmpdir(), 'auth-synthetic-gate-'));
  try {
    for (const [value, expected, summary] of [
      ['true', 'enabled=true', ''],
      ['false', 'enabled=false', '- Auth 합성 점검: 스위치 꺼짐'],
      ['', 'enabled=false', '- Auth 합성 점검: 스위치 꺼짐'],
      ['TRUE', 'enabled=false', '- Auth 합성 점검: 스위치 꺼짐'],
    ]) {
      const output = join(directory, `output-${value}`);
      const stepSummary = join(directory, `summary-${value}`);
      writeFileSync(output, '');
      writeFileSync(stepSummary, '');
      const result = spawnSync('bash', ['-e', '-c', script], {
        env: {
          PATH: process.env.PATH,
          ENABLED: value,
          GITHUB_OUTPUT: output,
          GITHUB_STEP_SUMMARY: stepSummary,
        },
        encoding: 'utf8',
      });
      assert.equal(result.status, 0, value);
      assert.equal(readFileSync(output, 'utf8').trim(), expected, value);
      assert.equal(readFileSync(stepSummary, 'utf8').trim(), summary, value);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('the check job runs the login mode and alerts only after its own failure', () => {
  const list = steps(workflowJobs.check);
  const smoke = list.find((step) => step.name === 'Log in, read the session and log out');
  assert.ok(smoke);
  assert.match(smoke.body, /node infra\/user-host\/scripts\/auth-smoke\.mjs --mode=login /u);
  assert.match(smoke.body, /^ {8}id: smoke$/mu);
  assert.deepEqual(Object.keys(stepEnv(smoke.body)).sort(), [
    'AUTH_SMOKE_EMAIL',
    'AUTH_SMOKE_PASSWORD',
    'FORCE_FAILURE',
  ]);
  const alert = list.find((step) => /synthetic-check-alert\.mjs/u.test(step.body));
  assert.ok(alert);
  const condition = /^ {8}if: (.+)$/mu.exec(alert.body)[1];
  for (const [status, outcome, runs] of [
    ['failure', 'failure', true],
    ['success', 'success', false],
    ['failure', 'success', false],
  ]) {
    assert.equal(
      Boolean(evaluate(condition, { status, steps: { smoke: { outcome } } })),
      runs,
      `${status} ${outcome}`,
    );
  }
  assert.ok(list.indexOf(alert) > list.indexOf(smoke));
  assert.match(source, /persist-credentials: false/u);
});

const run = (number, status = 'completed', id = number * 10) => ({
  id,
  run_number: number,
  status,
});

test('the previous run is the latest completed run before this one', () => {
  assert.equal(previousRun([run(7), run(9), run(10, 'in_progress'), run(12)], 11).run_number, 9);
  assert.equal(previousRun([run(12)], 11), null);
  assert.equal(previousRun([], 3), null);
  assert.equal(
    checkConclusion([{ name: 'Read the check switch', conclusion: 'success' }]),
    'absent',
  );
  assert.equal(checkConclusion([{ name: CHECK_JOB_NAME, conclusion: 'skipped' }]), 'skipped');
});

function fakeGitHub({ runs, conclusion, slackOk = true }) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    const json = (body) => ({ ok: true, status: 200, json: async () => body });
    if (url.includes('/actions/workflows/')) return json({ workflow_runs: runs });
    if (url.includes('/jobs'))
      return json({ jobs: conclusion ? [{ name: CHECK_JOB_NAME, conclusion }] : [] });
    if (url === 'https://hooks.slack.invalid/x')
      return { ok: slackOk, status: slackOk ? 200 : 500 };
    throw new Error(`unexpected ${url}`);
  };
  return { calls, fetch };
}
const ENV = {
  GITHUB_REPOSITORY: 'owner/repo',
  GITHUB_RUN_NUMBER: '11',
  GITHUB_TOKEN: 'token',
  SLACK_WEBHOOK_URL: 'https://hooks.slack.invalid/x',
  FAILURE_KIND: 'server',
};

test('a second failure in a row sends one Slack line with the failure kind only', async () => {
  const github = fakeGitHub({ runs: [run(10)], conclusion: 'failure' });
  assert.deepEqual(await judgeAndAlert({ fetch: github.fetch, env: ENV }), {
    previous: 'failure',
    alert: 'sent',
  });
  assert.match(
    github.calls[0].url,
    /\/actions\/workflows\/auth-synthetic-check\.yml\/runs\?branch=main&status=completed/u,
  );
  assert.match(github.calls[1].url, /\/actions\/runs\/100\/jobs/u);
  const posts = github.calls.filter(({ init }) => init.method === 'POST');
  assert.equal(posts.length, 1);
  const { text } = JSON.parse(posts[0].init.body);
  assert.equal(text, slackMessage('server'));
  assert.match(text, /서버 오류/u);
  assert.doesNotMatch(text, /https?:|owner\/repo/u);
});

test('a first failure, a switched-off, cancelled or passing previous run, or no previous run sends nothing', async () => {
  for (const conclusion of ['success', 'skipped', 'cancelled', null]) {
    const github = fakeGitHub({ runs: [run(10)], conclusion });
    const result = await judgeAndAlert({ fetch: github.fetch, env: ENV });
    assert.equal(result.alert, 'not-needed', String(conclusion));
    assert.equal(
      github.calls.some(({ init }) => init.method === 'POST'),
      false,
    );
  }
  const none = fakeGitHub({ runs: [], conclusion: 'failure' });
  assert.deepEqual(await judgeAndAlert({ fetch: none.fetch, env: ENV }), {
    previous: 'none',
    alert: 'not-needed',
  });
  const broken = fakeGitHub({ runs: [run(10)], conclusion: 'failure', slackOk: false });
  assert.equal((await judgeAndAlert({ fetch: broken.fetch, env: ENV })).alert, 'failed');
});
