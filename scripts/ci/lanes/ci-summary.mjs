import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { ROWS } from './ci-plan.mjs';
import { PROFILES } from './ci-targets.mjs';

// The CI summary (the required check `CI summary`): it fails closed on the plan job and on every profile job that had
// rows. A skipped job reports success and a skipped required check does not block a merge, so a profile with rows must
// have succeeded, and a profile without rows must have been skipped (or succeeded). On a full run (every dev push) each
// failed row is classified against the pull request plan of the pushed range: a row that plan did not pick is a missed
// selection, a picked one is a dev failure (a flake or a merge race), and a row that already failed in the previous dev
// full run is a continued failure. All of them fail the run; only the missed ones count as missed selections.

export function profileFailures({ planResult, counts, results }) {
  const failures = [];
  if (planResult !== 'success') failures.push(`plan finished with ${planResult}`);
  for (const profile of PROFILES) {
    const count = Number(counts[profile] ?? 0);
    const result = results[profile] ?? 'missing';
    if (count > 0 && result !== 'success')
      failures.push(`${profile} had ${count} row(s) but finished with ${result}`);
    if (count === 0 && !['skipped', 'success'].includes(result))
      failures.push(`${profile} had no row but finished with ${result}`);
  }
  return failures;
}

// Failed rows of a full run: `pullRequestRows` is the row id list of the pull request plan for the pushed range,
// 'fail-open' when that plan kept every row, or null when it could not be made (a fallback comparison).
export function classifyFullRunFailures({ failedRows, pullRequestRows, previousFailedRows }) {
  const previous = new Set(previousFailedRows ?? []);
  const result = { missed: [], devFailures: [], continued: [], unclassified: [] };
  for (const row of failedRows) {
    if (previous.has(row)) result.continued.push(row);
    else if (pullRequestRows === null || pullRequestRows === undefined)
      result.unclassified.push(row);
    else if (pullRequestRows === 'fail-open' || pullRequestRows.includes(row))
      result.devFailures.push(row);
    else result.missed.push(row);
  }
  return result;
}

const LABEL_ROW = new Map(ROWS.map((row) => [row.label, row.id]));

// The row id of a profile matrix job from its name (`<Profile> · <row label>`), or null for any other job.
export function rowOfJob(name) {
  const match = /^(?:Static|Database|Browser|Container|Governance) · (.+)$/u.exec(name ?? '');
  return match ? (LABEL_ROW.get(match[1]) ?? null) : null;
}

export function failedRowsOfJobs(jobs) {
  return [
    ...new Set(
      jobs
        .filter((job) => ['failure', 'cancelled', 'timed_out'].includes(job.conclusion))
        .map((job) => rowOfJob(job.name))
        .filter(Boolean),
    ),
  ].sort();
}

// The GitHub CLI call of the full run classification (an argument so a test can answer it).
const runGh = (args) => execFileSync('gh', args, { encoding: 'utf8' });

function githubJobs(gh, repository, runId) {
  const output = gh([
    'api',
    '--paginate',
    `repos/${repository}/actions/runs/${runId}/jobs`,
    '--jq',
    '.jobs[] | {name, conclusion}',
  ]);
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

// The previous dev full run: the push run of this workflow whose head is the pushed range's base, with its status. Dev
// runs do not cancel each other, so that run can still be going.
function previousRun(gh, repository, workflowRef, before) {
  const workflow = workflowRef.replace(/^[^/]+\/[^/]+\//u, '').replace(/@.*$/u, '');
  const output = gh([
    'api',
    `repos/${repository}/actions/workflows/${workflow.split('/').at(-1)}/runs?branch=dev&event=push&head_sha=${before}`,
    '--jq',
    '.workflow_runs[0] // empty | {id, status}',
  ]).trim();
  return output ? JSON.parse(output) : null;
}

export function main(env = process.env, gh = runGh) {
  const counts = JSON.parse(env.PROFILE_COUNTS ?? '{}');
  const results = JSON.parse(env.PROFILE_RESULTS ?? '{}');
  const failures = profileFailures({ planResult: env.PLAN_RESULT, counts, results });
  const lifecycleSelected = env.LIFECYCLE_GATE_SELECTED === 'true';
  if (lifecycleSelected && env.LIFECYCLE_GATE_RESULT !== 'success')
    failures.push(`lifecycle gate finished with ${env.LIFECYCLE_GATE_RESULT}`);
  if (!lifecycleSelected && !['skipped', 'success'].includes(env.LIFECYCLE_GATE_RESULT))
    failures.push(`lifecycle gate was not selected but finished with ${env.LIFECYCLE_GATE_RESULT}`);

  const lines = [
    '### Monorepo CI summary',
    `- mode: ${env.PLAN_MODE || 'unknown'}${env.FAIL_OPEN ? ` (fail-open: ${env.FAIL_OPEN})` : ''}`,
    '| profile | rows | result |',
    '| --- | ---: | --- |',
    ...PROFILES.map(
      (profile) => `| ${profile} | ${counts[profile] ?? 0} | ${results[profile] ?? 'missing'} |`,
    ),
    `| lifecycle gate | ${lifecycleSelected ? 1 : 0} | ${env.LIFECYCLE_GATE_RESULT} |`,
  ];

  if (env.PLAN_MODE === 'full' && env.GITHUB_RUN_ID && env.GITHUB_REPOSITORY) {
    let classification;
    try {
      const failedRows = failedRowsOfJobs(githubJobs(gh, env.GITHUB_REPOSITORY, env.GITHUB_RUN_ID));
      let previousFailedRows = [];
      const previous = env.PUSH_BEFORE
        ? previousRun(gh, env.GITHUB_REPOSITORY, env.GITHUB_WORKFLOW_REF ?? '', env.PUSH_BEFORE)
        : null;
      if (previous)
        previousFailedRows = failedRowsOfJobs(githubJobs(gh, env.GITHUB_REPOSITORY, previous.id));
      classification = classifyFullRunFailures({
        failedRows,
        pullRequestRows: JSON.parse(env.PULL_REQUEST_ROWS ?? 'null'),
        previousFailedRows,
      });
      lines.push(
        '',
        '### Full run failed rows',
        `- missed by the pull request plan: ${classification.missed.join(', ') || 'none'}`,
        `- dev failures (picked by the pull request plan): ${classification.devFailures.join(', ') || 'none'}`,
        `- continued from the previous dev run: ${classification.continued.join(', ') || 'none'}`,
        `- unclassified (no pull request plan for this range): ${classification.unclassified.join(', ') || 'none'}`,
      );
      if (previous && previous.status !== 'completed')
        lines.push(
          `- the previous dev run ${previous.id} is still ${previous.status}: only its finished failed rows count as continued`,
        );
      for (const row of classification.missed)
        failures.push(
          `row ${row} failed and the pull request plan did not pick it (missed selection)`,
        );
    } catch (caught) {
      lines.push(
        '',
        `- full run classification failed: ${caught instanceof Error ? caught.message.split('\n')[0] : caught}`,
      );
    }
  }

  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  for (const failure of failures) console.error(`::error::${failure}`);
  return failures.length === 0 ? 0 : 1;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  process.exitCode = main();
