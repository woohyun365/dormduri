import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { LABELS } from './constants.mjs';
import { buildImage, parseRunnerArgs } from './eval-runner.mjs';
import { canonicalJson, checkJson, runnerDigest } from './files.mjs';
import { createFakeDocker } from './fixtures/fake-docker.mjs';
import {
  NODE_PIN,
  NODE_VERSION,
  TEST_KEY,
  createBaseRepository,
  pinDockerfile,
} from './fixtures/local-backend.mjs';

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
  for (const limit of ['-1', '0', 'x'])
    assert.throws(
      () => parseRunnerArgs(run().map((value) => (value === '10' ? limit : value))),
      { code: 'spend-limit' },
      limit,
    );
  assert.throws(() => parseRunnerArgs(run('--concurrency')), { code: 'missing-value' });
  assert.throws(
    () => parseRunnerArgs(['build', '--output', '--base', 'a'.repeat(40), '--claude-version', '1']),
    { code: 'missing-value' },
  );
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

function buildSetup(t, { files } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'eval-runner-build-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repository = createBaseRepository(root, { files });
  const fake = createFakeDocker(root);
  const output = join(root, 'out');
  const args = [
    'build',
    '--base',
    repository.baseSha,
    '--claude-version',
    '2.1.337',
    '--checkout',
    repository.checkout,
    '--output',
    output,
  ];
  return { root, repository, fake, output, args };
}

test('a build records the image digest and the labels of the base commit and build input', (t) => {
  const { repository, fake, output } = buildSetup(t);
  const record = buildImage({
    checkout: repository.checkout,
    baseSha: repository.baseSha,
    claudeCodeVersion: '2.1.337',
    installCommand: 'pnpm install --frozen-lockfile',
    output,
    docker: fake.docker,
  });
  const buildInput = {
    runnerDigest: runnerDigest(),
    claudeCodeVersion: '2.1.337',
    installCommand: 'pnpm install --frozen-lockfile',
  };
  assert.equal(record.imageDigest, `sha256:${'b'.repeat(64)}`);
  assert.deepEqual(record.labels, {
    [LABELS.baseSha]: repository.baseSha,
    [LABELS.buildInput]: canonicalJson(buildInput),
    [LABELS.nodeImage]: NODE_PIN,
  });
  const written = JSON.parse(readFileSync(record.path, 'utf8'));
  assert.deepEqual(checkJson('build', written), []);
  assert.equal(
    record.path,
    join(output, `build-${repository.baseSha.slice(0, 12)}-${'b'.repeat(12)}.json`),
  );
  const [call] = fake.calls();
  assert.equal(call.kind, 'build');
  assert.deepEqual(call.argv.slice(1, 3), ['--platform', 'linux/arm64']);
  assert.ok(call.argv.includes('CLAUDE_CODE_VERSION=2.1.337'));
  assert.equal(existsSync(call.argv.at(-1)), false, 'the build context is removed');
});

const buildOf = ({ repository, fake, output }) =>
  buildImage({
    checkout: repository.checkout,
    baseSha: repository.baseSha,
    claudeCodeVersion: '2.1.337',
    installCommand: 'pnpm install --frozen-lockfile',
    output,
    docker: fake.docker,
  });
const CURRENT_PLACE = 'apps/api/docker/Dockerfile';
const OLD_PLACE = 'infra/deploy/api/Dockerfile';
const OLD_PIN = `node:${NODE_VERSION}-bookworm-slim@sha256:${'d'.repeat(64)}`;

// The Node pin comes from the base: the first of the app Dockerfile places the copy has, checked against the copy's
// .node-version before any docker build.
for (const [name, files, code] of [
  ['a pin version other than .node-version', { '.node-version': '26.13.0\n' }, 'node-pin-version'],
  ['no .node-version', { '.node-version': null }, 'node-pin-version'],
  ['no pin line', { [CURRENT_PLACE]: pinDockerfile() }, 'node-pin-lines'],
  [
    'no pin line at the current place and one at the old place',
    { [CURRENT_PLACE]: pinDockerfile(), [OLD_PLACE]: pinDockerfile(OLD_PIN) },
    'node-pin-lines',
  ],
  ['two pin lines', { [CURRENT_PLACE]: pinDockerfile(NODE_PIN, NODE_PIN) }, 'node-pin-lines'],
  [
    'a pin without a digest',
    { [CURRENT_PLACE]: pinDockerfile(`node:${NODE_VERSION}-trixie-slim`) },
    'node-pin-form',
  ],
  [
    'a pin of another image',
    { [CURRENT_PLACE]: pinDockerfile(NODE_PIN.replace('node:', 'nodejs:')) },
    'node-pin-form',
  ],
  ['neither pin place', { [CURRENT_PLACE]: null }, 'node-pin-file'],
  // A link is not followed (its target may lie outside the copy), even to a file of the copy.
  [
    'a link at the pin place',
    { [CURRENT_PLACE]: { link: '../../../pin' }, pin: pinDockerfile(NODE_PIN) },
    'node-pin-file',
  ],
  [
    'a link as .node-version',
    { '.node-version': { link: 'version' }, version: `${NODE_VERSION}\n` },
    'node-pin-version',
  ],
])
  test(`${name} refuses the build before docker build`, (t) => {
    const setup = buildSetup(t, { files });
    assert.throws(() => buildOf(setup), { code });
    assert.deepEqual(setup.fake.calls(), []);
    assert.equal(existsSync(setup.output), false);
  });

for (const [name, files, path, value] of [
  ['the current place', {}, CURRENT_PLACE, NODE_PIN],
  [
    'the old place only',
    { [CURRENT_PLACE]: null, [OLD_PLACE]: pinDockerfile(OLD_PIN) },
    OLD_PLACE,
    OLD_PIN,
  ],
  ['both places', { [OLD_PLACE]: pinDockerfile(OLD_PIN) }, CURRENT_PLACE, NODE_PIN],
  [
    'a link at the current place and a file at the old place',
    {
      [CURRENT_PLACE]: { link: '../../../pin' },
      pin: pinDockerfile(NODE_PIN),
      [OLD_PLACE]: pinDockerfile(OLD_PIN),
    },
    OLD_PLACE,
    OLD_PIN,
  ],
])
  test(`the pin of a base with ${name} goes to the build argument, the image label and the record`, (t) => {
    const setup = buildSetup(t, { files });
    const record = buildOf(setup);
    const [call] = setup.fake.calls();
    assert.equal(call.argv[call.argv.indexOf(`NODE_IMAGE=${value}`) - 1], '--build-arg');
    assert.equal(record.labels[LABELS.nodeImage], value);
    assert.deepEqual(record.nodeImage, { path, value });
    assert.deepEqual(JSON.parse(readFileSync(record.path, 'utf8')).nodeImage, { path, value });
  });

test('a failed docker build is a docker-build error and writes no record', (t) => {
  const { repository, fake, output } = buildSetup(t);
  fake.set({ build: { exit: 1 } });
  assert.throws(
    () =>
      buildImage({
        checkout: repository.checkout,
        baseSha: repository.baseSha,
        claudeCodeVersion: '2.1.337',
        installCommand: 'pnpm install --frozen-lockfile',
        output,
        docker: fake.docker,
      }),
    { code: 'docker-build' },
  );
  assert.equal(existsSync(output), false);
});

test('the CLI build command builds and prints the record, and a failed build exits 1', (t) => {
  const { fake, output, args } = buildSetup(t);
  const cli = () =>
    spawnSync(process.execPath, [join(import.meta.dirname, 'eval-runner.mjs'), ...args], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${fake.bin}:${process.env.PATH}` },
    });
  const built = cli();
  assert.equal(built.status, 0, built.stderr);
  assert.equal(JSON.parse(built.stdout).status, 'built');
  assert.equal(readdirSync(output).length, 1);
  fake.set({ build: { exit: 1 } });
  const failed = cli();
  assert.equal(failed.status, 1);
  assert.equal(JSON.parse(failed.stderr).status, 'failed');
});

test('the CLI run command prints a stopped run and exits 1', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-runner-run-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fake = createFakeDocker(root);
  const output = join(root, 'out');
  mkdirSync(output);
  // A ledger already at the spend guard (9 of 10): the run stops before any trial and calls no docker command.
  writeFileSync(
    join(output, 'ledger.tsv'),
    'run_id\ttrial\tspec_sha256\tstatus\treason\tcost_usd\tcost_basis\nr0\tt\ts\tsuccess\t\t9\treported\n',
  );
  const envFile = join(root, 'eval.env');
  writeFileSync(envFile, `ANTHROPIC_API_KEY=${TEST_KEY}\n`);
  chmodSync(envFile, 0o600);
  const spec = join(root, 'spec-1.json');
  writeFileSync(spec, '{}\n');
  const cli = spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, 'eval-runner.mjs'),
      'run',
      '--conditions',
      join(root, 'conditions.json'),
      '--spec',
      spec,
      '--image',
      digest,
      '--run-id',
      'r1',
      '--env-file',
      envFile,
      '--spend-limit-usd',
      '10',
      '--output',
      output,
    ],
    { encoding: 'utf8', env: { ...process.env, PATH: `${fake.bin}:${process.env.PATH}` } },
  );
  assert.equal(cli.status, 1, cli.stderr);
  const printed = JSON.parse(cli.stdout);
  assert.deepEqual(
    [printed.status, printed.stopped, printed.notStarted],
    ['stopped', 'spend-guard', [spec]],
  );
  assert.equal(`${cli.stdout}${cli.stderr}`.includes(TEST_KEY), false);
  assert.deepEqual(fake.calls(), []);
});
