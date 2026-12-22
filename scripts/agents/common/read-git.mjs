// Git reads of the working tree that leave the repository's index alone. `git status` and `git diff` of the working tree
// refresh the cached file stats and write the index back (`git diff` does so even with optional locks off), so a read in
// one session can take the index lock from a `git add` or a commit in another. Each read here runs on its own copy of
// the index, outside the repository, and the copy is gone when the read ends. A read of objects or of the index only (a
// diff of two commits, ls-files, show) refreshes nothing and does not need this.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Copies an index with its modification time. Git reads the content of a file whose cached stat matches only when the
// file is not older than the index, so a copy with a new time hides a change of the same size made in the second the
// index was written. The time is read first: an index replaced in between then has a time older than its content, which
// only makes git read more files.
export function copyIndex(from, to) {
  const seconds = Math.floor(statSync(from).mtimeMs) / 1000;
  copyFileSync(from, to);
  utimesSync(to, seconds, seconds);
}

// Runs one read (`git -C <root> <args>`) and returns the spawnSync result. `timeout` limits the whole read, with finding
// the index. When the index is not found or cannot be copied, the read does not run and that failure is the result.
export function readGit(root, args, { env = process.env, timeout, ...options } = {}) {
  const deadline = timeout === undefined ? null : Date.now() + timeout;
  const run = (gitArgs, index, spawnOptions) =>
    spawnSync('git', ['-C', root, '-c', 'core.fsmonitor=false', ...gitArgs], {
      ...spawnOptions,
      env: { ...env, ...index, GIT_OPTIONAL_LOCKS: '0' },
      ...(deadline === null ? {} : { timeout: Math.max(deadline - Date.now(), 1) }),
    });
  const located = run(
    ['rev-parse', '--path-format=absolute', '--git-path', 'index'],
    {},
    {
      encoding: 'utf8',
    },
  );
  if (located.error || located.status !== 0) return located;
  const index = located.stdout.replace(/\n$/u, '');
  let directory;
  try {
    directory = mkdtempSync(join(tmpdir(), 'read-git-index-'));
    const copy = join(directory, 'index');
    // A repository without an index yet reads as one with an empty index.
    if (existsSync(index)) copyIndex(index, copy);
    return run(args, { GIT_INDEX_FILE: copy }, options);
  } catch (error) {
    return { status: null, signal: null, error, stdout: '', stderr: error.message };
  } finally {
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
}

// The output of a read; a read that fails throws the error execFileSync would.
export function readGitOutput(root, args, options) {
  const { status, signal, stdout, stderr, error } = readGit(root, args, options);
  if (!error && status === 0) return stdout;
  throw Object.assign(error ?? new Error(`Command failed: git ${args.join(' ')}\n${stderr}`), {
    status,
    signal,
    stdout,
    stderr,
  });
}
