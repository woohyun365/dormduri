#!/usr/bin/env node
// Commands the eval runner runs inside the trial container (runner files under /opt/eval). Each prints one JSON object
// on stdout. Exit 0 = done, 1 = a check failed (preflight), 2 = input error.
//
// Usage: node in-container.mjs preflight --repo <copy> --arm <arm>
//        node in-container.mjs apply-inputs --repo <copy>      (stdin: {"inputs":[{kind, target, contentBase64}]})
//        node in-container.mjs collect --repo <copy> --tree <input tree> --git-dir <git directory> --plans <run plan root>
//        node in-container.mjs hidden-test --repo <copy>       (stdin: {target, contentBase64, command, seconds})
//        node in-container.mjs executor --seconds <cap> -- <command…>
// apply-inputs copies the trial inputs into the copy (kind copy) or applies them with `git apply` (kind apply), then
// records the tree of that state in a git directory of its own beside the copy and prints both ({tree, gitDir}); the
// copy's index stays as it was. collect records the copy again in that git directory and diffs the two trees, so the
// produced diff holds only the executor's changes, whatever the executor did to the copy's .git. The diff is a text diff
// whose binary files are listed by path, sha256 and size instead of carried. collect also lists the run plans under the
// root the runner passes (the workspace layout's artifacts root, read on the host) and the places there it could not
// read. hidden-test writes the test into the copy, but makes and writes nothing when a link, a hard link or a special file
// stands in the way (see foreignPlace). hidden-test and executor run their command under a cap (see runCapped); hidden-test
// prints how the command ended ({exitCode, signal, error, timedOut, logBase64}, `error` for one that did not start);
// executor passes its stdin and stdout through and exits with the command's exit, or TIMEOUT_EXIT at the cap. Node built-in
// modules only.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  KEY_VARIABLE,
  KILL_GRACE_SECONDS,
  RUN_PLAN_SCHEMA,
  SIDECAR_DATABASE_URL,
  TIMEOUT_EXIT,
} from '../constants.mjs';

const HOST_DB = /(?:host\.docker\.internal|localhost|127\.0\.0\.1):5432\b/u;
const SIDECAR_HOST = new URL(SIDECAR_DATABASE_URL).host;

// The preflight rules over observed facts. The key value is only tested for presence.
export function preflightFailures({
  nodeVersion,
  expectedNode,
  pnpmVersion,
  expectedPnpm,
  env,
  arm,
  claudePreflight,
}) {
  const failures = [];
  if (!expectedNode || nodeVersion !== expectedNode) failures.push('preflight-node');
  if (!expectedPnpm || pnpmVersion !== expectedPnpm) failures.push('preflight-pnpm');
  if (!env[KEY_VARIABLE]) failures.push('preflight-key');
  if (Object.values(env).some((value) => HOST_DB.test(String(value))))
    failures.push('preflight-host-db');
  let databaseHost = null;
  try {
    databaseHost = new URL(env.DATABASE_URL).host;
  } catch {
    databaseHost = null;
  }
  if (databaseHost !== SIDECAR_HOST && !failures.includes('preflight-host-db'))
    failures.push('preflight-db-url');
  if (arm === 'workflow') {
    const report = claudePreflight?.report;
    if (
      claudePreflight?.exitCode !== 0 ||
      !Array.isArray(report?.diagnostics) ||
      report.diagnostics.length > 0 ||
      !report.baseline?.branch
    )
      failures.push('preflight-claude');
  }
  return failures;
}

const run = (command, args, options) =>
  spawnSync(command, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });

// Runs a command in a process group of its own under a cap of `seconds`: at the cap the group gets SIGTERM and, after
// the grace, SIGKILL; once the command exits, what is left of its group gets SIGKILL. Resolves { status, signal, error,
// timedOut, stdout, stderr } (the output buffers are empty unless `stdio` pipes them). A command that cannot start has
// the status null and the reason in `error`; one that a signal ended has the status null and that signal.
export function runCapped(command, args, { seconds, cwd, env, stdio }) {
  return new Promise((resolvePromise) => {
    const output = { stdout: [], stderr: [] };
    let child;
    try {
      child = spawn(command, args, { cwd, env, stdio, detached: true });
    } catch (error) {
      // Node reports some of these errors (ENOENT, EACCES) as an event below and throws the others here.
      resolvePromise({
        status: null,
        signal: null,
        error: error.message,
        timedOut: false,
        stdout: Buffer.alloc(0),
        stderr: Buffer.alloc(0),
      });
      return;
    }
    child.stdout?.on('data', (chunk) => output.stdout.push(chunk));
    child.stderr?.on('data', (chunk) => output.stderr.push(chunk));
    const signalGroup = (signal) => {
      try {
        process.kill(-child.pid, signal);
      } catch {
        // The group has ended (or never started).
      }
    };
    let timedOut = false;
    let failure = null;
    const timer = setTimeout(() => {
      timedOut = true;
      signalGroup('SIGTERM');
      setTimeout(() => signalGroup('SIGKILL'), KILL_GRACE_SECONDS * 1000).unref();
    }, seconds * 1000);
    child.on('error', (error) => {
      failure = error.message;
    });
    child.on('exit', () => signalGroup('SIGKILL'));
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolvePromise({
        status: failure === null ? status : null,
        signal,
        error: failure,
        timedOut,
        stdout: Buffer.concat(output.stdout),
        stderr: Buffer.concat(output.stderr),
      });
    });
  });
}

const capSeconds = (value) => {
  if (!Number.isInteger(value) || value < 1)
    throw new InputError('the cap must be a whole number of seconds above 0');
  return value;
};

// The shell special characters a claude:preflight value this runner calls may not hold (it calls Node without a shell).
const SHELL_SPECIAL = /['"$;&|<>`]/u;

// The Node arguments for the copy's `claude:preflight` package script, or null when the value is not one this runner
// calls: whitespace-separated words, the first `node`, the second a relative .mjs path inside the copy (a word that
// starts with `-` is a Node option, not a path) and none from the second on with a shell special character.
// `-- --mode fresh` follows the value's own arguments.
export function claudePreflightArgs(value, repo) {
  if (typeof value !== 'string') return null;
  const [command, script, ...rest] = value.trim().split(/\s+/u);
  if (
    command !== 'node' ||
    !script?.endsWith('.mjs') ||
    script.startsWith('-') ||
    isAbsolute(script)
  )
    return null;
  if ([script, ...rest].some((word) => SHELL_SPECIAL.test(word))) return null;
  try {
    insideCopy(repo, script);
  } catch {
    return null;
  }
  return [script, ...rest, '--', '--mode', 'fresh'];
}

function preflight({ repo, arm }, env) {
  const read = (path) => {
    try {
      return readFileSync(join(repo, path), 'utf8');
    } catch {
      return null;
    }
  };
  const manifest = JSON.parse(read('package.json') ?? '{}') ?? {};
  const packageManager = manifest.packageManager ?? '';
  const pnpm = run('pnpm', ['--version'], { cwd: repo, env });
  let claudePreflight = null;
  if (arm === 'workflow') {
    // A value of another shape is preflight-claude: no exit code and no report.
    claudePreflight = { exitCode: null, report: null };
    const args = claudePreflightArgs(manifest.scripts?.['claude:preflight'], repo);
    if (args) {
      const check = run(process.execPath, args, { cwd: repo, env });
      let report = null;
      try {
        report = JSON.parse(check.stdout);
      } catch {
        report = null;
      }
      claudePreflight = { exitCode: check.status, report };
    }
  }
  const failures = preflightFailures({
    nodeVersion: process.versions.node,
    expectedNode: read('.node-version')?.trim(),
    pnpmVersion: pnpm.status === 0 ? pnpm.stdout.trim() : null,
    expectedPnpm: /^pnpm@([^+]+)/u.exec(packageManager)?.[1] ?? null,
    env,
    arm,
    claudePreflight,
  });
  return { exitCode: failures.length ? 1 : 0, value: { failures } };
}

class InputError extends Error {}

const insideCopy = (repo, target) => {
  const path = resolve(repo, target);
  const from = relative(repo, path);
  if (isAbsolute(target) || from === '' || from.startsWith('..') || isAbsolute(from))
    throw new InputError(`target outside the copy: ${target}`);
  return path;
};

// What git says when it goes on without a directory it cannot open or a file it may not look at. It exits 0 all the
// same, and what is in there would be missing from the lists. Its other words (line endings, a repository in the copy)
// leave nothing out.
const LEFT_OUT = /^warning: could not open directory '|: Permission denied$/u;

// git over the copy's files with the runner's git directory. The env is built here, so git reads no config, attributes,
// excludes, hooks, index marks or replace refs of the copy, of HOME or of the system; of the copy only the files count,
// the .gitignore and .gitattributes files among them. LC_ALL keeps git's words the ones LEFT_OUT knows. Returns stdout
// as bytes.
const recordGit = ({ repo, gitDir }, args, { input, indexFile } = {}) => {
  const result = run('git', args, {
    cwd: repo,
    input,
    encoding: 'buffer',
    env: {
      PATH: process.env.PATH,
      HOME: gitDir,
      GIT_DIR: gitDir,
      GIT_WORK_TREE: repo,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_ATTR_NOSYSTEM: '1',
      LC_ALL: 'C',
      ...(indexFile && { GIT_INDEX_FILE: indexFile }),
    },
  });
  // git did not start: the directory of the copy itself is closed to it, for one. It said nothing then.
  if (result.error)
    throw new InputError(`git ${args[0]} failed in ${repo}: ${result.error.message}`);
  const said = String(result.stderr ?? '').trim();
  if (result.status !== 0) throw new InputError(`git ${args[0]} failed: ${said}`);
  const leftOut = said.split('\n').filter((line) => LEFT_OUT.test(line));
  if (leftOut.length) throw new InputError(`git ${args[0]} left files out: ${leftOut.join('; ')}`);
  return result.stdout;
};

// The `ls-files --stage` lines of an index. latin1 keeps every byte of a path.
const indexEntries = (record, options) =>
  recordGit(record, ['ls-files', '--stage', '-z'], options)
    .toString('latin1')
    .split('\0')
    .filter(Boolean);

// The entries of the copy's own index, read from a copy of it in the runner's git directory, so the copy's config has no
// part in it. They hold the files that .gitignore excludes but the index has (tracked at the base or added with
// `add -f`). An index that is missing or unreadable is an error: nothing else tells those files.
const copyIndexEntries = (record) => {
  const source = join(record.repo, '.git');
  const indexFile = join(record.gitDir, 'copy-index');
  try {
    copyFileSync(join(source, 'index'), indexFile);
    for (const name of readdirSync(source))
      if (name.startsWith('sharedindex.'))
        copyFileSync(join(source, name), join(record.gitDir, name));
  } catch (error) {
    throw new InputError(`the index of the copy cannot be read (${error.code})`);
  }
  return indexEntries(record, { indexFile });
};

const entryPath = (entry) => entry.replace(/^[^\t]*\t/u, '');
// A directory the index holds as a repository of its own (a gitlink); git looks at no file below such an entry.
const isRepository = (entry) => entry.startsWith('160000 ');
// A path and every directory above it.
const withParents = (path) =>
  path.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/'));

// Adds entries to the runner's index, only where nothing is: an entry never takes the place of a file or a directory
// that the index has. `add -A` then sets every entry to the file on disk: changed, removed and new files alike, and an
// excluded file only when an entry names it.
const addEntries = (record, entries) => {
  const present = indexEntries(record).map(entryPath);
  const files = new Set(present);
  const taken = new Set(present.flatMap(withParents));
  const added = entries.filter((entry) => {
    const path = entryPath(entry);
    return !taken.has(path) && !withParents(path).some((parent) => files.has(parent));
  });
  recordGit(record, ['update-index', '-z', '--index-info'], {
    input: Buffer.from(added.map((entry) => `${entry}\0`).join(''), 'latin1'),
  });
  recordGit(record, ['add', '-A']);
};

// Records the copy's files as a tree in the runner's git directory. The index starts anew from the input tree (when
// there is one), and the copy's index only adds paths to it, without their marks and file times. The second pass adds
// what the files on disk leave room for: an excluded file where the input tree had a file in the way, and a repository
// in an excluded directory (`add -A` finds any other repository by itself).
const recordTree = (record, inputTree) => {
  if (inputTree) recordGit(record, ['read-tree', inputTree]);
  const entries = copyIndexEntries(record);
  addEntries(
    record,
    entries.filter((entry) => !isRepository(entry)),
  );
  addEntries(record, entries);
  return recordGit(record, ['write-tree']).toString('utf8').trim();
};

function applyInputs({ repo }, stdin) {
  const { inputs } = JSON.parse(stdin);
  if (!Array.isArray(inputs)) throw new InputError('inputs must be a list');
  const paths = inputs.map((input) => {
    if (input.kind === 'copy') return insideCopy(repo, input.target);
    if (input.kind === 'apply' && input.target === null) return null;
    throw new InputError(`unknown input kind ${input.kind}`);
  });
  inputs.forEach((input, index) => {
    const content = Buffer.from(input.contentBase64, 'base64');
    if (input.kind === 'copy') {
      mkdirSync(dirname(paths[index]), { recursive: true });
      writeFileSync(paths[index], content);
    } else {
      const applied = run('git', ['apply', '--whitespace=nowarn', '-'], {
        cwd: repo,
        input: content,
      });
      if (applied.status !== 0)
        throw new InputError(`git apply failed: ${(applied.stderr ?? '').trim()}`);
    }
  });
  // Made before the executor runs, so the input tree outlives whatever the executor does to the copy's objects.
  const record = { repo, gitDir: mkdtempSync(join(dirname(repo), 'eval-git-')) };
  recordGit(record, ['init', '--quiet']);
  return { exitCode: 0, value: { tree: recordTree(record), gitDir: record.gitDir } };
}

// The Nx project of a file (a path relative to the copy root): the name in the project.json, or else the package.json,
// of the nearest directory below the copy root that has one. A file with no such directory above it is in no project
// (null). A directory whose manifest gives no name is named by its path, so that its files never read as files of no
// project. Exported for the one who writes `scopeProjects` into a spec: the names must be the ones collect gives.
export function nxProject(repo, file) {
  for (const parts = file.split('/').slice(0, -1); parts.length; parts.pop()) {
    const directory = parts.join('/');
    const manifest = ['project.json', 'package.json']
      .map((name) => join(repo, directory, name))
      .find((path) => existsSync(path));
    if (!manifest) continue;
    try {
      const { name } = JSON.parse(readFileSync(manifest, 'utf8'));
      if (typeof name === 'string' && name) return name;
    } catch {
      // Named by its path below.
    }
    return directory;
  }
  return null;
}

// The run plans below the root, and the places there that could not be read: a directory, a JSON file, or a broken JSON
// file that holds the name of the run plan schema. A link to a file is read as that file; below the root, a link to a
// directory is not followed. A root that does not exist, or is a link to nothing, holds no run plan.
function runPlans(repo, root) {
  const plans = [];
  const unread = [];
  const place = (path) => relative(repo, path).split('\\').join('/');
  const walk = (directory) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      if (directory !== root || error.code !== 'ENOENT') unread.push(place(directory));
      return;
    }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if ((entry.isFile() || entry.isSymbolicLink()) && entry.name.endsWith('.json')) {
        let text = null;
        let value;
        try {
          if (!statSync(path).isFile()) continue;
          text = readFileSync(path, 'utf8');
          value = JSON.parse(text);
        } catch {
          if (text === null || text.includes(RUN_PLAN_SCHEMA)) unread.push(place(path));
          continue;
        }
        if (value?.schema === RUN_PLAN_SCHEMA)
          plans.push({
            path: place(path),
            mode: typeof value.mode === 'string' ? value.mode : null,
            reason: typeof value.reason === 'string' ? value.reason : null,
          });
      }
    }
  };
  walk(root);
  return {
    runPlans: plans.sort((a, b) => (a.path < b.path ? -1 : 1)),
    unreadRunPlans: unread.sort(),
  };
}

// No external diff and no textconv, whatever attribute names one, and every repository in the copy, whatever its
// .gitmodules says to ignore.
const PLAIN_DIFF = ['diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none'];

// The files of the produced diff that git judges binary (numstat `-`), each with the sha256 and size of its content in
// the produced tree, or null for both when the file was removed. Listed without rename pairing, by path.
function binaryFiles(record, diffFields) {
  const binary = new Set(
    diffFields('--numstat')
      .filter((entry) => entry.startsWith('-\t-\t'))
      .map((entry) => entry.slice('-\t-\t'.length)),
  );
  const raw = diffFields('--raw', '--no-abbrev');
  const files = [];
  for (let index = 0; index + 1 < raw.length; index += 2) {
    const path = raw[index + 1];
    if (!binary.has(path)) continue;
    const [, , , blob, status] = raw[index].split(' ');
    if (status === 'D') {
      files.push({ path, sha256: null, size: null });
      continue;
    }
    const content = recordGit(record, ['cat-file', 'blob', blob]);
    files.push({
      path,
      sha256: createHash('sha256').update(content).digest('hex'),
      size: content.length,
    });
  }
  return files.sort((a, b) => (a.path < b.path ? -1 : 1));
}

function collect({ repo, tree, plans, 'git-dir': gitDir }) {
  if (!/^[0-9a-f]{40,64}$/u.test(tree ?? '')) throw new InputError('--tree must be a tree id');
  if (!gitDir) throw new InputError('--git-dir is required');
  if (!plans) throw new InputError('--plans is required');
  const planRoot = insideCopy(repo, plans);
  const record = { repo, gitDir };
  const after = recordTree(record, tree);
  // A text diff: a binary file shows as one `Binary files … differ` line and its body stays out of the output.
  const diff = recordGit(record, [...PLAIN_DIFF, tree, after]);
  // The lists do not pair renames: a moved file has its old path and its new one.
  const diffFields = (...args) =>
    recordGit(record, [...PLAIN_DIFF, '--no-renames', '-z', ...args, tree, after])
      .toString('utf8')
      .split('\0');
  const names = diffFields('--name-only').filter(Boolean);
  return {
    exitCode: 0,
    value: {
      diffBase64: diff.toString('base64'),
      binaryFiles: binaryFiles(record, diffFields),
      changedFiles: names.sort().map((path) => ({ path, project: nxProject(repo, path) })),
      ...runPlans(repo, planRoot),
    },
  };
}

// The place that leads a write to `path` out of the files the copy has of its own, or null: of the copy root, the
// directories below it and the path itself, the first that is no directory, when it is a link, a file with another name (a
// hard link) or a special file (a FIFO nobody reads would hold the write without an end). Any other first place ends the
// look: a missing one is made, a file is replaced, or the write fails by itself.
function foreignPlace(repo, path) {
  for (const place of ['', ...withParents(relative(repo, path))]) {
    const found = lstatSync(join(repo, place), { throwIfNoEntry: false });
    if (found?.isDirectory()) continue;
    const own = !found || (found.isFile() && found.nlink === 1);
    return own ? null : place || 'the copy';
  }
  return null;
}

// Writes the hidden test and returns null, or returns why it cannot be written.
function writeHiddenTest(repo, path, content) {
  try {
    const foreign = foreignPlace(repo, path);
    if (foreign !== null) return `${foreign} is a link or a special file`;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return null;
  } catch (error) {
    return error.code;
  }
}

async function hiddenTest({ repo }, stdin, env) {
  const { target, contentBase64, command, seconds } = JSON.parse(stdin);
  if (!Array.isArray(command) || command.length === 0)
    throw new InputError('command must be a list');
  capSeconds(seconds);
  const path = insideCopy(repo, target);
  const refused = writeHiddenTest(repo, path, Buffer.from(contentBase64, 'base64'));
  if (refused !== null)
    throw new InputError(`the hidden test cannot be written at ${target} (${refused})`);
  const result = await runCapped(command[0], command.slice(1), {
    seconds,
    cwd: repo,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = Buffer.concat([result.stdout, result.stderr]);
  return {
    exitCode: 0,
    value: {
      exitCode: result.timedOut ? null : result.status,
      signal: result.signal,
      error: result.error,
      timedOut: result.timedOut,
      logBase64: log.toString('base64'),
    },
  };
}

// `executor --seconds <cap> -- <command…>`: the exit of the command, or TIMEOUT_EXIT at the cap.
export async function executor(args) {
  if (args[0] !== '--seconds' || args[2] !== '--' || args.length < 4)
    throw new InputError('usage: executor --seconds <cap> -- <command…>');
  const seconds = capSeconds(Number(args[1]));
  const result = await runCapped(args[3], args.slice(4), { seconds, stdio: 'inherit' });
  if (result.timedOut) return TIMEOUT_EXIT;
  return result.status ?? 1;
}

const COMMANDS = {
  preflight: { options: ['repo', 'arm'], run: (options, _stdin, env) => preflight(options, env) },
  'apply-inputs': { options: ['repo'], run: (options, stdin) => applyInputs(options, stdin) },
  collect: { options: ['repo', 'tree', 'git-dir', 'plans'], run: (options) => collect(options) },
  'hidden-test': {
    options: ['repo'],
    run: (options, stdin, env) => hiddenTest(options, stdin, env),
  },
};

// Runs one command in this process: { exitCode, stdout }.
export async function inContainer(name, args, { stdin = '', env = process.env } = {}) {
  const command = COMMANDS[name];
  try {
    if (!command) throw new InputError(`unknown command ${name}`);
    const options = {};
    for (let index = 0; index < args.length; index += 2) {
      const key = args[index]?.replace(/^--/u, '');
      if (!command.options.includes(key) || args[index + 1] === undefined)
        throw new InputError(`unknown option ${args[index]}`);
      options[key] = args[index + 1];
    }
    if (!options.repo) throw new InputError('--repo is required');
    options.repo = resolve(options.repo);
    const { exitCode, value } = await command.run(options, stdin, env);
    return { exitCode, stdout: `${JSON.stringify(value)}\n` };
  } catch (error) {
    if (!(error instanceof InputError) && !(error instanceof SyntaxError)) throw error;
    return { exitCode: 2, stdout: `${JSON.stringify({ error: error.message })}\n` };
  }
}

async function main() {
  const [name, ...args] = process.argv.slice(2);
  if (name === 'executor') {
    try {
      process.exitCode = await executor(args);
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 2;
    }
    return;
  }
  const stdin = ['apply-inputs', 'hidden-test'].includes(name) ? readFileSync(0, 'utf8') : '';
  const { exitCode, stdout } = await inContainer(name, args, { stdin });
  process.stdout.write(stdout);
  process.exitCode = exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await main();
