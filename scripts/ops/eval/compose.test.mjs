import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { composeProject, readComposeSubset } from './compose.mjs';
import { CONTAINER } from './constants.mjs';
import { dockerCommands } from './docker-backend.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
const compose = readComposeSubset(read('scripts/ops/eval/compose.yml'));

test('a compose project name outside eval-<run>-<trial> is refused', () => {
  assert.equal(composeProject('r1', '0a1b2c3d4e5f'), 'eval-r1-0a1b2c3d4e5f');
  for (const [run, trial] of [
    ['R1', 'a'],
    ['r_1', 'a'],
    ['r1', ''],
    ['r1', 'a'.repeat(25)],
    ['r1', 'a-b'],
  ])
    assert.throws(() => composeProject(run, trial), { code: 'compose-name' }, `${run} ${trial}`);
});

test('cleanup is only `docker compose -p <project> down -v` and no command prunes', () => {
  const project = 'eval-r1-abc';
  assert.deepEqual(dockerCommands.down(project), ['compose', '-p', project, 'down', '-v']);
  const all = [
    dockerCommands.up(project, '/x/compose.yml'),
    dockerCommands.exec(project, '/x/compose.yml', ['HOME'], ['node', '-v']),
    dockerCommands.down(project),
    dockerCommands.inspect(`sha256:${'a'.repeat(64)}`),
    dockerCommands.build({
      context: '/x',
      dockerfile: '/x/Dockerfile',
      platform: 'linux/arm64',
      buildArgs: { CLAUDE_CODE_VERSION: '1.0.0' },
      labels: { a: 'b' },
      iidfile: '/x/iid',
    }),
  ];
  for (const argv of all)
    for (const word of ['prune', 'system']) assert.equal(argv.includes(word), false);
  const source = read('scripts/ops/eval/docker-backend.mjs');
  assert.doesNotMatch(source, /['"`](?:prune|system)['"`]/u);
});

test('the trial mounts one output directory and nothing from the host home, checkout or env files', () => {
  assert.deepEqual(Object.keys(compose.services).sort(), ['db', 'trial']);
  assert.equal(compose.volumes, undefined, 'no named volume');
  const { trial, db } = compose.services;
  assert.deepEqual(trial.volumes, [
    { type: 'bind', source: '${EVAL_OUTPUT_DIR}', target: CONTAINER.out },
  ]);
  for (const service of [trial, db]) {
    assert.equal(service.ports, undefined);
    assert.equal(service.env_file, undefined);
    assert.equal(service.platform, 'linux/arm64');
  }
  assert.equal(trial.environment, undefined, 'the runner passes the executor env per call');
  assert.deepEqual([trial.cpus, trial.mem_limit], ['${EVAL_CPUS}', '${EVAL_MEM_LIMIT}']);
  const scalars = JSON.stringify(compose);
  for (const word of ['.claude', '.config', '.env', 'HOME', '~', CONTAINER.repo])
    assert.equal(scalars.includes(word), false, word);
});

// The trial runs `sleep` as its command, which reaps nothing: without an init, a process whose parent ended stays.
test('the trial runs under an init and the DB sidecar does not', () => {
  const { trial, db } = compose.services;
  assert.equal(trial.init, 'true');
  assert.equal(Object.hasOwn(db, 'init'), false);
});

test('the DB sidecar keeps its data in tmpfs and publishes no port', () => {
  const { db } = compose.services;
  assert.equal(db.volumes, undefined);
  assert.deepEqual(db.tmpfs, ['/var/lib/postgresql']);
});

test('the image pins match the app Dockerfile Node pin and the dev compose postgres pin', () => {
  const nodePin = (text) => /^ARG NODE_IMAGE=(\S+)$/mu.exec(text)?.[1];
  assert.ok(nodePin(read('apps/api/docker/Dockerfile')));
  assert.equal(
    nodePin(read('scripts/ops/eval/Dockerfile')),
    nodePin(read('apps/api/docker/Dockerfile')),
  );
  const devPostgres = /^\s+image: (postgres:\S+)$/mu.exec(read('docker-compose.dev.yml'))?.[1];
  assert.ok(devPostgres);
  assert.equal(compose.services.db.image, devPostgres);
});

test('the compose reader refuses YAML outside its subset', () => {
  for (const text of [
    'a: &x 1\n',
    'a: *x\n',
    'a: !t x\n',
    'a: |\n  b\n',
    'a: >\n  b\n',
    'a: {b: 1}\n',
    'a: b: c\n',
    'a: b #c\n',
    'a:\n\tb: 1\n',
    'a: b\tc\n',
    '- a\nb: 1\n',
  ])
    assert.throws(() => readComposeSubset(text), /unsupported compose YAML/u, text);
});

// What the static checks above rely on: the reader keeps empty and quoted flow lists, plain scalars, sibling keys
// at one indentation and a key without a value at the end.
test('the compose reader reads the subset as Docker Compose does', () => {
  assert.deepEqual(
    readComposeSubset(
      [
        'a:',
        '  list: []',
        '  quoted: [\'x, y\', "z"]',
        '  plain: =b',
        '  items:',
        '    - name: one',
        '      value: 1',
        'b:',
        'c: d',
        'e:',
      ].join('\n'),
    ),
    {
      a: {
        list: [],
        quoted: ['x, y', 'z'],
        plain: '=b',
        items: [{ name: 'one', value: '1' }],
      },
      b: null,
      c: 'd',
      e: null,
    },
  );
  assert.deepEqual(compose.services.trial.command, ['sleep', 'infinity']);
});
