import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { CONTAINER, IN_CONTAINER, KEY_VARIABLE, TIMEOUT_EXIT } from './constants.mjs';
import { dockerBackend } from './docker-backend.mjs';
import { createFakeDocker } from './fixtures/fake-docker.mjs';
import { TEST_KEY } from './fixtures/local-backend.mjs';

const IMAGE = `sha256:${'a'.repeat(64)}`;

function setup(t, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'eval-docker-backend-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fake = createFakeDocker(root);
  const backend = dockerBackend({
    composeFile: '/runner/compose.yml',
    docker: fake.docker,
    ...options,
  });
  const up = (project = 'eval-r1-a') =>
    backend.up({ project, image: IMAGE, cpus: 2, memLimit: '4g', outputDir: join(root, 'out') });
  return { root, fake, backend, up };
}

test('inspect reads the image labels and gives null for a failed or unreadable inspect', (t) => {
  const { fake, backend } = setup(t);
  for (const [answer, expected] of [
    [{ exit: 0, stdout: '{"a":"b"}' }, { labels: { a: 'b' } }],
    [{ exit: 0, stdout: 'null' }, { labels: {} }],
    [{ exit: 1, stdout: '{"a":"b"}' }, null],
    [{ exit: 0, stdout: 'not json' }, null],
  ]) {
    fake.set({ inspect: answer });
    assert.deepEqual(backend.inspectImage(IMAGE), expected, JSON.stringify(answer));
  }
  assert.deepEqual(fake.calls()[0].argv, [
    'image',
    'inspect',
    '--format',
    '{{json .Config.Labels}}',
    IMAGE,
  ]);
});

test('up passes the compose values in the client env and a failed up is a backend error', async (t) => {
  const { root, fake, up } = setup(t);
  await up();
  const [call] = fake.calls();
  assert.equal(call.kind, 'up');
  assert.deepEqual(call.env, {
    ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY ?? null,
    EVAL_IMAGE: IMAGE,
    EVAL_CPUS: '2',
    EVAL_MEM_LIMIT: '4g',
    EVAL_OUTPUT_DIR: join(root, 'out'),
  });
  fake.set({ up: { exit: 1 } });
  await assert.rejects(up('eval-r1-b'), { code: 'backend-error' });
});

test('exec passes the key by name only and needs the project to be up', async (t) => {
  const { fake, backend, up } = setup(t);
  const exec = () =>
    backend.exec({
      project: 'eval-r1-a',
      command: ['node', '-v'],
      env: { [KEY_VARIABLE]: TEST_KEY, HOME: CONTAINER.home },
      stdin: 'input',
    });
  await assert.rejects(exec(), { code: 'backend-error' });
  await up();
  fake.set({ exec: { exit: 3, stdout: 'out' } });
  assert.deepEqual(await exec(), { exitCode: 3, stdout: 'out' });
  const call = fake.calls().at(-1);
  assert.equal(call.kind, 'exec');
  assert.deepEqual(call.argv.slice(-7), [
    '--env',
    KEY_VARIABLE,
    '--env',
    `HOME=${CONTAINER.home}`,
    'trial',
    'node',
    '-v',
  ]);
  assert.equal(JSON.stringify(call.argv).includes(TEST_KEY), false);
  assert.equal(call.env.ANTHROPIC_API_KEY, TEST_KEY);
  assert.equal(call.env.EVAL_IMAGE, IMAGE);
  assert.equal(call.stdin, 'input');
  await backend.down({ project: 'eval-r1-a' });
  assert.deepEqual(fake.calls().at(-1).argv, ['compose', '-p', 'eval-r1-a', 'down', '-v']);
  await assert.rejects(exec(), { code: 'backend-error' });
});

test('the executor runs under the in-container cap wrapper, gets the prompt on stdin and streams its lines', async (t) => {
  const { fake, backend, up } = setup(t, { executorMarginMs: 100 });
  await up();
  fake.set({ executor: { exit: 0, lines: ['{"type":"system"}', '{"type":"result"}'] } });
  const lines = [];
  const call = {
    project: 'eval-r1-a',
    args: ['-p'],
    env: { [KEY_VARIABLE]: TEST_KEY },
    prompt: 'do the task',
    onLine: (line) => lines.push(line),
    timeoutMs: 60_000,
  };
  assert.deepEqual(await backend.runExecutor(call), { exitCode: 0, timedOut: false });
  assert.deepEqual(lines, ['{"type":"system"}', '{"type":"result"}']);
  const recorded = fake.calls().at(-1);
  assert.deepEqual(recorded.argv.slice(-11), [
    '--env',
    KEY_VARIABLE,
    'trial',
    'node',
    IN_CONTAINER,
    'executor',
    '--seconds',
    '60',
    '--',
    'claude',
    '-p',
  ]);
  assert.equal(recorded.stdin, 'do the task');
  // The wrapper's exit at the in-container cap is a timed-out run.
  fake.set({ executor: { exit: TIMEOUT_EXIT } });
  assert.deepEqual(await backend.runExecutor(call), { exitCode: TIMEOUT_EXIT, timedOut: true });
  // A client still running past the cap and the margin is killed by the host backstop.
  fake.set({ executor: { exit: 0, sleepMs: 30_000 } });
  const started = Date.now();
  const capped = await backend.runExecutor({ ...call, timeoutMs: 200 });
  assert.equal(capped.timedOut, true);
  assert.ok(Date.now() - started < 10_000);
});

test('an in-container command past the exec backstop is a backend error', async (t) => {
  const { fake, backend, up } = setup(t, { execBackstopMs: 200 });
  await up();
  fake.set({ exec: { exit: 0, sleepMs: 30_000, stdout: '{}' } });
  const started = Date.now();
  await assert.rejects(
    backend.exec({
      project: 'eval-r1-a',
      command: ['node', IN_CONTAINER, 'hidden-test'],
      env: {},
      stdin: '{}',
    }),
    { code: 'backend-error', message: /hidden-test passed its 0\.2 s backstop/u },
  );
  assert.ok(Date.now() - started < 10_000);
});

test('down reports the exit and the end of stderr of compose down -v', async (t) => {
  const { fake, backend, up } = setup(t);
  await up();
  assert.deepEqual(await backend.down({ project: 'eval-r1-a' }), { exitCode: 0, detail: null });
  fake.set({ down: { exit: 1, stderr: 'volume in use' } });
  assert.deepEqual(await backend.down({ project: 'eval-r1-a' }), {
    exitCode: 1,
    detail: 'volume in use',
  });
});
