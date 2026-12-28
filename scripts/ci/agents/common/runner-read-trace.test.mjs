import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

// OSS-RL P5 RED 2: the read trace a runner record keeps beside its log. The wrapper runs one command with a preload in
// every node process it reaches through NODE_OPTIONS, writes the record log itself and lists the repository paths those
// processes read, the spawns that are not node and the calls it cannot observe.
const tool = resolve(import.meta.dirname, '../../../agents/common/runner-read-trace.mjs');
const HEADER = `KNU review snapshot sha256:${'a'.repeat(64)}`;
const temporary = [];
test.after(() => temporary.forEach((path) => rmSync(path, { recursive: true, force: true })));

const DATA = {
  'data/a.txt': 'a\n',
  'data/b.txt': 'b\n',
  'data/c.txt': 'c\n',
  'data/d.txt': 'd\n',
  'data/e.txt': 'e\n',
  'data/f.txt': 'f\n',
  'data/g.txt': 'g\n',
  'data/dir/inner.txt': 'inner\n',
  'lib/mod.mjs': 'export const value = 1;\n',
};

// A repository holding the data files and the probe script, and a temp directory outside it (OUTSIDE in the probe).
function fixture(probe, files = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'runner-read-trace-')));
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'runner-read-trace-outside-')));
  temporary.push(root, outside);
  execFileSync('git', ['init', '-q'], { cwd: root });
  for (const [path, text] of Object.entries({ ...DATA, ...files, 'probe.mjs': probe })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  mkdirSync(join(root, 'out'));
  return { root, outside };
}

function run({ root, outside }, argv = [process.execPath, 'probe.mjs']) {
  const result = spawnSync(
    process.execPath,
    [tool, '--header', HEADER, '--out', 'out/trace.json', '--log', 'out/run.log', '--', ...argv],
    { cwd: root, encoding: 'utf8', env: { ...process.env, OUTSIDE: outside } },
  );
  const read = (path, parse) => {
    try {
      const text = readFileSync(join(root, path), 'utf8');
      return parse ? JSON.parse(text) : text;
    } catch {
      return null;
    }
  };
  return { result, trace: read('out/trace.json', true), log: read('out/run.log', false) };
}

const kindsOf = (trace, path) => trace?.reads?.find((entry) => entry.path === path)?.kinds ?? [];
const traced = (outcome) => {
  assert.ok(
    outcome.trace,
    `trace written (exit ${outcome.result.status}): ${outcome.result.stderr}`,
  );
  assert.equal(outcome.trace.schema, 'runner-read-trace/v1');
  return outcome.trace;
};

test('a read of a repository path is in the trace with kind read (fs and fs/promises)', () => {
  const trace = traced(
    run(
      fixture(`
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
readFileSync('data/a.txt', 'utf8');
await readFile('data/b.txt', 'utf8');
`),
    ),
  );
  assert.deepEqual(kindsOf(trace, 'data/a.txt'), ['read']);
  assert.deepEqual(kindsOf(trace, 'data/b.txt'), ['read']);
});

test('a directory listing of a repository path is in the trace with kind list', () => {
  const trace = traced(
    run(fixture(`import { readdirSync } from 'node:fs';\nreaddirSync('data/dir');\n`)),
  );
  assert.deepEqual(kindsOf(trace, 'data/dir'), ['list']);
});

test('an existence check of a repository path is in the trace with kind exists', () => {
  const trace = traced(
    run(
      fixture(
        `import { existsSync, statSync } from 'node:fs';\nexistsSync('data/c.txt');\nstatSync('data/e.txt');\n`,
      ),
    ),
  );
  assert.deepEqual(kindsOf(trace, 'data/c.txt'), ['exists']);
  assert.deepEqual(kindsOf(trace, 'data/e.txt'), ['exists']);
});

test('the source of a copy is in the trace with kind copy', () => {
  const trace = traced(
    run(
      fixture(
        `import { copyFileSync } from 'node:fs';\ncopyFileSync('data/d.txt', process.env.OUTSIDE + '/copy.txt');\n`,
      ),
    ),
  );
  assert.deepEqual(kindsOf(trace, 'data/d.txt'), ['copy']);
});

test('a module load of a repository file is in the trace with kind module', () => {
  // The specifier is built at run time so the suite's import closure scan does not read it as an import of this file.
  const trace = traced(run(fixture("await import('./' + 'lib/mod.mjs');\n")));
  assert.deepEqual(kindsOf(trace, 'lib/mod.mjs'), ['module']);
  assert.ok(kindsOf(trace, 'probe.mjs').includes('module'), 'the entry script is a module load');
});

test('paths outside the repository are not listed and each repository path is listed once', () => {
  const trace = traced(
    run(
      fixture(`
import { readFileSync, writeFileSync } from 'node:fs';
writeFileSync(process.env.OUTSIDE + '/x.txt', 'x');
readFileSync(process.env.OUTSIDE + '/x.txt');
readFileSync('data/a.txt');
readFileSync('data/a.txt');
`),
    ),
  );
  assert.deepEqual(
    trace.reads.map((entry) => entry.path),
    ['data/a.txt', 'probe.mjs'],
  );
});

test('a read through a symlink outside the repository names the repository file it resolves to', () => {
  const f = fixture(
    `import { readFileSync } from 'node:fs';\nreadFileSync(process.env.OUTSIDE + '/link.txt');\n`,
  );
  symlinkSync(join(f.root, 'data/f.txt'), join(f.outside, 'link.txt'));
  const trace = traced(run(f));
  assert.deepEqual(kindsOf(trace, 'data/f.txt'), ['read']);
});

test('the reads of a child node process (execFileSync) are in the trace', () => {
  const trace = traced(
    run(
      fixture(
        `import { execFileSync } from 'node:child_process';\nexecFileSync(process.execPath, ['child.mjs'], { stdio: 'inherit' });\n`,
        { 'child.mjs': `import { readFileSync } from 'node:fs';\nreadFileSync('data/g.txt');\n` },
      ),
    ),
  );
  assert.deepEqual(kindsOf(trace, 'data/g.txt'), ['read']);
  assert.equal(trace.nonNodeSpawns, 0);
  assert.deepEqual(trace.unobserved, []);
});

test('bash and python3 children count as spawns that are not node', () => {
  const trace = traced(
    run(
      fixture(`
import { spawnSync } from 'node:child_process';
spawnSync('bash', ['-c', 'true']);
spawnSync('python3', ['-c', 'pass']);
`),
    ),
  );
  assert.equal(trace.nonNodeSpawns, 2);
});

// OSS-RL P7 ③a RED R1 (Owner ③a readiness 1.2·1.3): a spawn that is not node is closed when its places and arguments are
// all outside the repository: git with its working directory, `-C`, `--git-dir`, `--work-tree` and `GIT_` env, diff and
// mkfifo with their working directory, any executable a fixture wrote under the system temporary directory. It is counted
// apart (closedSpawns) and leaves nonNodeSpawns alone. A shell, a system binary outside the table, and any place or
// argument in the repository keep the spawn open.
const spawnProbe = (body) => `
import { chmodSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, relative } from 'node:path';
const OUT = process.env.OUTSIDE;
const ROOT = process.cwd();
writeFileSync(OUT + '/a', 'a\\n');
writeFileSync(OUT + '/b', 'b\\n');
writeFileSync(OUT + '/stub', '#!/bin/sh\\nexit 0\\n');
chmodSync(OUT + '/stub', 0o755);
const at = { cwd: OUT };
${body}
`;
const spawnCounts = (body) => {
  const trace = traced(run(fixture(spawnProbe(body))));
  return { nonNodeSpawns: trace.nonNodeSpawns, closedSpawns: trace.closedSpawns };
};

test('spawns whose places and arguments are all outside the repository are closed (OSS-RL P7 ③a RED R1)', () => {
  for (const [name, body] of [
    ['git -C <outside>', "spawnSync('git', ['-C', OUT, 'init', '-q']);"],
    // Each -C resolves from the one before: OUT, then OUT/sub, though the spawn's own directory is the repository.
    ['git -C <outside> -C <relative>', "spawnSync('git', ['-C', OUT, '-C', 'sub', 'init', '-q']);"],
    [
      'git with GIT_DIR outside',
      "spawnSync('git', ['rev-parse', '--git-dir'], { ...at, env: { ...process.env, GIT_DIR: OUT + '/.git' } });",
    ],
    ['diff of two outside files', "spawnSync('diff', [OUT + '/a', OUT + '/b'], at);"],
    ['mkfifo outside', "spawnSync('mkfifo', [OUT + '/f'], at);"],
    ['a stub under the temporary directory', "spawnSync(OUT + '/stub', ['x'], at);"],
  ])
    assert.deepEqual(spawnCounts(body), { nonNodeSpawns: 0, closedSpawns: 1 }, name);
});

test('spawns with a place or argument in the repository, a shell or a binary outside the table stay open (OSS-RL P7 ③a RED R1)', () => {
  for (const [name, body] of [
    ['git in the repository working directory', "spawnSync('git', ['status']);"],
    // Places alone: no argument names a path and the env has no GIT_ value (a session's GIT_EDITOR would resolve from the
    // place too), so only the working directory (in the repository, or holding it) opens it.
    [
      'diff with options only in the repository working directory',
      "spawnSync('diff', ['--version'], { env: { PATH: process.env.PATH } });",
    ],
    [
      'git in a directory holding the repository',
      "spawnSync('git', ['--version'], { cwd: dirname(ROOT), env: { PATH: process.env.PATH } });",
    ],
    ['git -C <root>', "spawnSync('git', ['-C', ROOT, 'status'], at);"],
    [
      'git --git-dir=<root>/.git',
      "spawnSync('git', ['--git-dir=' + ROOT + '/.git', 'status'], at);",
    ],
    [
      'git with GIT_DIR in the repository',
      "spawnSync('git', ['status'], { ...at, env: { ...process.env, GIT_DIR: ROOT + '/.git' } });",
    ],
    ['an argument naming the root', "spawnSync('diff', [OUT + '/a', ROOT + '/data/a.txt'], at);"],
    // The root inside an argument that is no path (a URL) is not resolved as a place, so only its text keeps it open.
    [
      'an argument holding the root as text',
      "spawnSync('diff', [OUT + '/a', 'file:' + ROOT + '/data/a.txt'], at);",
    ],
    [
      'a relative argument that resolves into the repository',
      "spawnSync('diff', [OUT + '/a', relative(OUT, ROOT + '/data/a.txt')], at);",
    ],
    ['sh -c', "spawnSync('sh', ['-c', 'true'], at);"],
    ['shell: true', "spawnSync('true', { ...at, shell: true });"],
    ['a system binary outside the table', "spawnSync('cat', [OUT + '/a'], at);"],
    // The preload's own file check: a command no PATH entry holds is no executable, even on a PATH under the temporary
    // directory.
    [
      'a missing command on a PATH under the temporary directory',
      "spawnSync('nosuch-command', [], { cwd: OUT, env: { PATH: OUT } });",
    ],
  ])
    assert.deepEqual(spawnCounts(body), { nonNodeSpawns: 1, closedSpawns: 0 }, name);
});

// OSS-RL P7 ③a operator sweep: the git option walk and each early return of the rule on fixed paths and a fake file
// system (spawnClosed takes realpath and exists), so a check that a later check also covers in a real spawn is held alone.
test('git places follow each -C in order, name --git-dir and --work-tree and skip option values (OSS-RL P7 ③a operator sweep)', async () => {
  const { gitPlaces } = await import(pathToFileURL(tool).href);
  for (const [args, places] of [
    [['-C', 'a', '-C', '../b', 'status'], ['/w/b']],
    [
      ['--git-dir', 'g', '--work-tree', 't', 'status'],
      ['/w', '/w/g', '/w/t'],
    ],
    [
      ['--git-dir=g', '--work-tree=t', 'log'],
      ['/w', '/w/g', '/w/t'],
    ],
    [['-c', '-C', '--namespace', '-C', '--exec-path', '-C', 'status'], ['/w']],
    [['--no-pager', 'status', '-C', 'x'], ['/w']],
    [
      ['-C', 'a', '--git-dir', 'g'],
      ['/w/a', '/w/a/g'],
    ],
    [
      ['--git-dir', 'g', '-C', 'a'],
      ['/w/a', '/w/g'],
    ],
    [['-C'], ['/w']],
    [['--git-dir'], ['/w']],
    [['--work-tree'], ['/w']],
  ])
    assert.deepEqual(gitPlaces(args, '/w').places, places, args.join(' '));
});

test('a failure inside the spawn location rule keeps the spawn open (OSS-RL P7 ③a review r1)', async () => {
  const { spawnClosed } = await import(pathToFileURL(tool).href);
  let result;
  try {
    result = spawnClosed({
      file: 'git',
      args: ['status'],
      root: '/p/r',
      cwd: '/p/o',
      env: { PATH: '/usr/bin' },
      temp: '/t',
      realpath: (path) => path,
      exists: () => {
        throw new Error('stat failed');
      },
    });
  } catch (error) {
    result = error;
  }
  assert.equal(
    result,
    false,
    'P7③a review r1: a failure inside the spawn location rule keeps the spawn open',
  );
});

test('each early return of the spawn location rule keeps its spawn open (OSS-RL P7 ③a operator sweep)', async () => {
  const { spawnClosed } = await import(pathToFileURL(tool).href);
  // These paths exist and are their own real path, /link is a link to the root /p/r, nothing else exists.
  const present = new Set([
    '/',
    '/p',
    '/p/r',
    '/p/r/bin',
    '/p/r/bin/tool',
    '/p/o',
    '/tmp',
    '/usr',
    '/usr/bin',
    '/usr/bin/diff',
    '/usr/bin/git',
  ]);
  const realpath = (path) => {
    if (path === '/link') return '/p/r';
    if (present.has(path)) return path;
    throw new Error(`ENOENT ${path}`);
  };
  const exists = (path) => present.has(path) && /\/(?:diff|git|tool)$/u.test(path);
  const at = { cwd: '/p/o', env: { PATH: '/usr/bin' } };
  const closed = (file, args, options = at, extra = {}) =>
    spawnClosed({
      file,
      args,
      options,
      root: '/p/r',
      temp: '/tmp',
      realpath,
      exists,
      cwd: '/p/o',
      env: {},
      ...extra,
    });
  const outsideGit = ['-C', '/p/o', 'status'];
  assert.equal(closed('git', outsideGit), true, 'the outside git spawn the cases change');
  for (const [name, value] of [
    [
      'an empty PATH entry is skipped',
      closed('git', outsideGit, { ...at, env: { PATH: ':/usr/bin' } }),
    ],
    [
      'a variable that is not GIT_ may name the root',
      closed('git', outsideGit, { ...at, env: { PATH: '/usr/bin', HOME: '/p/r' } }),
    ],
    // A GIT_ value that is no string names no path (spawn turns it into text such as 1).
    [
      'a GIT_ value that is not a string',
      closed('git', outsideGit, { ...at, env: { PATH: '/usr/bin', GIT_TRACE: 1 } }),
    ],
  ])
    assert.equal(value, true, name);
  for (const [name, value] of [
    ['no file', closed(undefined, [])],
    ['no root', closed('git', outsideGit, at, { root: '' })],
    ['shell: true', closed('git', outsideGit, { ...at, shell: true })],
    ['no executable on PATH', closed('nosuch', [])],
    ['an executable in the repository', closed('tool', [], { ...at, env: { PATH: '/p/r/bin' } })],
    ['an argument that is not a string', closed('diff', ['/p/o/a', Buffer.from('x')])],
    [
      'a --git-dir in the repository before -C <outside>',
      closed('git', ['--git-dir', 'x/.git', '-C', '/p/o', 'status'], { ...at, cwd: '/p/r' }),
    ],
    [
      'an option value that resolves into the repository',
      closed('diff', ['--from-file=../r/a', '/p/o/b']),
    ],
    [
      'GIT_DIR relative into the repository',
      closed('git', ['status'], { ...at, env: { PATH: '/usr/bin', GIT_DIR: '../r/.git' } }),
    ],
    ['a missing path under a link to the root', closed('diff', ['/link/new', '/p/o/b'])],
  ])
    assert.equal(value, false, name);
  // The default file check on the real file system: a command no PATH entry holds is no executable.
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'runner-read-trace-temp-')));
  const repo = realpathSync(mkdtempSync(join(tmpdir(), 'runner-read-trace-repo-')));
  temporary.push(temp, repo);
  assert.equal(
    spawnClosed({
      file: 'nosuch-command',
      args: [],
      options: { cwd: temp, env: { PATH: temp } },
      root: repo,
      temp,
    }),
    false,
    'a missing command on a PATH under the temporary directory',
  );
});

// OSS-RL P7 ③a RED R5: a copy of the trace module at another path tracing a command that starts its own trace (an index
// built from one checkout over a test of another) installs one preload per process, so every spawn counts once.
test('an outer trace from another copy of the tool counts each spawn of an inner trace once (OSS-RL P7 ③a RED R5)', () => {
  const f = fixture(`
import { spawnSync } from 'node:child_process';
spawnSync('bash', ['-c', 'true']);
spawnSync('python3', ['-c', 'pass']);
`);
  const copy = join(f.outside, 'outer-runner-read-trace.mjs');
  writeFileSync(copy, readFileSync(tool));
  const result = spawnSync(
    process.execPath,
    [
      copy,
      '--header',
      HEADER,
      '--out',
      'out/outer.json',
      '--log',
      'out/outer.log',
      '--',
      process.execPath,
      tool,
      '--header',
      HEADER,
      '--out',
      'out/trace.json',
      '--log',
      'out/run.log',
      '--',
      process.execPath,
      'probe.mjs',
    ],
    { cwd: f.root, encoding: 'utf8', env: { ...process.env, OUTSIDE: f.outside } },
  );
  assert.equal(result.status, 0, result.stderr);
  const inner = JSON.parse(readFileSync(join(f.root, 'out/trace.json'), 'utf8'));
  assert.equal(inner.nonNodeSpawns, 2, 'P7③a R5: the inner trace counts each spawn once');
  // The inner trace sends its child's reads to its own sink: the outer trace does not see them and says so.
  const outer = JSON.parse(readFileSync(join(f.root, 'out/outer.json'), 'utf8'));
  assert.deepEqual(
    outer.unobserved,
    [{ call: 'node-with-another-sink' }],
    'P7③a review r1: an outer trace counts a child that writes to another trace as unobserved',
  );
});

// #1123 (OSS-RL P7 ③a goal 3): a trace passes its preload to every node child through NODE_OPTIONS, and the dev push run
// traces each test of its own checkout, so a test that starts this tool runs it under a preload of the same file. A trace
// started there runs its CLI after that preload is in place: the outer trace sees the inner trace's child write to
// another sink, as it does for another copy (RED R5 above).
test('a trace started under a trace of the same file runs after the outer preload, which sees its child write elsewhere (#1123)', () => {
  const f = fixture(`
import { spawnSync } from 'node:child_process';
spawnSync('bash', ['-c', 'true']);
spawnSync('python3', ['-c', 'pass']);
`);
  const result = spawnSync(
    process.execPath,
    [
      tool,
      '--header',
      HEADER,
      '--out',
      'out/outer.json',
      '--log',
      'out/outer.log',
      '--',
      process.execPath,
      tool,
      '--header',
      HEADER,
      '--out',
      'out/trace.json',
      '--log',
      'out/run.log',
      '--',
      process.execPath,
      'probe.mjs',
    ],
    { cwd: f.root, encoding: 'utf8', env: { ...process.env, OUTSIDE: f.outside } },
  );
  assert.equal(result.status, 0, result.stderr);
  const inner = JSON.parse(readFileSync(join(f.root, 'out/trace.json'), 'utf8'));
  assert.equal(inner.nonNodeSpawns, 2, '#1123: the inner trace counts each spawn once');
  const outer = JSON.parse(readFileSync(join(f.root, 'out/outer.json'), 'utf8'));
  assert.deepEqual(
    outer.unobserved,
    [{ call: 'node-with-another-sink' }],
    '#1123: an outer trace of the same file counts the inner trace child that writes to another sink as unobserved',
  );
});

// #1123: a dispatcher (scripts/htyc.mjs) runs a module by setting process.argv and importing it. Under a trace of the
// same file that import loads the trace CLI as its own module and runs it, as a direct run does.
test('a dispatcher that imports this tool under a trace of the same file runs its CLI (#1123)', () => {
  const f = fixture(`
import { pathToFileURL } from 'node:url';
const [module, ...given] = process.argv.slice(2);
process.argv = [process.argv[0], module, ...given];
await import(pathToFileURL(module).href);
`);
  const { result, log } = run(f, [process.execPath, 'probe.mjs', tool, '--zz-1123']);
  assert.equal(
    result.status,
    2,
    `#1123: the dispatched trace CLI exits 2 for an unknown option; log: ${log}`,
  );
  assert.ok(
    String(log).split('\n').includes("Unknown option '--zz-1123'"),
    `#1123: the dispatched trace CLI names the option; log: ${log}`,
  );
});

// #1123: the trace leaves its own file out of the reads. A child that turns the preload URL into a path by text (as a
// stack or source map reader does with `file://`) keeps the URL query: that path is the trace's own file too. The tool
// copy is in the repository and runs with an env that passes no outer preload, so this preload is the one installed.
test('the reads leave out the trace file, also under its preload URL taken as text (#1123)', () => {
  const f = fixture(`
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const url = process.env.NODE_OPTIONS.split(' ')
  .find((option) => option.startsWith('--import='))
  .slice('--import='.length);
for (const path of [fileURLToPath(url), url.slice('file://'.length)]) {
  existsSync(path);
  try {
    readFileSync(path);
  } catch {}
}
readFileSync('data/a.txt');
`);
  mkdirSync(join(f.root, 'tools'));
  writeFileSync(join(f.root, 'tools/runner-read-trace.mjs'), readFileSync(tool));
  const result = spawnSync(
    process.execPath,
    [
      'tools/runner-read-trace.mjs',
      '--header',
      HEADER,
      '--out',
      'out/trace.json',
      '--log',
      'out/run.log',
      '--',
      process.execPath,
      'probe.mjs',
    ],
    { cwd: f.root, encoding: 'utf8', env: { PATH: process.env.PATH } },
  );
  assert.equal(result.status, 0, result.stderr);
  const trace = JSON.parse(readFileSync(join(f.root, 'out/trace.json'), 'utf8'));
  assert.deepEqual(kindsOf(trace, 'data/a.txt'), ['read']);
  assert.deepEqual(
    trace.reads.map((entry) => entry.path).filter((path) => path.startsWith('tools/')),
    [],
    '#1123: the trace leaves out its own file under the preload URL taken as text',
  );
});

test('globSync on a repository path and a worker thread are unobserved calls', () => {
  const trace = traced(
    run(
      fixture(`
import { globSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
globSync('data/*.txt');
globSync(process.env.OUTSIDE + '/*.txt');
await new Promise((done) => new Worker('1', { eval: true }).on('exit', done));
`),
    ),
  );
  // A glob outside the repository is no repository call; a worker has no path.
  assert.deepEqual(trace.unobserved, [
    { call: 'Worker' },
    { call: 'globSync', path: 'data/*.txt' },
  ]);
});

test('the wrapper exits with the command exit, writes the record log and binds argv and the log digest', () => {
  const f = fixture(`console.log('probe output line');\nprocess.exitCode = 3;\n`);
  const { result, trace, log } = run(f);
  assert.equal(result.status, 3, result.stderr);
  assert.ok(log, 'the wrapper writes the log');
  const lines = log.split('\n');
  assert.equal(lines[0], HEADER);
  assert.equal(lines[1], process.version);
  assert.ok(lines.includes('probe output line'), log);
  assert.equal(lines.filter(Boolean).at(-1), 'exit=3');
  assert.ok(trace, 'trace written');
  assert.equal(trace.header, HEADER);
  assert.deepEqual(trace.argv, [process.execPath, 'probe.mjs']);
  assert.equal(trace.log.path, 'out/run.log');
  assert.equal(
    trace.log.sha256,
    `sha256:${createHash('sha256')
      .update(readFileSync(join(f.root, 'out/run.log')))
      .digest('hex')}`,
  );
});

test('input errors exit 2 with the usage line or the header rule, without running a command', () => {
  const f = fixture(`import { writeFileSync } from 'node:fs';\nwriteFileSync('ran.txt', 'ran');\n`);
  const usage =
    'usage: runner-read-trace --header "<logHeader>" --out <trace.json> --log <log> [--root <repo>] -- <command> [args...]';
  const command = ['--', process.execPath, 'probe.mjs'];
  for (const [args, message] of [
    [['--out', 'out/t.json', '--log', 'out/l.log', ...command], usage],
    [['--header', HEADER, '--log', 'out/l.log', ...command], usage],
    [['--header', HEADER, '--out', 'out/t.json', ...command], usage],
    [['--header', HEADER, '--out', 'out/t.json', '--log', 'out/l.log', '--'], usage],
    [command, usage],
    [
      ['--header', 'no digest', '--out', 'out/t.json', '--log', 'out/l.log', ...command],
      '--header must be `<text> sha256:<64 lowercase hex>` (the digest is the last token)',
    ],
  ]) {
    const result = spawnSync(process.execPath, [tool, ...args], { cwd: f.root, encoding: 'utf8' });
    assert.equal(result.status, 2, `${args.join(' ')}: ${result.stderr}`);
    assert.equal(result.stderr.trim(), message, args.join(' '));
    assert.ok(!existsSync(join(f.root, 'ran.txt')), `${args.join(' ')}: the command did not run`);
  }
});

test('a bare node command and node children are node, and a child with its own env keeps the trace only with the preload', () => {
  const bare = traced(
    run(
      fixture(
        `import { spawnSync } from 'node:child_process';\nspawnSync('node', ['child.mjs'], { stdio: 'inherit' });\n`,
        { 'child.mjs': `import { readFileSync } from 'node:fs';\nreadFileSync('data/g.txt');\n` },
      ),
      ['node', 'probe.mjs'],
    ),
  );
  assert.equal(bare.nonNodeSpawns, 0);
  assert.deepEqual(kindsOf(bare, 'data/g.txt'), ['read']);
  const child = {
    'child.mjs': `import { readFileSync } from 'node:fs';\nreadFileSync('data/g.txt');\n`,
  };
  // An env that keeps NODE_OPTIONS keeps the preload: the child is traced.
  const kept = traced(
    run(
      fixture(
        `import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, ['child.mjs'], { env: { ...process.env } });\n`,
        child,
      ),
    ),
  );
  assert.deepEqual(kindsOf(kept, 'data/g.txt'), ['read']);
  assert.deepEqual(kept.unobserved, []);
  // An env without it: the child is not traced and the spawn is an unobserved call.
  const dropped = traced(
    run(
      fixture(
        `import { spawnSync } from 'node:child_process';\nspawnSync(process.execPath, ['child.mjs'], { env: { PATH: process.env.PATH } });\n`,
        child,
      ),
    ),
  );
  assert.deepEqual(kindsOf(dropped, 'data/g.txt'), []);
  assert.deepEqual(dropped.unobserved, [{ call: 'node-without-trace' }]);
  // An env that keeps the preload but names another sink or no root: the child's reads do not reach this trace.
  for (const env of [
    "{ ...process.env, KNU_RUNNER_READ_TRACE_DIR: mkdtempSync(join(tmpdir(), 'sink-')) }",
    '{ ...process.env, KNU_RUNNER_READ_TRACE_ROOT: undefined }',
  ]) {
    const elsewhere = traced(
      run(
        fixture(
          `import { spawnSync } from 'node:child_process';\nimport { mkdtempSync } from 'node:fs';\nimport { tmpdir } from 'node:os';\nimport { join } from 'node:path';\nspawnSync(process.execPath, ['child.mjs'], { env: ${env} });\n`,
          child,
        ),
      ),
    );
    assert.deepEqual(kindsOf(elsewhere, 'data/g.txt'), [], env);
    assert.deepEqual(
      elsewhere.unobserved,
      [{ call: 'node-with-another-sink' }],
      `P7③a review r1: a node child with another sink is unobserved (${env})`,
    );
  }
});

test('open is a read for a read flag only', () => {
  const files = Object.fromEntries(
    ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'].map((name) => [`data/${name}.txt`, `${name}\n`]),
  );
  const trace = traced(
    run(
      fixture(
        `
import { constants, openSync } from 'node:fs';
openSync('data/o1.txt');
openSync('data/o2.txt', 'r');
openSync('data/o3.txt', 'a');
openSync('data/o4.txt', constants.O_RDONLY);
openSync('data/o5.txt', constants.O_WRONLY);
openSync('data/o6.txt', constants.O_RDWR);
`,
        files,
      ),
    ),
  );
  const opened = trace.reads.map((entry) => entry.path).filter((path) => /data\/o\d/u.test(path));
  assert.deepEqual(opened, ['data/o1.txt', 'data/o2.txt', 'data/o4.txt', 'data/o6.txt']);
});

test('a part of the trace that is no JSON is left out and the other parts are merged', () => {
  const trace = traced(
    run(
      fixture(`
import { readFileSync, writeFileSync } from 'node:fs';
writeFileSync(process.env.KNU_RUNNER_READ_TRACE_DIR + '/0-partial.json', '{');
readFileSync('data/a.txt');
`),
    ),
  );
  assert.deepEqual(kindsOf(trace, 'data/a.txt'), ['read']);
});

test('the preload stays off without both trace variables', () => {
  const f = fixture(`import { readFileSync } from 'node:fs';\nreadFileSync('data/a.txt');\n`);
  const sink = realpathSync(mkdtempSync(join(tmpdir(), 'runner-read-trace-sink-only-')));
  temporary.push(sink);
  const result = spawnSync(process.execPath, ['--import', pathToFileURL(tool).href, 'probe.mjs'], {
    cwd: f.root,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, KNU_RUNNER_READ_TRACE_DIR: sink },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(sink), []);
});

test('the trace names the listings that read everything below a directory (R15-4)', () => {
  const trace = traced(
    run(
      fixture(
        `
import { execFileSync } from 'node:child_process';
import { opendirSync, readdir, readdirSync } from 'node:fs';
import { opendir, readdir as list } from 'node:fs/promises';
readdirSync('data');
readdirSync('one', { recursive: false });
readdirSync('two', { recursive: true, withFileTypes: true });
await list('three', { recursive: true });
opendirSync('four', { recursive: true }).closeSync();
await (await opendir('five', { recursive: true })).close();
await new Promise((done) => readdir('six', { recursive: true }, done));
await new Promise((done) => readdir('seven', done));
readdirSync('two');
readdirSync(process.env.OUTSIDE, { recursive: true });
execFileSync(process.execPath, ['child.mjs'], { stdio: 'inherit' });
`,
        {
          'child.mjs': `import { readdirSync } from 'node:fs';\nreaddirSync('eight', { recursive: true });\nreaddirSync('two', { recursive: true });\n`,
          ...Object.fromEntries(
            ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'].map((name) => [
              `${name}/x/y.txt`,
              'y\n',
            ]),
          ),
        },
      ),
    ),
  );
  assert.deepEqual(
    trace.recursiveLists,
    ['eight', 'five', 'four', 'six', 'three', 'two'],
    'R15-4: the recursive listings',
  );
  for (const name of ['data', 'one', 'two', 'three', 'seven', 'eight'])
    assert.deepEqual(kindsOf(trace, name), ['list'], name);
});

test('a trace without a recursive listing says so with an empty list (R15-4)', () => {
  const trace = traced(
    run(fixture(`import { readdirSync } from 'node:fs';\nreaddirSync('data');\n`)),
  );
  assert.deepEqual(trace.recursiveLists, [], 'R15-4: the empty list');
});
