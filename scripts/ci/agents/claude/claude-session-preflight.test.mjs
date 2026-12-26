import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  runClaudePreflight,
  withClaudeHookDeadline,
} from '../../../agents/claude/session-preflight.mjs';

const cli = new URL('../../../agents/claude/session-preflight.mjs', import.meta.url).pathname;
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'claude-preflight-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q', '-b', 'fixture');
  writeFileSync(join(root, '.gitignore'), '.plans/\n');
  writeFileSync(join(root, 'source.txt'), 'baseline\n');
  git('add', '.');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=fixture@example.invalid',
    'commit',
    '-qm',
    'fixture',
  );
  return { root, git };
}
// The worktree status against HEAD whatever the user staged: Git status over a fresh index read
// from the HEAD tree, the view the snapshot digest takes.
function headIndexStatus(root, encoding = 'utf8') {
  const dir = mkdtempSync(join(tmpdir(), 'head-index-'));
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, 'index') };
    execFileSync('git', ['read-tree', 'HEAD'], { cwd: root, env });
    return execFileSync('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], {
      cwd: root,
      env,
      encoding,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const indexDigest = (root) =>
  createHash('sha256')
    .update(readFileSync(join(root, '.git/index')))
    .digest('hex');
test('preflight reads actual raw Git baseline, never model/runtime evidence', (t) => {
  const { root, git } = fixture(t);
  const output = runClaudePreflight({ root, mode: 'fresh' });
  assert.equal(output.host, 'claude-code');
  assert.equal(output.baseline.head, git('rev-parse', 'HEAD').trim());
  assert.equal(output.baseline.branch, 'fixture');
  assert.equal(output.baseline.rawStatus, '');
  assert.equal(output.baseline.clean, true);
  assert.match(output.baseline.diffHash, /^[a-f0-9]{64}$/);
  assert.equal(output.plan, null);
  assert.equal(output.dispatchAuthorized, false);
  assert.equal(output.runtimeQualified, false);
  assert.equal(output.native.status, 'not-ready');
  assert.equal(output.identityEvidence, 'local-git-diagnostic-only');
});
test('raw porcelain preserves spaces, newlines and quotes and reads the worktree against HEAD', (t) => {
  const { root, git } = fixture(t);
  const original = runClaudePreflight({ root }).baseline.diffHash;
  git('mv', 'source.txt', 'new "name\nfile.txt');
  writeFileSync(join(root, 'new "name\nfile.txt'), 'changed\n');
  const output = runClaudePreflight({ root });
  // The staged rename is not part of the view: the status is the one over the HEAD tree.
  assert.equal(output.baseline.rawStatus, headIndexStatus(root));
  assert.notEqual(
    output.baseline.rawStatus,
    git('status', '--porcelain=v1', '-z', '--untracked-files=all'),
  );
  assert.equal(output.baseline.clean, false);
  assert.notEqual(output.baseline.diffHash, original);
  writeFileSync(join(root, 'untracked\n file.txt'), 'untracked content');
  const untracked = runClaudePreflight({ root });
  assert.equal(untracked.baseline.clean, false);
  assert.match(untracked.baseline.diffHash, /^[a-f0-9]{64}$/);
  assert.ok(untracked.snapshot);
  assert.deepEqual(untracked.diagnostics, []);
  // Against HEAD the renamed file is new as well, so both new names carry a content digest.
  assert.equal(untracked.baseline.untrackedInputDigests.length, 2);
  writeFileSync(join(root, 'untracked\n file.txt'), 'different content');
  const changed = runClaudePreflight({ root });
  assert.notEqual(changed.baseline.diffHash, untracked.baseline.diffHash);
  assert.notDeepEqual(
    changed.baseline.untrackedInputDigests,
    untracked.baseline.untrackedInputDigests,
  );
});
// A slot checkout stands on a detached HEAD (OSS-RL 3.11 goal 3): the baseline is its commit, and the branch is null.
test('a detached HEAD is a baseline without a branch, and a plan resume still needs one (R10-3)', (t) => {
  const { root, git } = fixture(t);
  mkdirSync(join(root, '.plans'));
  writeFileSync(
    join(root, '.plans/selected.md'),
    '# Selected\n\n- Plan ID: selected\n- Status: active\n\n## 1. Body\n\ntext\n',
  );
  const attached = runClaudePreflight({ root });
  git('checkout', '-q', '--detach');
  const output = runClaudePreflight({ root });
  assert.deepEqual(output.diagnostics, []);
  assert.equal(output.baseline.branch, null);
  assert.equal(output.baseline.head, attached.baseline.head);
  assert.equal(output.baseline.clean, true);
  assert.deepEqual(output.snapshot, { ...attached.snapshot, branch: null });
  for (const checkpointSnapshot of [attached.snapshot, output.snapshot]) {
    const { continuation } = runClaudePreflight({
      root,
      mode: 'resume',
      planPath: '.plans/selected.md',
      continuation: { expectedPlanId: 'selected', checkpointSnapshot },
    });
    assert.equal(continuation.decision, 'needs-review');
    assert.ok(continuation.reasons.includes('snapshot-unknown'), continuation.reasons.join());
  }
});
test('a HEAD without a commit stays an invalid baseline (R10-3 control)', (t) => {
  const { root, git } = fixture(t);
  git('symbolic-ref', 'HEAD', 'refs/heads/unborn');
  const output = runClaudePreflight({ root });
  assert.ok(output.diagnostics.includes('git-baseline-invalid'), output.diagnostics.join());
  assert.equal(output.snapshot, null);
});
test('fresh never scans plans; resume consumes explicit common plan reader and actual snapshot', (t) => {
  const { root } = fixture(t);
  mkdirSync(join(root, '.plans'));
  writeFileSync(join(root, '.plans/broken.md'), '- Plan ID: invalid ID\n');
  assert.deepEqual(runClaudePreflight({ root }).diagnostics, []);
  rmSync(join(root, '.plans/broken.md'));
  writeFileSync(join(root, '.plans/selected.md'), '- Plan ID: selected\n- Status: active\n');
  const checkpointSnapshot = runClaudePreflight({ root }).snapshot;
  const input = {
    root,
    mode: 'resume',
    planPath: '.plans/selected.md',
    continuation: { expectedPlanId: 'selected', checkpointSnapshot },
  };
  assert.equal(runClaudePreflight(input).continuation.decision, 'candidate');
  writeFileSync(join(root, 'source.txt'), 'new source\n');
  assert.ok(runClaudePreflight(input).continuation.reasons.includes('source-changed'));
  writeFileSync(join(root, '.plans/selected.md'), '- Plan ID: selected\n- Status: cancelled\n');
  assert.ok(runClaudePreflight(input).continuation.reasons.includes('active-plan-required'));
  assert.throws(() => runClaudePreflight({ ...input, mode: 'fresh' }), /resume/);
  assert.throws(
    () =>
      runClaudePreflight({
        ...input,
        continuation: { ...input.continuation, currentSnapshot: checkpointSnapshot },
      }),
    /continuation/,
  );
});
test('missing, malformed, duplicate and unsafe selected plans cannot continue', (t) => {
  const { root } = fixture(t);
  mkdirSync(join(root, '.plans'));
  const checkpointSnapshot = runClaudePreflight({ root }).snapshot;
  const input = {
    root,
    mode: 'resume',
    planPath: '.plans/selected.md',
    continuation: { expectedPlanId: 'selected', checkpointSnapshot },
  };
  assert.equal(runClaudePreflight(input).continuation.decision, 'needs-review');
  writeFileSync(join(root, input.planPath), '- Plan ID: selected\n- Status: nonsense\n');
  assert.equal(runClaudePreflight(input).continuation.decision, 'needs-review');
  writeFileSync(join(root, input.planPath), '- Plan ID: selected\n- Status: active\n');
  writeFileSync(join(root, '.plans/duplicate.md'), '- Plan ID: selected\n- Status: active\n');
  assert.equal(runClaudePreflight(input).plan.state, 'ambiguous');
  rmSync(join(root, '.plans/duplicate.md'));
  rmSync(join(root, input.planPath));
  symlinkSync(join(root, 'source.txt'), join(root, input.planPath));
  assert.equal(runClaudePreflight(input).plan.state, 'unsafe');
  assert.equal(runClaudePreflight(input).continuation.decision, 'needs-review');
});
test('failed and bounded Git diagnostics are never represented as a clean checkout', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'claude-no-git-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const missing = runClaudePreflight({ root });
  assert.equal(missing.baseline.clean, null);
  assert.equal(missing.snapshot, null);
  assert.ok(missing.diagnostics.length > 0);
  const repo = fixture(t);
  writeFileSync(join(repo.root, 'source.txt'), 'x'.repeat(2 * 1024 * 1024));
  const large = runClaudePreflight({ root: repo.root });
  assert.equal(large.baseline.clean, null);
  assert.equal(large.snapshot, null);
  assert.ok(large.diagnostics.includes('git-diff-unavailable'));
});
test('actual CLI supports fresh/resume, rejects ambiguity and reports diagnostics nonzero', (t) => {
  const { root } = fixture(t);
  for (const mode of ['fresh', 'resume']) {
    const result = spawnSync(process.execPath, [cli, '--json', '--mode', mode], {
      cwd: root,
      encoding: 'utf8',
      timeout: 10000,
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).mode, mode);
  }
  for (const args of [
    ['--mode', 'auto'],
    ['--mode', 'fresh', '--mode', 'resume'],
    ['--plan', '.plans/x.md'],
  ]) {
    assert.equal(
      spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' }).status,
      1,
    );
  }
  const noGit = mkdtempSync(join(tmpdir(), 'claude-cli-no-git-'));
  t.after(() => rmSync(noGit, { recursive: true, force: true }));
  const failed = spawnSync(process.execPath, [cli, '--json'], { cwd: noGit, encoding: 'utf8' });
  assert.equal(failed.status, 1);
  assert.equal(JSON.parse(failed.stdout).baseline.clean, null);
});
test('base64 raw status preserves path bytes and digest uses exact bounded Git bytes', (t) => {
  const { root, git } = fixture(t);
  const filename = join(root, '한글😀-file');
  writeFileSync(filename, 'odd path\n');
  git('add', '.');
  const expected = headIndexStatus(root, 'buffer');
  const output = runClaudePreflight({ root });
  assert.equal(output.baseline.rawStatusBase64, expected.toString('base64'));
  assert.equal(output.baseline.clean, false);
  assert.match(output.baseline.diffHash, /^[a-f0-9]{64}$/);
});
test('preflight CLI consumes bounded explicit checkpoint JSON', (t) => {
  const { root } = fixture(t);
  mkdirSync(join(root, '.plans'));
  writeFileSync(join(root, '.plans/selected.md'), '- Plan ID: selected\n- Status: active\n');
  const continuation = {
    expectedPlanId: 'selected',
    checkpointSnapshot: runClaudePreflight({ root }).snapshot,
  };
  const args = [
    cli,
    '--mode',
    'resume',
    '--plan',
    '.plans/selected.md',
    '--continuation',
    JSON.stringify(continuation),
  ];
  const p = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  assert.equal(JSON.parse(p.stdout).continuation.decision, 'candidate');
  for (const payload of ['{}', '{', ' '.repeat(4097)]) {
    assert.equal(
      spawnSync(process.execPath, [...args.slice(0, -1), payload], { cwd: root, encoding: 'utf8' })
        .status,
      1,
    );
  }
});
test('Git diagnostics do not invoke configured fsmonitor or external diff processes', (t) => {
  const { root, git } = fixture(t);
  const hook = join(root, '.git/process-probe.sh');
  const marker = join(root, '.git/unexpected-process');
  writeFileSync(hook, `#!/bin/sh\nprintf called >> '${marker}'\nexit 0\n`, { mode: 0o755 });
  git('config', 'core.fsmonitor', hook);
  git('config', 'diff.external', hook);
  writeFileSync(join(root, 'source.txt'), 'changed\n');
  const output = runClaudePreflight({ root });
  assert.equal(output.baseline.clean, false);
  assert.throws(() => readFileSync(marker), { code: 'ENOENT' });
});

test('package-runner separator after default --json reaches actual preflight', (t) => {
  const { root } = fixture(t);
  const result = spawnSync(process.execPath, [cli, '--json', '--', '--mode', 'fresh'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).mode, 'fresh');
  const repeated = spawnSync(process.execPath, [cli, '--json', '--', '--', '--mode', 'fresh'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.equal(repeated.status, 1);
});

// The snapshot binds the worktree and HEAD, never the user's stage: the digest is read through a
// temporary index from the HEAD tree, so staging (git add, git add -N) changes nothing.
test('fingerprint ignores the stage: the same worktree content gives one digest', (t) => {
  const { root, git } = fixture(t);
  mkdirSync(join(root, '.plans'));
  writeFileSync(join(root, '.plans/selected.md'), '- Plan ID: selected\n- Status: active\n');
  const clean = runClaudePreflight({ root });
  writeFileSync(join(root, 'source.txt'), 'staged A\n');
  git('add', 'source.txt');
  writeFileSync(join(root, 'source.txt'), 'baseline\n');
  const first = runClaudePreflight({ root });
  assert.equal(first.baseline.diffHash, clean.baseline.diffHash);
  assert.equal(first.baseline.clean, true);
  writeFileSync(join(root, 'source.txt'), 'staged B\n');
  git('add', 'source.txt');
  writeFileSync(join(root, 'source.txt'), 'baseline\n');
  assert.equal(runClaudePreflight({ root }).baseline.diffHash, clean.baseline.diffHash);
  assert.equal(
    runClaudePreflight({
      root,
      mode: 'resume',
      planPath: '.plans/selected.md',
      continuation: { expectedPlanId: 'selected', checkpointSnapshot: clean.snapshot },
    }).continuation.decision,
    'candidate',
  );
  // A new file gives one digest whether untracked, intent-to-add or staged; its content still counts.
  git('reset', '-q');
  writeFileSync(join(root, 'new.txt'), 'new file\n');
  const untracked = runClaudePreflight({ root }).baseline.diffHash;
  git('add', '-N', 'new.txt');
  assert.equal(runClaudePreflight({ root }).baseline.diffHash, untracked);
  git('add', 'new.txt');
  assert.equal(runClaudePreflight({ root }).baseline.diffHash, untracked);
  writeFileSync(join(root, 'new.txt'), 'other content\n');
  assert.notEqual(runClaudePreflight({ root }).baseline.diffHash, untracked);
  // A tracked edit staged or not is the same edit.
  git('reset', '-q');
  rmSync(join(root, 'new.txt'));
  writeFileSync(join(root, 'source.txt'), 'edited\n');
  const unstaged = runClaudePreflight({ root }).baseline.diffHash;
  git('add', 'source.txt');
  assert.equal(runClaudePreflight({ root }).baseline.diffHash, unstaged);
  assert.notEqual(unstaged, clean.baseline.diffHash);
});

test('preflight leaves the real index bytes unchanged and ignores an ambient GIT_INDEX_FILE', (t) => {
  const { root, git } = fixture(t);
  writeFileSync(join(root, 'source.txt'), 'staged\n');
  git('add', 'source.txt');
  writeFileSync(join(root, 'source.txt'), 'worktree\n');
  writeFileSync(join(root, 'intent.txt'), 'intent\n');
  git('add', '-N', 'intent.txt');
  writeFileSync(join(root, 'untracked.txt'), 'untracked\n');
  const before = indexDigest(root);
  const first = runClaudePreflight({ root });
  assert.deepEqual(first.diagnostics, []);
  assert.equal(indexDigest(root), before);
  // A hook or caller environment that names another index is not inherited.
  const ambient = process.env.GIT_INDEX_FILE;
  process.env.GIT_INDEX_FILE = join(root, '.git/missing-index');
  try {
    assert.equal(runClaudePreflight({ root }).baseline.diffHash, first.baseline.diffHash);
  } finally {
    if (ambient === undefined) delete process.env.GIT_INDEX_FILE;
    else process.env.GIT_INDEX_FILE = ambient;
  }
  assert.equal(indexDigest(root), before);
  assert.ok(!existsSync(join(root, '.git/missing-index')));
});

for (const filters of [['clean'], ['process'], ['clean', 'process']])
  test(`preflight disables ${filters.join('/')} filters before reading worktree state`, (t) => {
    const { root, git } = fixture(t);
    const hook = join(root, '.git/filter-probe.sh');
    const marker = join(root, '.git/filter-called');
    writeFileSync(hook, `#!/bin/sh\nprintf called >> '${marker}'\ncat\n`, { mode: 0o755 });
    writeFileSync(join(root, '.git/info/attributes'), 'source.txt filter=probe\n');
    for (const filter of filters) git('config', `filter.probe.${filter}`, hook);
    git('config', 'filter.probe.required', 'true');
    // Driver names are argv data, not shell syntax; unused drivers must also be neutralized.
    git('config', 'filter.unused;echo ignored.clean', hook);
    writeFileSync(join(root, 'source.txt'), 'changed source\n');
    const before = readFileSync(join(root, '.git/config'));
    const output = runClaudePreflight({ root });
    assert.throws(() => readFileSync(marker), { code: 'ENOENT' });
    assert.equal(output.baseline.clean, false);
    assert.match(output.baseline.diffHash, /^[a-f0-9]{64}$/);
    assert.deepEqual(readFileSync(join(root, '.git/config')), before);
  });

// A file changed to the same size in the second the index was written keeps its cached stat, so only the index's own
// mtime tells git to read its content. ctime is left out so that the case does not depend on the clock.
test('a file changed in the second the index was written is not clean (R8a-3)', (t) => {
  const { root, git } = fixture(t);
  git('config', 'core.trustctime', 'false');
  const second = 1_700_000_000;
  const source = join(root, 'source.txt');
  utimesSync(source, second, second);
  git('update-index', '--refresh');
  writeFileSync(source, 'modified\n');
  utimesSync(source, second, second);
  utimesSync(join(root, '.git/index'), second, second);
  const before = indexDigest(root);
  const { baseline, diagnostics } = runClaudePreflight({ root });
  assert.deepEqual(diagnostics, []);
  assert.equal(baseline.rawStatus, ' M source.txt\0', 'R8a-3: the change is missing');
  assert.equal(baseline.clean, false);
  assert.equal(indexDigest(root), before);
});
test('unrepresentable or excessive filter config fails before status/diff instead of running drivers', (t) => {
  for (const sections of [
    '[filter "unsafe=name"]\n clean = false\n',
    Array.from({ length: 65 }, (_, i) => `[filter "driver${i}"]\n clean = false\n`).join(''),
  ]) {
    const { root } = fixture(t);
    const path = join(root, '.git/config');
    writeFileSync(path, readFileSync(path, 'utf8') + '\n' + sections);
    const output = runClaudePreflight({ root });
    assert.equal(output.baseline.clean, null);
    assert.equal(output.baseline.rawStatus, null);
    assert.equal(output.snapshot, null);
    assert.ok(output.diagnostics.some((item) => item.startsWith('git-filter-config-')));
  }
});

test('gitlinks stop before worktree traversal into uninspected submodule configuration', (t) => {
  const { root, git } = fixture(t);
  git('update-index', '--add', '--cacheinfo', `160000,${git('rev-parse', 'HEAD').trim()},nested`);
  const result = runClaudePreflight({ root });
  assert.ok(result.diagnostics.includes('submodule-content-not-supported'));
  assert.equal(result.baseline.rawStatus, null);
  assert.equal(result.snapshot, null);
});

// Registry S176: a hook caller gives the preflight one deadline (epoch milliseconds) for all its git calls. Each call's
// timeout is the time left, so a call slower than the 5 second call limit finishes inside a longer deadline, and the
// preflight ends with the named `git-deadline-exceeded` diagnostic once the deadline passes. Without a deadline (the
// direct CLI) every call keeps its 5 second limit. A git shim first on PATH makes `git status` slow; its sleep does not
// hold the output pipes, so a killed call returns at once.
function slowStatusGit(t, seconds) {
  const dir = mkdtempSync(join(tmpdir(), 'claude-preflight-slow-git-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  writeFileSync(
    join(dir, 'git'),
    `#!/bin/sh\nfor arg in "$@"; do\n  if [ "$arg" = status ]; then sleep ${seconds} </dev/null >/dev/null 2>&1; break; fi\ndone\nexec "${real}" "$@"\n`,
    { mode: 0o755 },
  );
  return dir;
}
// The preflight of a child process with the shim first on PATH; `deadlineIn` counts from the child's start.
function slowPreflight(root, shim, deadlineIn) {
  const module = new URL('../../../agents/claude/session-preflight.mjs', import.meta.url).href;
  const script = `import { runClaudePreflight } from ${JSON.stringify(module)};
const [root, deadlineIn] = process.argv.slice(1);
const start = Date.now();
const deadline = deadlineIn === 'none' ? undefined : start + Number(deadlineIn);
const { diagnostics, baseline } = runClaudePreflight({ root, mode: 'fresh', deadline });
process.stdout.write(JSON.stringify({ diagnostics, clean: baseline.clean, ms: Date.now() - start }));`;
  return new Promise((done, failed) =>
    execFile(
      process.execPath,
      ['--input-type=module', '-e', script, root, String(deadlineIn)],
      { encoding: 'utf8', env: { ...process.env, PATH: `${shim}:${process.env.PATH}` } },
      (error, stdout, stderr) =>
        error ? failed(new Error(stderr || error.message)) : done(JSON.parse(stdout)),
    ),
  );
}
test('a preflight deadline that passes ends with git-deadline-exceeded (S176)', async (t) => {
  const { root } = fixture(t);
  const result = await slowPreflight(root, slowStatusGit(t, 3), 1000);
  assert.deepEqual(result.diagnostics, ['git-deadline-exceeded']);
  assert.equal(result.clean, null);
  assert.ok(result.ms < 2500, `S176: the preflight ended after ${result.ms} ms`);
  const passed = await slowPreflight(root, slowStatusGit(t, 0), -1);
  assert.deepEqual(passed.diagnostics, ['git-deadline-exceeded']);
  assert.throws(() => runClaudePreflight({ root, deadline: 'soon' }), /deadline/u);
});
test('under a deadline each git call takes the time left; without one the 5 second limit stays (S176)', async (t) => {
  const { root } = fixture(t);
  const shim = slowStatusGit(t, 6);
  const [withDeadline, without] = await Promise.all([
    slowPreflight(root, shim, 9000),
    slowPreflight(root, shim, 'none'),
  ]);
  assert.deepEqual(withDeadline.diagnostics, []);
  assert.equal(withDeadline.clean, true);
  assert.deepEqual(without.diagnostics, ['git-status-unavailable']);
});
// The edges the real clock does not reach (14① mutation sweep). With the clock held still in the child, a call its own
// timeout killed ends the preflight as the deadline passing does: its diagnostic is git-deadline-exceeded, not
// git-status-unavailable, and no git call runs after it; a deadline of now has already passed, so no git call runs.
// The shim logs each call's arguments before `status` sleeps.
function loggingGit(t, seconds) {
  const dir = mkdtempSync(join(tmpdir(), 'claude-preflight-logging-git-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const log = join(dir, 'calls.log');
  writeFileSync(
    join(dir, 'git'),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nfor arg in "$@"; do\n  if [ "$arg" = status ]; then sleep ${seconds} </dev/null >/dev/null 2>&1; break; fi\ndone\nexec "${real}" "$@"\n`,
    { mode: 0o755 },
  );
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .trim()
          .split('\n')
          .map((line) => line.split(' '))
      : [];
  return { dir, calls };
}
function heldClockPreflight(root, shim, deadlineIn) {
  const module = new URL('../../../agents/claude/session-preflight.mjs', import.meta.url).href;
  const script = `import { runClaudePreflight } from ${JSON.stringify(module)};
const [root, deadlineIn] = process.argv.slice(1);
const start = Date.now();
Date.now = () => start;
const { diagnostics } = runClaudePreflight({ root, mode: 'fresh', deadline: start + Number(deadlineIn) });
process.stdout.write(JSON.stringify(diagnostics));`;
  return new Promise((done, failed) =>
    execFile(
      process.execPath,
      ['--input-type=module', '-e', script, root, String(deadlineIn)],
      { encoding: 'utf8', env: { ...process.env, PATH: `${shim}:${process.env.PATH}` } },
      (error, stdout, stderr) =>
        error ? failed(new Error(stderr || error.message)) : done(JSON.parse(stdout)),
    ),
  );
}
test('with the clock held, a call its timeout killed or a deadline of now ends the preflight with no later git call (S176)', async (t) => {
  const { root } = fixture(t);
  const killed = loggingGit(t, 3);
  assert.deepEqual(await heldClockPreflight(root, killed.dir, 500), ['git-deadline-exceeded']);
  const calls = killed.calls();
  const status = calls.findIndex((args) => args.includes('status'));
  assert.ok(status >= 0, calls.map((args) => args.join(' ')).join('\n'));
  assert.deepEqual(calls.slice(status + 1), [], 'S176: a git call ran after the killed one');
  const now = loggingGit(t, 0);
  assert.deepEqual(await heldClockPreflight(root, now.dir, 0), ['git-deadline-exceeded']);
  assert.deepEqual(now.calls(), [], 'S176: a git call ran at a deadline of now');
});
test('a hook deadline ends with its scope (S176)', (t) => {
  const { root } = fixture(t);
  assert.deepEqual(
    withClaudeHookDeadline(Date.now() - 1, () => runClaudePreflight({ root }).diagnostics),
    ['git-deadline-exceeded'],
  );
  assert.deepEqual(
    runClaudePreflight({ root }).diagnostics,
    [],
    'S176: the deadline outlived its scope',
  );
});
