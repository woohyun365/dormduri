import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ROWS } from './ci-plan.mjs';
import {
  classifyFullRunFailures,
  failedRowsOfJobs,
  main,
  profileFailures,
  rowOfJob,
} from './ci-summary.mjs';

const counts = { static: '1', db: '0', browser: '2', container: '0', governance: '3' };
const results = {
  static: 'success',
  db: 'skipped',
  browser: 'success',
  container: 'skipped',
  governance: 'success',
};

// A skipped job reports success to a required check, so the summary must fail when a profile with rows did not succeed.
test('the summary fails closed on the plan and on every profile that had rows', () => {
  assert.deepEqual(profileFailures({ planResult: 'success', counts, results }), []);
  assert.deepEqual(
    profileFailures({ planResult: 'success', counts, results: { ...results, browser: 'skipped' } }),
    ['browser had 2 row(s) but finished with skipped'],
  );
  assert.deepEqual(
    profileFailures({
      planResult: 'success',
      counts,
      results: { ...results, static: 'cancelled' },
    }),
    ['static had 1 row(s) but finished with cancelled'],
  );
  assert.deepEqual(
    profileFailures({ planResult: 'success', counts, results: { ...results, db: 'failure' } }),
    ['db had no row but finished with failure'],
  );
  assert.deepEqual(profileFailures({ planResult: 'failure', counts: {}, results: {} }), [
    'plan finished with failure',
    'static had no row but finished with missing',
    'db had no row but finished with missing',
    'browser had no row but finished with missing',
    'container had no row but finished with missing',
    'governance had no row but finished with missing',
  ]);
});

test('a profile matrix job name gives its row, other jobs none', () => {
  assert.equal(rowOfJob('Browser · Web'), 'web');
  assert.equal(rowOfJob('Static · Web unit'), 'web-unit');
  assert.equal(rowOfJob('Database · API integration 2/3'), 'api-integration-2-of-3');
  assert.equal(rowOfJob('Browser · Web storybook 1/3'), 'web-storybook-1-of-3');
  assert.equal(rowOfJob('Governance · Agent workflow'), 'agent-workflow');
  assert.equal(rowOfJob('Plan CI rows'), null);
  assert.equal(rowOfJob('Browser · Unknown row'), null);
  assert.deepEqual(
    failedRowsOfJobs([
      { name: 'Browser · Web', conclusion: 'failure' },
      { name: 'Static · Web unit', conclusion: 'success' },
      { name: 'Database · API', conclusion: 'timed_out' },
      { name: 'CI summary', conclusion: 'failure' },
      { name: 'Governance · Repository policy', conclusion: 'cancelled' },
    ]),
    ['api', 'repo-policy', 'web'],
  );
});

// A dev full run classifies each failed row against the pull request plan of its pushed range: a row that plan did not
// pick is a missed selection, a picked row a dev failure, and a row the previous dev run already failed a continued one.
test('a full run classifies its failed rows as missed, dev failures or continued failures', () => {
  assert.deepEqual(
    classifyFullRunFailures({
      failedRows: ['web', 'api', 'e2e', 'shared'],
      pullRequestRows: ['web', 'repo-policy'],
      previousFailedRows: ['e2e'],
    }),
    { missed: ['api', 'shared'], devFailures: ['web'], continued: ['e2e'], unclassified: [] },
  );
  assert.deepEqual(
    classifyFullRunFailures({
      failedRows: ['api'],
      pullRequestRows: 'fail-open',
      previousFailedRows: [],
    }),
    { missed: [], devFailures: ['api'], continued: [], unclassified: [] },
  );
  assert.deepEqual(
    classifyFullRunFailures({ failedRows: ['api'], pullRequestRows: null, previousFailedRows: [] }),
    { missed: [], devFailures: [], continued: [], unclassified: ['api'] },
  );
});

test('the summary step exits non-zero when a profile with rows failed or the lifecycle gate failed', () => {
  const run = (overrides) =>
    spawnSync(process.execPath, [fileURLToPath(new URL('./ci-summary.mjs', import.meta.url))], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        PLAN_RESULT: 'success',
        PLAN_MODE: 'pr',
        PROFILE_COUNTS: JSON.stringify(counts),
        PROFILE_RESULTS: JSON.stringify(results),
        LIFECYCLE_GATE_SELECTED: 'true',
        LIFECYCLE_GATE_RESULT: 'success',
        ...overrides,
      },
    });
  assert.equal(run({}).status, 0);
  const failed = run({ PROFILE_RESULTS: JSON.stringify({ ...results, governance: 'failure' }) });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /::error::governance had 3 row\(s\) but finished with failure/u);
  assert.equal(run({ LIFECYCLE_GATE_RESULT: 'failure' }).status, 1);
  assert.equal(
    run({ LIFECYCLE_GATE_SELECTED: 'false', LIFECYCLE_GATE_RESULT: 'skipped' }).status,
    0,
  );
});

// A dev push reads its own failed rows and those of the previous dev run through the GitHub CLI. Dev runs do not cancel
// each other, so the previous run can still be going: its finished failed rows count as continued and the summary says
// the rest are not known.
test('a full run reads the jobs of this run and of the previous dev run through the GitHub CLI', () => {
  const label = (id) => ROWS.find((row) => row.id === id).label;
  const directory = mkdtempSync(join(tmpdir(), 'dormduri-ci-summary-'));
  const summary = join(directory, 'summary.md');
  const run = (previousStatus, previousJobs) => {
    const calls = [];
    const jobs = {
      7: [
        { name: `Browser · ${label('web')}`, conclusion: 'failure' },
        { name: `Governance · ${label('repo-policy')}`, conclusion: 'failure' },
        { name: 'Plan CI rows', conclusion: 'success' },
      ],
      6: previousJobs,
    };
    const gh = (args) => {
      calls.push(args[1]);
      const runJobs = /\/actions\/runs\/(\d+)\/jobs$/u.exec(args[2] ?? '');
      if (runJobs) return jobs[runJobs[1]].map((job) => JSON.stringify(job)).join('\n');
      return JSON.stringify({ id: 6, status: previousStatus });
    };
    rmSync(summary, { force: true });
    const exit = main(
      {
        PLAN_RESULT: 'success',
        PLAN_MODE: 'full',
        PROFILE_COUNTS: JSON.stringify(counts),
        PROFILE_RESULTS: JSON.stringify({ ...results, browser: 'failure', governance: 'failure' }),
        LIFECYCLE_GATE_SELECTED: 'false',
        LIFECYCLE_GATE_RESULT: 'skipped',
        GITHUB_RUN_ID: '7',
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_WORKFLOW_REF: 'owner/repo/.github/workflows/ci.yml@refs/heads/dev',
        PUSH_BEFORE: 'abc123',
        PULL_REQUEST_ROWS: JSON.stringify(['web']),
        GITHUB_STEP_SUMMARY: summary,
      },
      gh,
    );
    return { exit, calls, text: readFileSync(summary, 'utf8') };
  };
  try {
    const done = run('completed', [
      { name: `Governance · ${label('repo-policy')}`, conclusion: 'failure' },
    ]);
    assert.equal(done.exit, 1);
    assert.ok(
      done.calls.includes(
        'repos/owner/repo/actions/workflows/ci.yml/runs?branch=dev&event=push&head_sha=abc123',
      ),
    );
    assert.match(done.text, /- dev failures \(picked by the pull request plan\): web$/mu);
    assert.match(done.text, /- continued from the previous dev run: repo-policy$/mu);
    assert.match(done.text, /- missed by the pull request plan: none$/mu);
    assert.doesNotMatch(done.text, /is still/u);
    const going = run('in_progress', [
      { name: `Governance · ${label('repo-policy')}`, conclusion: null },
    ]);
    assert.match(going.text, /- missed by the pull request plan: repo-policy$/mu);
    assert.match(going.text, /- the previous dev run 6 is still in_progress: /u);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
