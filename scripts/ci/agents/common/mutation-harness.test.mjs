import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { main } from '../../../agents/common/mutation-harness.mjs';

const tool = resolve(import.meta.dirname, '../../../agents/common/mutation-harness.mjs');
const temporary = [];
test.after(() => temporary.forEach((path) => rmSync(path, { recursive: true, force: true })));

const NODE_TEST = [process.execPath, '--test', 'test/sum.test.mjs'];
const FILES = {
  '.gitignore': 'ignored.txt\nnode_modules/\n',
  'src/sum.mjs':
    "export function sum(a, b) {\n  return a + b;\n}\nexport function label() {\n  return 'sum';\n}\n",
  'test/sum.test.mjs':
    "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { sum } from '../src/sum.mjs';\n\ntest('sum adds', () => {\n  assert.equal(sum(1, 2), 3);\n});\n",
};

function writeTree(root, files) {
  for (const [path, text] of Object.entries(files)) {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...args], {
    cwd,
    encoding: 'utf8',
  });

// A committed repository with one uncommitted edit, one untracked file and one ignored file: the isolated copy must
// carry the edit and the untracked file but not the ignored one.
function fixture(extra = {}) {
  const root = mkdtempSync(resolve(tmpdir(), 'mutation-harness-'));
  temporary.push(root);
  writeTree(root, FILES);
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'fixture');
  writeTree(root, {
    'src/sum.mjs': FILES['src/sum.mjs'].replace("'sum'", "'sum (dirty)'"),
    'src/untracked.mjs': 'export const untracked = 1;\n',
    'ignored.txt': 'ignored target\n',
    ...extra,
  });
  return root;
}

// Every file under the root except .git with its content digest, plus the porcelain status and the worktree list.
function state(root) {
  const files = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.name === '.git') continue;
      if (entry.isDirectory()) walk(path);
      else
        files.push([
          path.slice(root.length + 1),
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]);
    }
  };
  walk(root);
  return {
    files: files.sort(),
    status: git(root, 'status', '--porcelain'),
    worktrees: git(root, 'worktree', 'list', '--porcelain'),
  };
}

async function run(root, spec, flags = []) {
  const directory = mkdtempSync(resolve(tmpdir(), 'mutation-spec-'));
  temporary.push(directory);
  const specPath = resolve(directory, 'spec.json');
  writeFileSync(specPath, JSON.stringify(spec));
  const out = [];
  const err = [];
  const code = await main(['--json', '--spec', specPath, ...flags], {
    cwd: root,
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function json(text) {
  assert.match(text, /^\{/u, 'JSON output');
  return JSON.parse(text);
}

const statuses = (out) => Object.fromEntries(json(out).results.map((r) => [r.id, r.status]));

test('each mutation gets its own status and the original tree and worktree list stay unchanged', async () => {
  const root = fixture();
  const before = state(root);
  const { code, out } = await run(root, {
    command: NODE_TEST,
    timeoutSeconds: 30,
    mutations: [
      {
        id: 'killed',
        file: 'src/sum.mjs',
        find: 'a + b',
        replace: 'a - b',
        expect: ['AssertionError'],
      },
      { id: 'survived', file: 'src/sum.mjs', find: "'sum (dirty)'", replace: "'other'" },
      { id: 'missing', file: 'src/sum.mjs', find: 'a * b', replace: 'a / b' },
      { id: 'missing-file', file: 'src/absent.mjs', find: 'x', replace: 'y' },
      { id: 'ignored-not-copied', file: 'ignored.txt', find: 'ignored target', replace: 'x' },
      { id: 'ambiguous', file: 'src/sum.mjs', find: 'return', replace: 'return void 0 ||' },
      {
        id: 'occurrence',
        file: 'src/sum.mjs',
        find: 'return',
        replace: 'return -1 +',
        occurrence: 1,
        expect: ['AssertionError'],
      },
      { id: 'untracked-copied', file: 'src/untracked.mjs', find: '= 1', replace: '= 2' },
      {
        id: 'occurrence-past',
        file: 'src/sum.mjs',
        find: 'return',
        replace: 'return -1 +',
        occurrence: 3,
      },
      {
        id: 'wrong-reason',
        file: 'src/sum.mjs',
        find: 'return a + b;',
        replace: "throw new Error('boom');",
        expect: ['AssertionError'],
      },
    ],
  });
  assert.equal(code, 1);
  assert.deepEqual(statuses(out), {
    killed: 'killed',
    survived: 'survived',
    missing: 'target-missing',
    'missing-file': 'target-missing',
    'ignored-not-copied': 'target-missing',
    ambiguous: 'ambiguous',
    occurrence: 'killed',
    'untracked-copied': 'survived',
    'occurrence-past': 'target-missing',
    'wrong-reason': 'wrong-reason',
  });
  assert.deepEqual(json(out).baseline.status, 'passed');
  assert.deepEqual(state(root), before);
});

test('only killed mutations pass', async () => {
  const root = fixture();
  const { code, out } = await run(root, {
    command: NODE_TEST,
    mutations: [{ id: 'killed', file: 'src/sum.mjs', find: 'a + b', replace: 'a - b' }],
  });
  assert.equal(code, 0);
  assert.deepEqual(json(out).summary, { mutations: 1, killed: 1, violations: 0 });
});

test('a subdirectory root still copies the whole repository', async () => {
  const root = fixture();
  const { code, out } = await run(
    root,
    {
      command: NODE_TEST,
      mutations: [
        { id: 'untracked-copied', file: 'src/untracked.mjs', find: '= 1', replace: '= 2' },
      ],
    },
    ['--root', resolve(root, 'src')],
  );
  assert.equal(code, 1);
  assert.deepEqual(statuses(out), { 'untracked-copied': 'survived' });
});

test('a mutation that hangs the command times out and the copy is still removed', async () => {
  const root = fixture();
  const before = state(root);
  const { code, out } = await run(root, {
    command: NODE_TEST,
    timeoutSeconds: 3,
    mutations: [
      { id: 'hang', file: 'src/sum.mjs', find: 'return a + b;', replace: 'while (true) {}' },
    ],
  });
  assert.equal(code, 1);
  assert.deepEqual(statuses(out), { hang: 'timeout' });
  assert.deepEqual(state(root), before);
});

test('a failing baseline stops before any mutation', async () => {
  const root = fixture();
  const { code, out } = await run(root, {
    command: [process.execPath, '-e', 'process.exit(3)'],
    mutations: [{ id: 'never', file: 'src/sum.mjs', find: 'a + b', replace: 'a - b' }],
  });
  assert.equal(code, 1);
  assert.equal(json(out).baseline.status, 'baseline-failed');
  assert.deepEqual(json(out).results, []);
});

test('a baseline without a result says why in the printed lines', async () => {
  const root = fixture();
  const directory = mkdtempSync(resolve(tmpdir(), 'mutation-spec-'));
  temporary.push(directory);
  const specPath = resolve(directory, 'spec.json');
  const printed = async (source, timeoutSeconds) => {
    writeFileSync(
      specPath,
      JSON.stringify({
        command: [process.execPath, '-e', source],
        timeoutSeconds,
        mutations: [{ id: 'never', file: 'src/sum.mjs', find: 'a + b', replace: 'a - b' }],
      }),
    );
    const out = [];
    assert.equal(await main(['--spec', specPath], { cwd: root, log: (line) => out.push(line) }), 1);
    return out.join('\n');
  };
  assert.equal(
    await printed("console.log('no database'); process.exitCode = 3;", 60),
    'baseline\tbaseline-failed\texit 3\tno database\nmutations 1 killed 0 violations 1',
  );
  assert.equal(
    await printed('setInterval(() => {}, 1000);', 1),
    'baseline\tbaseline-failed\texit null\tno exit within 1000 ms\nmutations 1 killed 0 violations 1',
  );
});

test('linked node_modules let the copy import installed packages', async () => {
  const root = fixture({
    'node_modules/fake-dep/package.json':
      '{ "name": "fake-dep", "type": "module", "main": "index.mjs" }\n',
    'node_modules/fake-dep/index.mjs': 'export const value = 3;\n',
    'test/dep.test.mjs':
      "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { value } from 'fake-dep';\nimport { sum } from '../src/sum.mjs';\n\ntest('dep', () => {\n  assert.equal(sum(1, 2), value);\n});\n",
  });
  const spec = {
    command: [process.execPath, '--test', 'test/dep.test.mjs'],
    mutations: [{ id: 'killed', file: 'src/sum.mjs', find: 'a + b', replace: 'a - b' }],
  };
  const unlinked = await run(root, spec);
  assert.equal(json(unlinked.out).baseline.status, 'baseline-failed');
  const before = state(root);
  // A linked package resolves to the original checkout, so writing it would change the original tree.
  const linked = await run(
    root,
    {
      ...spec,
      mutations: [
        ...spec.mutations,
        {
          id: 'linked-dependency',
          file: 'node_modules/fake-dep/index.mjs',
          find: 'value = 3',
          replace: 'value = 4',
        },
      ],
    },
    ['--link-node-modules'],
  );
  assert.equal(linked.code, 1);
  assert.deepEqual(statuses(linked.out), {
    killed: 'killed',
    'linked-dependency': 'target-missing',
  });
  assert.deepEqual(state(root), before);
});

// The planted defect starts a process outside the command's group that keeps the command's output open. It ends by itself
// after a while, so a harness that waits for it still returns and the test sees that it is gone.
test('a process of another group that keeps the output open does not hold the harness past the limit', async () => {
  const directory = mkdtempSync(resolve(tmpdir(), 'mutation-holder-'));
  temporary.push(directory);
  const pidFile = resolve(directory, 'pid');
  const root = fixture({
    'src/hold.mjs': `import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const hold = false;
if (hold) {
  const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 40000)'], {
    detached: true,
    stdio: 'inherit',
  });
  holder.unref();
  writeFileSync(${JSON.stringify(pidFile)}, String(holder.pid));
}
`,
  });
  const before = state(root);
  const { code, out } = await run(root, {
    command: [process.execPath, 'src/hold.mjs'],
    timeoutSeconds: 5,
    mutations: [
      { id: 'holder', file: 'src/hold.mjs', find: 'hold = false', replace: 'hold = true' },
    ],
  });
  const pid = Number(readFileSync(pidFile, 'utf8'));
  try {
    assert.doesNotThrow(
      () => process.kill(pid, 0),
      'the harness returned only after the process that held the output ended',
    );
    assert.equal(code, 1);
    assert.deepEqual(statuses(out), { holder: 'timeout' });
    assert.match(json(out).results[0].detail, /outside the command's process group/u);
    assert.deepEqual(state(root), before);
  } finally {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {}
  }
});

// A Git hook runs its commands with these variables. With them `git worktree add` would reset the index they name, which
// is the one of the original checkout.
test('Git variables of a calling hook reach neither the original index nor the command', async () => {
  const root = fixture();
  git(root, 'add', 'src/untracked.mjs');
  const before = state(root);
  assert.match(before.status, /^A {2}src\/untracked\.mjs$/mu);
  const ambient = {
    GIT_DIR: resolve(root, '.git'),
    GIT_INDEX_FILE: resolve(root, '.git/index'),
    GIT_WORK_TREE: root,
  };
  const inherited = Object.keys(ambient).map((name) => [name, process.env[name]]);
  let ended;
  try {
    Object.assign(process.env, ambient);
    ended = await run(root, {
      command: [
        process.execPath,
        '-e',
        `const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
execFileSync('git', ['rm', '-q', '--cached', 'test/sum.test.mjs']);
process.exitCode = readFileSync('src/sum.mjs', 'utf8').includes('a + b') ? 0 : 1;
execFileSync('git', ['add', 'test/sum.test.mjs']);`,
      ],
      mutations: [{ id: 'killed', file: 'src/sum.mjs', find: 'a + b', replace: 'a - b' }],
    });
  } finally {
    for (const [name, value] of inherited)
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
  assert.deepEqual(state(root), before, 'the original index');
  assert.equal(ended.code, 0, ended.out);
});

// pnpm checks the installed dependencies before it runs a script. In a copy with linked node_modules it would write the
// copy's paths into the state file of the original checkout.
test('a command with linked node_modules runs without the pnpm dependency check, any other command keeps it', async () => {
  const root = fixture({
    'src/env.mjs':
      'const on = true;\nconsole.log(`check=${process.env.pnpm_config_verify_deps_before_run}`);\nif (!on) process.exit(1);\n',
  });
  const { pnpm_config_verify_deps_before_run: inherited } = process.env;
  delete process.env.pnpm_config_verify_deps_before_run;
  try {
    const spec = (expected) => ({
      command: [process.execPath, 'src/env.mjs'],
      mutations: [
        {
          id: 'env',
          file: 'src/env.mjs',
          find: 'on = true',
          replace: 'on = false',
          expect: [`check=${expected}\\n`],
        },
      ],
    });
    assert.deepEqual(statuses((await run(root, spec('false'), ['--link-node-modules'])).out), {
      env: 'killed',
    });
    assert.deepEqual(statuses((await run(root, spec('undefined'))).out), { env: 'killed' });
  } finally {
    if (inherited !== undefined) process.env.pnpm_config_verify_deps_before_run = inherited;
  }
});

test('a character that two writes split is read whole', async () => {
  const root = fixture({
    'src/split.mjs': `const bytes = Buffer.from('결함');
const on = true;
process.stdout.write(bytes.subarray(0, 4));
setTimeout(() => {
  process.stdout.write(bytes.subarray(4));
  process.exitCode = on ? 0 : 1;
}, 300);
`,
  });
  const { out } = await run(root, {
    command: [process.execPath, 'src/split.mjs'],
    mutations: [
      {
        id: 'split',
        file: 'src/split.mjs',
        find: 'on = true',
        replace: 'on = false',
        expect: ['결함'],
      },
    ],
  });
  assert.deepEqual(statuses(out), { split: 'killed' });
});

for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
]) {
  test(`an interrupt (${signal}) stops the command and removes the copy`, async () => {
    const root = fixture();
    const before = state(root);
    const directory = mkdtempSync(resolve(tmpdir(), 'mutation-signal-'));
    temporary.push(directory);
    const pidFile = resolve(directory, 'pid');
    const specPath = resolve(directory, 'spec.json');
    writeFileSync(
      specPath,
      JSON.stringify({
        command: [
          process.execPath,
          '-e',
          "require('node:fs').writeFileSync(process.env.HARNESS_PID_FILE, String(process.pid)); setInterval(() => {}, 1000);",
        ],
        timeoutSeconds: 60,
        mutations: [{ id: 'm', file: 'src/sum.mjs', find: 'a + b', replace: 'a - b' }],
      }),
    );
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const harness = spawn(process.execPath, [tool, '--spec', specPath], {
      cwd: root,
      env: { ...env, HARNESS_PID_FILE: pidFile },
      stdio: 'ignore',
    });
    const exited = new Promise((done) =>
      harness.on('exit', (code, signal) => done({ code, signal })),
    );
    while (!existsSync(pidFile) || !readFileSync(pidFile, 'utf8')) await delay(50);
    const pid = Number(readFileSync(pidFile, 'utf8'));
    // The copy the harness made, so this test can clean up after itself even when the harness under test is broken.
    const copies = git(root, 'worktree', 'list', '--porcelain')
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
      .map((line) => line.slice('worktree '.length))
      .slice(1);
    try {
      harness.kill(signal);
      assert.deepEqual(await exited, { code, signal: null });
      await delay(200);
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      assert.deepEqual(state(root), before);
    } finally {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
      copies.forEach((copy) => rmSync(dirname(copy), { recursive: true, force: true }));
    }
  });
}

test('input errors exit 2 instead of passing', async () => {
  const root = fixture();
  const mutation = { id: 'm', file: 'src/sum.mjs', find: 'a + b', replace: 'a - b' };
  for (const [spec, flags] of [
    [{ command: NODE_TEST, mutations: [] }, []],
    [{ command: [], mutations: [mutation] }, []],
    [{ command: NODE_TEST, mutations: [mutation, mutation] }, []],
    [{ command: NODE_TEST, mutations: [{ ...mutation, find: '' }] }, []],
    [{ command: NODE_TEST, mutations: [{ ...mutation, occurrence: 0 }] }, []],
    [{ command: NODE_TEST, mutations: [{ ...mutation, expect: ['('] }] }, []],
    [{ command: NODE_TEST, timeoutSeconds: 0, mutations: [mutation] }, []],
    [{ command: NODE_TEST, mutations: [mutation], extra: true }, []],
    [{ command: NODE_TEST, mutations: [{ ...mutation, file: '/tmp/x.mjs' }] }, []],
    [{ command: NODE_TEST, mutations: [{ ...mutation, file: '../x.mjs' }] }, []],
    [{ command: NODE_TEST, mutations: [{ ...mutation, file: 'src/../../x.mjs' }] }, []],
    ...[
      'packages/shared/x.mjs',
      './packages/shared/x.mjs',
      'src/../packages/x.mjs',
      'Packages/x.mjs',
    ].map((file) => [
      { command: NODE_TEST, mutations: [{ ...mutation, file }] },
      ['--link-node-modules'],
    ]),
    [{ command: NODE_TEST, mutations: [mutation] }, ['--bogus']],
  ]) {
    const { code, err } = await run(root, spec, flags);
    assert.equal(code, 2, JSON.stringify(spec));
    assert.ok(err.length > 0, JSON.stringify(spec));
  }
  const out = [];
  const err = [];
  assert.equal(
    await main([], { cwd: root, log: (l) => out.push(l), error: (l) => err.push(l) }),
    2,
  );
  writeFileSync(resolve(root, 'bad.json'), '{');
  assert.equal(
    await main(['--spec', 'bad.json'], {
      cwd: root,
      log: (l) => out.push(l),
      error: (l) => err.push(l),
    }),
    2,
  );
});
