import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';

import { parseRunnerArgs } from './eval-runner.mjs';

const digest = `sha256:${'a'.repeat(64)}`;
const run = (...extra) => [
  'run',
  '--conditions',
  '/x/conditions.json',
  '--spec',
  '/x/spec-1.json',
  '--image',
  digest,
  '--run-id',
  'r1',
  '--env-file',
  '/y/eval.env',
  '--spend-limit-usd',
  '10',
  '--output',
  '/z/out',
  ...extra,
];

test('run arguments parse into trials, limits and the output', () => {
  assert.deepEqual(parseRunnerArgs(run('--concurrency', '2')), {
    command: 'run',
    conditions: '/x/conditions.json',
    trials: [{ specPath: '/x/spec-1.json', imageDigest: digest }],
    runId: 'r1',
    envFile: '/y/eval.env',
    spendLimitUsd: 10,
    output: '/z/out',
    concurrency: 2,
  });
  assert.equal(parseRunnerArgs(run()).concurrency, 1);
});

test('--concurrency 3 is refused', () => {
  assert.throws(() => parseRunnerArgs(run('--concurrency', '3')), { code: 'concurrency' });
  assert.throws(() => parseRunnerArgs(run('--concurrency', '0')), { code: 'concurrency' });
});

test('each command requires --output and refuses unknown or unpaired options', () => {
  const without = run().filter(
    (_value, index, all) => all[index] !== '--output' && all[index - 1] !== '--output',
  );
  assert.throws(() => parseRunnerArgs(without), { code: 'output-required' });
  assert.throws(
    () => parseRunnerArgs(['build', '--base', 'a'.repeat(40), '--claude-version', '2.1.337']),
    {
      code: 'output-required',
    },
  );
  assert.throws(() => parseRunnerArgs(run('--spec', '/x/spec-2.json')), { code: 'trial-pairs' });
  assert.throws(() => parseRunnerArgs(run('--verbose')), { code: 'unknown-option' });
  assert.throws(() => parseRunnerArgs(run().map((value) => (value === 'r1' ? 'R-1' : value))), {
    code: 'run-id',
  });
  assert.throws(() => parseRunnerArgs(run().map((value) => (value === '10' ? '-1' : value))), {
    code: 'spend-limit',
  });
  assert.throws(() => parseRunnerArgs(['prune']), { code: 'command' });
});

test('build arguments take the base commit, the Claude Code version and the install command', () => {
  assert.deepEqual(
    parseRunnerArgs([
      'build',
      '--base',
      'a'.repeat(40),
      '--claude-version',
      '2.1.337',
      '--output',
      '/z/out',
    ]),
    {
      command: 'build',
      baseSha: 'a'.repeat(40),
      claudeCodeVersion: '2.1.337',
      installCommand: 'pnpm install --frozen-lockfile',
      checkout: undefined,
      output: '/z/out',
    },
  );
});

test('the CLI reports an argument error as JSON on stderr with exit 2', () => {
  const cli = spawnSync(process.execPath, [join(import.meta.dirname, 'eval-runner.mjs'), 'run'], {
    encoding: 'utf8',
  });
  assert.equal(cli.status, 2);
  assert.equal(cli.stdout, '');
  assert.equal(JSON.parse(cli.stderr).status, 'refused');
});
