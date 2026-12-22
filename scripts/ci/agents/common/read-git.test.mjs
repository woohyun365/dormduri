import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import {
  fixture as claudeFixture,
  writeRole,
} from '../claude/fixtures/claude-native-session-fixture.mjs';
import { SESSION, sensorRepo, stubCommand } from './fixtures/edit-sensors-repo.mjs';

// Reads of the working tree (git status and git diff against a commit) run on a copy of the index, so a read never
// rewrites the index another session is using (#1399). The module is loaded in each test so a missing module fails each
// test with its RED name.
async function load(red) {
  try {
    return await import('../../../agents/common/read-git.mjs');
  } catch {
    return assert.fail(`${red}: scripts/agents/common/read-git.mjs is not there`);
  }
}
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const git = (root, ...args) =>
  execFileSync(
    'git',
    ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args],
    { encoding: 'utf8' },
  ).trim();
function temporary(t, prefix) {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
function put(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
function repo(t) {
  const root = temporary(t, 'read-git-');
  git(root, 'init', '-q');
  put(root, 'lib.mjs', 'export const base = 1;\n');
  put(root, 'touched.txt', 'same content\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  return { root, base: git(root, 'rev-parse', 'HEAD') };
}
// A tracked file whose content is the committed one but whose cached stat is not: git status and git diff refresh the
// index for it, and write the refreshed index back when they may.
const touch = (root, path) => utimesSync(join(root, path), 1_600_000_000, 1_600_000_000);
const indexState = (root) => {
  const index = join(root, '.git/index');
  return {
    bytes: readFileSync(index).toString('base64'),
    mtimeNs: statSync(index, { bigint: true }).mtimeNs,
    lock: existsSync(`${index}.lock`),
  };
};

// A git shim first on PATH: each call's optional locks and index variables and its arguments, then the real git.
function watchGit(t) {
  const dir = temporary(t, 'read-git-shim-');
  const log = join(dir, 'calls.log');
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  writeFileSync(
    join(dir, 'git'),
    `#!/bin/sh\n{ printf '%s\\t%s' "\${GIT_OPTIONAL_LOCKS-unset}" "\${GIT_INDEX_FILE-unset}"; printf '\\t%s' "$@"; echo; } >> "${log}"\nexec "${real}" "$@"\n`,
    { mode: 0o755 },
  );
  const { PATH, GIT_INDEX_FILE, GIT_OPTIONAL_LOCKS } = process.env;
  const stop = () => {
    for (const [name, value] of Object.entries({ PATH, GIT_INDEX_FILE, GIT_OPTIONAL_LOCKS }))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  };
  delete process.env.GIT_INDEX_FILE;
  delete process.env.GIT_OPTIONAL_LOCKS;
  process.env.PATH = `${dir}:${PATH}`;
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => line.split('\t'))
          .map(([locks, index, ...args]) => ({ locks, index, args: command(args) }))
      : [];
  return { calls, stop };
}
// A call's arguments from its subcommand on, without the global options before it.
function command(args) {
  let start = 0;
  while (args[start]?.startsWith('-')) start += ['-C', '-c'].includes(args[start]) ? 2 : 1;
  return args.slice(start);
}
// A diff of two commits reads objects only.
const readsWorktree = ({ args: [name, ...rest] }) =>
  name === 'status' ||
  (name === 'diff' &&
    rest.filter((argument) => /^(?:HEAD|[0-9a-f]{40})$/u.test(argument)).length < 2);
// The Claude preflight reads the working tree on one index made from the HEAD tree; every other read has its own copy.
const PREFLIGHT_INDEX = 'claude-preflight-index-';
// The worktree reads that ran while `read` did (`moved` picks them), after checking that each read its own index copy
// outside the repository without optional locks and that the real index stayed as it was.
async function readsOf(t, root, read, moved = () => true) {
  const { calls, stop } = watchGit(t);
  const before = indexState(root);
  try {
    await read();
  } finally {
    stop();
  }
  const after = indexState(root);
  const reads = calls().filter((call) => readsWorktree(call) && moved(call));
  const problems = reads.flatMap(({ locks, index, args }, position) => [
    ...(index === 'unset' || resolve(root, index).startsWith(`${root}/`)
      ? [`${args.join(' ')}: GIT_INDEX_FILE ${index}`]
      : []),
    ...(locks === '0' ? [] : [`${args.join(' ')}: GIT_OPTIONAL_LOCKS ${locks}`]),
    ...(index.includes(PREFLIGHT_INDEX) ||
    reads.findIndex((other) => other.index === index) === position
      ? []
      : [`${args.join(' ')}: shares its index with an earlier read`]),
    ...(existsSync(index) ? [`${args.join(' ')}: the copy ${index} is left`] : []),
  ]);
  if (after.bytes !== before.bytes) problems.push('the real index bytes changed');
  if (after.mtimeNs !== before.mtimeNs) problems.push('the real index mtime changed');
  if (after.lock) problems.push('index.lock is left');
  assert.deepEqual(problems, [], 'R8a-1: a worktree read used the real index');
  return reads;
}
const shapes = (reads) => reads.map(({ args }) => args.slice(0, 2).join(' ')).sort();

test('without a copy the read of a touched file rewrites the index (R8a-1 control)', (t) => {
  const { root } = repo(t);
  touch(root, 'touched.txt');
  const before = indexState(root);
  assert.equal(git(root, 'diff', '--name-only', 'HEAD'), '');
  assert.notEqual(indexState(root).bytes, before.bytes);
});

test('evidence-selector changesSince leaves the real index as it is (R8a-1)', async (t) => {
  const { changesSince } = await import('../../../agents/common/evidence-selector.mjs');
  const { root, base } = repo(t);
  put(root, 'lib.mjs', 'export const base = 2;\n');
  touch(root, 'touched.txt');
  let changes;
  const reads = await readsOf(t, root, () => {
    changes = changesSince(root, base);
  });
  assert.deepEqual(changes, [{ status: 'M', path: 'lib.mjs' }]);
  assert.deepEqual(shapes(reads), ['diff --name-status']);
});

test('evidence-summary changedLines leaves the real index as it is (R8a-1)', async (t) => {
  const { changedLines } = await import('../../../agents/common/evidence-summary.mjs');
  const { root, base } = repo(t);
  put(root, 'lib.mjs', 'export const base = 2;\n');
  touch(root, 'touched.txt');
  let lines;
  const reads = await readsOf(t, root, () => {
    lines = [...changedLines(root, base)];
  });
  assert.deepEqual(lines, [['lib.mjs', [1]]]);
  assert.deepEqual(shapes(reads), ['diff -U0']);
});

test('the mutation harness copy leaves the real index as it is and carries the change (R8a-1)', async (t) => {
  const { main } = await import('../../../agents/common/mutation-harness.mjs');
  const { root } = repo(t);
  put(root, 'lib.mjs', 'export const base = 2;\n');
  touch(root, 'touched.txt');
  const spec = join(temporary(t, 'read-git-spec-'), 'spec.json');
  const check =
    "process.exit(/base = 2;/.test(require('fs').readFileSync('lib.mjs','utf8')) ? 0 : 1)";
  writeFileSync(
    spec,
    JSON.stringify({
      command: [process.execPath, '-e', check],
      mutations: [{ id: 'value', file: 'lib.mjs', find: '2', replace: '3' }],
    }),
  );
  const output = [];
  const reads = await readsOf(t, root, async () => {
    const print = (line) => output.push(line);
    assert.equal(
      await main(['--spec', spec], { cwd: root, log: print, error: print }),
      0,
      output.join('\n'),
    );
  });
  assert.deepEqual(shapes(reads), ['diff HEAD']);
});

test('branch readiness diffs leave the real index as it is (R8a-1)', async (t) => {
  const { collectBranchEvidence } = await import('../../../git/branch-readiness.mjs');
  const { root, base } = repo(t);
  put(root, 'lib.mjs', 'export const base = 2;\n');
  touch(root, 'touched.txt');
  let evidence;
  // Its status call is not a moved read: git status writes the index only under an optional lock, which it does not take.
  const reads = await readsOf(
    t,
    root,
    () => {
      evidence = collectBranchEvidence({ base, cwd: root, declaration: { doNotTouch: [] } });
    },
    ({ args }) => args[0] === 'diff',
  );
  assert.deepEqual(evidence.changedPaths, ['lib.mjs']);
  assert.deepEqual([evidence.stats.additions, evidence.stats.deletions], [1, 1]);
  assert.deepEqual(shapes(reads), ['diff --name-only', 'diff --numstat']);
});

test('the edit sensor baseline and end check leave the real index as it is (R8a-1)', async (t) => {
  const sensors = await import('../../../agents/common/edit-sensors.mjs');
  const r = sensorRepo(t, {
    workspaces: [{ dir: 'apps/web', tsconfig: 'tsconfig.json', prerequisites: [] }],
  });
  const context = { root: r.root, sessionId: SESSION, host: 'claude', env: {} };
  touch(r.root, r.files.doc);
  const baseline = await readsOf(t, r.root, () =>
    assert.equal(sensors.recordParentBaseline(context).result, 'recorded'),
  );
  assert.deepEqual(shapes(baseline), ['diff --name-status']);
  r.remove(r.files.oldTest);
  let end;
  const ended = await readsOf(t, r.root, () => {
    end = sensors.beforeEnd({ ...context, agent: 'parent', stopHookActive: false });
  });
  assert.deepEqual(
    end.records.map(({ sensor, result, file }) => [sensor, result, file]),
    [['sensor.test-change', 'warning', r.files.oldTest]],
  );
  assert.deepEqual(shapes(ended), ['diff --name-status']);
});

test('the Claude preflight leaves the real index as it is (R8a-1)', async (t) => {
  const { runClaudePreflight } = await import('../../../agents/claude/session-preflight.mjs');
  const { root } = repo(t);
  touch(root, 'touched.txt');
  let baseline;
  const reads = await readsOf(t, root, () => {
    ({ baseline } = runClaudePreflight({ root, mode: 'fresh' }));
  });
  assert.equal(baseline.clean, true);
  assert.deepEqual(shapes(reads), ['diff --no-ext-diff', 'status --porcelain=v1']);
});

test('a native review build leaves the real index as it is (R8a-1)', async (t) => {
  const { buildClaudeNativeReview } = await import('../../../agents/claude/native-task-helper.mjs');
  const root = realpathSync(claudeFixture(t).root);
  writeFileSync(join(root, '.git/info/exclude'), '.artifacts/\n');
  writeRole(root, 'knu_reviewer', 'Read, Grep, Glob', 'Review only.');
  const doc = 'docs/evidence/rows.md';
  put(root, doc, '# Rows\n\nThe old run read 5150 rows.\n');
  put(root, 'reference.md', '# Background\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'documents');
  const basis = git(root, 'rev-parse', 'HEAD');
  put(root, doc, '# Rows\n\nThe new run read 6262 rows.\n');
  const log = '.artifacts/runs/rows.log';
  put(root, log, 'rows 4343\n');
  touch(root, 'reference.md');
  const parentSubject = {
    request: 'docs/evidence 문서를 고쳐줘.',
    owner: 'parent',
    acceptance: ['evidence updated'],
    paths: [doc],
    referencePaths: ['reference.md'],
  };
  let review;
  const reads = await readsOf(t, root, () => {
    const { snapshotDigest } = buildClaudeNativeReview({ parentSubject }, { root });
    review = buildClaudeNativeReview(
      {
        parentSubject,
        runnerEvidence: {
          runner: 'lead-runner',
          records: [
            {
              command: 'node scripts/rows.mjs',
              exit: 0,
              environment: 'repository root',
              observedResult: 'ran',
              sourceDigest: snapshotDigest,
              outputPaths: [log],
            },
          ],
        },
        selectionBasisRef: basis,
        reviewerModel: 'claude-opus-4-6',
        reviewRound: 1,
        sessionId: randomUUID(),
      },
      { root },
    );
  });
  assert.ok(
    review.warnings.some((warning) =>
      /^evidence-claim-source-missing: numbers 6262 /u.test(warning),
    ),
    JSON.stringify(review.warnings),
  );
  const ran = reads.map(({ args }) => args.join(' '));
  for (const read of [
    'status --porcelain=v1 -z --untracked-files=all -- :(literal)reference.md',
    `diff --name-only -z ${basis} -- :(literal)${doc}`,
    `diff -U0 ${basis} -- :(literal)${doc}`,
    'diff --name-only -z HEAD',
  ])
    assert.ok(ran.includes(read), `${read} did not run:\n${ran.join('\n')}`);
});

// A racy file: changed to the same size in the second the index was written. Its cached stat still matches, so only the
// index's own mtime tells git to read the content. ctime is left out so that the case does not depend on the clock.
function racyRepo(t) {
  const { root, base } = repo(t);
  git(root, 'config', 'core.trustctime', 'false');
  const second = 1_700_000_000;
  put(root, 'racy.txt', 'old\n');
  utimesSync(join(root, 'racy.txt'), second, second);
  git(root, 'add', 'racy.txt');
  git(root, 'commit', '-qm', 'racy');
  put(root, 'racy.txt', 'new\n');
  utimesSync(join(root, 'racy.txt'), second, second);
  utimesSync(join(root, '.git/index'), second, second);
  return { root, base };
}
const RACY_READS = [
  [['status', '--porcelain=v1', '-z'], ' M racy.txt\0'],
  [['diff', '--name-only', '-z', 'HEAD'], 'racy.txt\0'],
  [['diff', '--name-status', '-z', 'HEAD'], 'M\0racy.txt\0'],
  [['diff', '-U0', 'HEAD'], /^-old\n\+new$/mu],
  [['diff', '--numstat', 'HEAD'], '1\t1\tracy.txt\n'],
  [['diff', 'HEAD', '--binary'], /^diff --git a\/racy\.txt b\/racy\.txt$/mu],
];

test('every worktree read form shows a file changed in the second the index was written (R8a-2)', async (t) => {
  const { readGit, readGitOutput } = await load('R8a-2');
  const { root } = racyRepo(t);
  // Control: a copy with a new mtime loses the change, so the fixture is racy.
  const fresh = join(temporary(t, 'read-git-fresh-'), 'index');
  copyFileSync(join(root, '.git/index'), fresh);
  assert.equal(
    execFileSync('git', ['-C', root, 'diff', '--name-only', 'HEAD'], {
      encoding: 'utf8',
      env: { ...process.env, GIT_INDEX_FILE: fresh },
    }),
    '',
  );
  const before = indexState(root);
  for (const [args, expected] of RACY_READS) {
    const run = readGit(root, args, { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    if (typeof expected === 'string') assert.equal(run.stdout, expected, args.join(' '));
    else assert.match(run.stdout, expected, args.join(' '));
    assert.equal(readGitOutput(root, args, { encoding: 'utf8' }), run.stdout);
  }
  assert.deepEqual(indexState(root), before);
});

// The helper leaves nothing in the temporary directory, whatever the read did.
function ownTemporary(t) {
  const { TMPDIR } = process.env;
  const dir = temporary(t, 'read-git-tmp-');
  t.after(() => {
    if (TMPDIR === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = TMPDIR;
  });
  process.env.TMPDIR = dir;
  return () => readdirSync(dir);
}

test('a read starts no configured fsmonitor (R8a-2)', async (t) => {
  const { readGit } = await load('R8a-2');
  const { root } = repo(t);
  const dir = temporary(t, 'read-git-monitor-');
  const marker = join(dir, 'ran');
  writeFileSync(join(dir, 'monitor'), `#!/bin/sh\necho ran >> "${marker}"\nexit 1\n`, {
    mode: 0o755,
  });
  git(root, 'config', 'core.fsmonitor', join(dir, 'monitor'));
  put(root, 'lib.mjs', 'export const base = 2;\n');
  const run = readGit(root, ['diff', '--name-only', 'HEAD'], { encoding: 'utf8' });
  assert.equal(run.stdout, 'lib.mjs\n');
  assert.equal(existsSync(marker), false);
  // Control: git itself starts it.
  git(root, 'status');
  assert.equal(existsSync(marker), true);
});

test('each read copies the index it finds then and removes the copy (R8a-2)', async (t) => {
  const { readGit } = await load('R8a-2');
  const { root } = repo(t);
  const left = ownTemporary(t);
  const status = () => readGit(root, ['status', '--porcelain=v1'], { encoding: 'utf8' }).stdout;
  assert.equal(status(), '');
  put(root, 'new.txt', 'new\n');
  git(root, 'add', 'new.txt');
  assert.equal(status(), 'A  new.txt\n');
  git(root, 'rm', '-q', '--cached', 'new.txt');
  assert.equal(status(), '?? new.txt\n');
  assert.deepEqual(left(), []);
});

test('a read works below the root, on the index GIT_INDEX_FILE names and without an index (R8a-2)', async (t) => {
  const { readGit } = await load('R8a-2');
  const { root } = repo(t);
  put(root, 'below/file.txt', 'below\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'below');
  put(root, 'below/file.txt', 'changed\n');
  const names = (cwd, options = {}) =>
    readGit(cwd, ['diff', '--name-only', 'HEAD'], { encoding: 'utf8', ...options }).stdout;
  assert.equal(names(join(root, 'below')), 'below/file.txt\n');
  // The index a caller names (a hook environment) stays the one that is read. Its path is relative to the root.
  copyFileSync(join(root, '.git/index'), join(root, '.git/other'));
  rmSync(join(root, 'lib.mjs'));
  git(root, 'rm', '-q', '--cached', 'lib.mjs');
  put(root, 'lib.mjs', 'export const base = 1;\n');
  assert.equal(names(root), 'below/file.txt\nlib.mjs\n');
  const env = { ...process.env, GIT_INDEX_FILE: '.git/other' };
  assert.equal(names(root, { env }), 'below/file.txt\n');
  assert.equal(names(join(root, 'below'), { env }), 'below/file.txt\n');
  // A repository without an index yet.
  const empty = temporary(t, 'read-git-empty-');
  git(empty, 'init', '-q');
  put(empty, 'first.txt', 'first\n');
  const run = readGit(empty, ['status', '--porcelain=v1'], { encoding: 'utf8' });
  assert.deepEqual([run.status, run.stdout], [0, '?? first.txt\n']);
  assert.equal(existsSync(join(empty, '.git/index')), false);
});

test('a read that fails returns the failure, or throws it with its stderr, and leaves no copy (R8a-2)', async (t) => {
  const { readGit, readGitOutput } = await load('R8a-2');
  const { root } = repo(t);
  const outside = temporary(t, 'read-git-outside-');
  const left = ownTemporary(t);
  const args = ['diff', '--name-only', 'no-such-commit', '--'];
  const env = { ...process.env, LC_ALL: 'C' };
  for (const [cwd, reason] of [
    [root, /bad revision 'no-such-commit'/u],
    [outside, /not a git repository/u],
  ]) {
    const run = readGit(cwd, args, { encoding: 'utf8', env });
    assert.equal(run.status, 128);
    assert.match(run.stderr, reason);
    assert.throws(
      () => readGitOutput(cwd, args, { env }),
      (error) => {
        assert.equal(error.status, 128);
        assert.equal(String(error.stderr), run.stderr);
        assert.equal(error.message, `Command failed: git ${args.join(' ')}\n${run.stderr}`);
        return true;
      },
    );
  }
  assert.deepEqual(left(), []);
  // Output past the buffer limit is no output.
  assert.throws(() => readGitOutput(root, ['diff', '--stat', EMPTY_TREE], { maxBuffer: 1 }), {
    code: 'ENOBUFS',
  });
  // Without a place for the copy there is no read.
  process.env.TMPDIR = join(outside, 'missing');
  const unread = readGit(root, ['status'], { encoding: 'utf8' });
  assert.deepEqual([unread.status, unread.error?.code, unread.stdout], [null, 'ENOENT', '']);
  assert.match(unread.stderr, /ENOENT/u);
  assert.throws(() => readGitOutput(root, ['status']), { code: 'ENOENT', status: null });
});

test('the time limit covers finding the index and the read together (R8a-2)', async (t) => {
  const { readGit, readGitOutput } = await load('R8a-2');
  const { root } = repo(t);
  const [whole, half] = [4, 2].map((sleepSeconds) =>
    stubCommand(t, 'git', { sleepSeconds, stdout: join(root, '.git/index') }),
  );
  const calm = temporary(t, 'read-git-calm-');
  writeFileSync(
    join(calm, 'git'),
    `#!/bin/sh\ncase "$*" in *rev-parse*) printf '%s' '${join(root, '.git/index')}'; exit 0;; esac\ntrap 'exit 0' TERM\nprintf partial\nsleep 5 >/dev/null 2>&1 &\nwait\n`,
    { mode: 0o755 },
  );
  const left = ownTemporary(t);
  // Finding the index already takes the whole limit: the read itself never starts.
  const first = readGit(root, ['status'], {
    env: { ...process.env, PATH: whole.path },
    timeout: 1500,
  });
  assert.equal(first.error?.code, 'ETIMEDOUT');
  assert.equal(whole.calls().length, 1);
  // Each call alone is inside the limit, both together are not.
  const options = { env: { ...process.env, PATH: half.path }, timeout: 3500 };
  assert.throws(() => readGitOutput(root, ['status'], options), { code: 'ETIMEDOUT' });
  assert.equal(half.calls().length, 2);
  // A read stopped at its limit is no output, even when git then ends with 0.
  const stopped = { env: { ...process.env, PATH: `${calm}:${process.env.PATH}` }, timeout: 2000 };
  const partial = readGit(root, ['status'], { ...stopped, encoding: 'utf8' });
  assert.deepEqual([partial.status, partial.stdout], [0, 'partial']);
  assert.throws(() => readGitOutput(root, ['status'], stopped), { code: 'ETIMEDOUT', status: 0 });
  // A limit that has already passed is not a read without a limit.
  assert.equal(readGit(root, ['status'], { ...options, timeout: 0 }).error?.code, 'ETIMEDOUT');
  assert.deepEqual(left(), []);
});
