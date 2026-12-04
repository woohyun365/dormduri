import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  classifyFullRunFailures,
  failedRowsOfJobs,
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
  assert.equal(rowOfJob('Database · API integration 2/2'), 'api-integration-2-of-2');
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
