// Runner read trace: runs one runner record command, writes the record log itself and keeps beside it the repository
// paths the command's node processes read. A preload (this module under its own URL, loaded with `--import` through
// NODE_OPTIONS so every node child inherits it) wraps the read, list, exists and copy-source functions of `fs` and
// `fs/promises` and a module load hook. The directories listed with everything below them are named apart
// (`recursiveLists`). Spawns that are not node and calls it cannot observe (worker threads, `glob`, `watch`) are counted
// and listed, not followed. A spawn that is not node but whose reads its place and arguments fix outside the repository
// (the spawn location rule below) is counted apart as closed. The trace is input of an advisory warning
// (evidence-source-outside-read-paths) and of the evidence selector's closed tests. A call it knows it cannot see keeps a
// test open, but what a closed spawn reads by itself is not seen, and such a test can leave a pull request's CI run (the
// risk the spawn location rule below names).
// Rules and usage: docs/development/agent-workflows/review-criteria/README.md
//
// Usage: node scripts/agents/common/runner-read-trace.mjs --header "<logHeader>" --out <trace.json> --log <log>
//          [--root <repo>] -- <command> [args...]
// The log is the header, the `node --version` value, the command's stdout and stderr and `exit=<n>`. The exit is the
// command's (128 + signal number for a signal); 2 is an input error (missing option or command, header without a
// trailing `sha256:<64 hex>`, missing root), and no command runs then.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const TRACE_SCHEMA = 'runner-read-trace/v1';
const SINK = 'KNU_RUNNER_READ_TRACE_DIR';
const ROOT = 'KNU_RUNNER_READ_TRACE_ROOT';
const HEADER = /^\S.* sha256:[0-9a-f]{64}$/u;
const USAGE =
  'usage: runner-read-trace --header "<logHeader>" --out <trace.json> --log <log> [--root <repo>] -- <command> [args...]';
const selfPath = fileURLToPath(import.meta.url);

class InputError extends Error {}

// Node executables: the running one, and a bare or absolute `node`.
const isNode = (file) =>
  typeof file === 'string' &&
  (file === process.execPath || basename(file) === 'node' || basename(file) === 'node.exe');

// ---------------------------------------------------------------------------------------------------------------
// Spawn location rule (OSS-RL P7 ③a, Owner ③a readiness 1.1~1.3): a spawn that is not node is closed, counted apart
// (`closedSpawns`) instead of as a spawn the trace cannot follow (`nonNodeSpawns`), when its reads are fixed by places
// that are all outside the repository. The places are those of an executable in the place table (`git`: the directory
// it works in, its working directory changed by each `-C` in order, and its `--git-dir` and `--work-tree`; `diff` and
// `mkfifo`: the working directory) or the working directory of any executable whose real path is under the system
// temporary directory (a stub or wrapper a test fixture wrote, named git or not). Every condition
// holds: no shell (`shell` option, a shell name, `exec`), the executable's real path outside the repository, every place
// and every argument resolved from the last place outside the repository (neither inside it nor holding it), no argument
// naming the repository root, and no `GIT_` environment value pointing into it. What such an executable reads by itself
// beyond its places (a wrapper script's own reads) is not observed: the risk Owner ③a readiness 1.2·1.3 accepted, with
// the full run of every dev push as the safety net. Turning this one value off counts every spawn that is not node again.
export const SPAWN_LOCATION_RULE = true;
const SHELL_NAMES = new Set(['sh', 'bash', 'zsh', 'dash']);
const PLACE_TABLE = new Set(['git', 'diff', 'mkfifo']);

// The real path of a path, or of its nearest existing ancestor with the rest appended (a path not made yet).
function realOrNearest(path, realpath) {
  let head = path;
  const rest = [];
  for (;;) {
    try {
      return join(realpath(head), ...rest.reverse());
    } catch {
      const parent = dirname(head);
      if (parent === head) return path;
      rest.push(basename(head));
      head = parent;
    }
  }
}

// Neither inside the root nor holding it.
const apart = (path, root) => {
  const down = relative(root, path);
  const up = relative(path, root);
  const inside = down === '' || (!down.startsWith('..') && !isAbsolute(down));
  const holds = up === '' || (!up.startsWith('..') && !isAbsolute(up));
  return !inside && !holds;
};

const placeText = (value) =>
  typeof value === 'string' ? value : value instanceof URL ? fileURLToPath(value) : null;

// The executable a spawn runs: a path with a slash from the working directory, else the first PATH entry holding it.
function executablePath(file, cwd, env, exists) {
  if (file.includes('/')) return resolve(cwd, file);
  for (const dir of String(env?.PATH ?? '').split(':')) {
    if (!dir) continue;
    const candidate = resolve(cwd, dir, file);
    if (exists(candidate)) return candidate;
  }
  return null;
}

// The places of a git command: where it works (its working directory with each `-C <path>` of its global options, before
// the subcommand, resolved in order from the one before) and each `--git-dir` and `--work-tree` from where it stands.
// Git changes to the `-C` directory before it reads anything, so the place it works is the last one; its arguments
// resolve from there.
export function gitPlaces(args, cwd) {
  const named = [];
  let at = cwd;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (!arg.startsWith('-')) break;
    if (arg === '-C' && index + 1 < args.length) {
      at = resolve(at, args[index + 1]);
      index += 1;
    } else if ((arg === '--git-dir' || arg === '--work-tree') && index + 1 < args.length) {
      named.push(resolve(at, args[index + 1]));
      index += 1;
    } else if (arg.startsWith('--git-dir=') || arg.startsWith('--work-tree=')) {
      named.push(resolve(at, arg.slice(arg.indexOf('=') + 1)));
    } else if (arg === '-c' || arg === '--namespace' || arg === '--exec-path') index += 1;
  }
  return { places: [at, ...named], at };
}

// Whether a spawn that is not node is closed under the spawn location rule. `root` is the real repository root. A failure
// inside the rule keeps the spawn open.
export function spawnClosed(spawn) {
  try {
    return closedUnderRule(spawn);
  } catch {
    return false;
  }
}

function closedUnderRule({
  file,
  args = [],
  options = {},
  root,
  env = process.env,
  cwd = process.cwd(),
  temp = tmpdir(),
  realpath = fs.realpathSync.native ?? fs.realpathSync,
  exists = (path) => {
    try {
      return fs.statSync(path).isFile();
    } catch {
      return false;
    }
  },
}) {
  if (!SPAWN_LOCATION_RULE || typeof file !== 'string' || !root) return false;
  if (options?.shell) return false;
  const name = basename(file);
  if (SHELL_NAMES.has(name)) return false;
  const spawnEnv = options?.env ?? env;
  const workingText = placeText(options?.cwd);
  const working = resolve(cwd, workingText ?? '.');
  const executable = executablePath(file, working, spawnEnv, exists);
  if (executable === null) return false;
  const real = (path) => realOrNearest(path, realpath);
  const executableReal = real(executable);
  if (!apart(executableReal, root)) return false;
  const temporary = real(temp);
  const fromTemporary = relative(temporary, executableReal);
  const isTemporary = !fromTemporary.startsWith('..') && !isAbsolute(fromTemporary);
  if (!PLACE_TABLE.has(name) && !isTemporary) return false;
  const values = args.map((arg) => (typeof arg === 'string' ? arg : null));
  if (values.includes(null)) return false;
  const { places, at } =
    name === 'git' ? gitPlaces(values, working) : { places: [working], at: working };
  if (!places.every((place) => apart(real(place), root))) return false;
  if (values.some((arg) => arg.includes(root))) return false;
  for (const arg of values) {
    const value = arg.startsWith('-')
      ? arg.includes('=')
        ? arg.slice(arg.indexOf('=') + 1)
        : null
      : arg;
    if (value && !apart(real(resolve(at, value)), root)) return false;
  }
  for (const [key, value] of Object.entries(spawnEnv ?? {})) {
    if (!key.startsWith('GIT_') || typeof value !== 'string' || value === '') continue;
    if (value.includes(root) || !apart(real(resolve(at, value)), root)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Preload: installed when this module is loaded in a traced process (the sink variable is set and it is not the CLI).
function installPreload(rootDir) {
  const original = {
    realpathSync: fs.realpathSync.native ?? fs.realpathSync,
    writeFileSync: fs.writeFileSync,
    statSync: fs.statSync,
  };
  const reads = new Map();
  const unobserved = new Map();
  let nonNodeSpawns = 0;
  let closedSpawns = 0;
  const known = new Map();
  // The repository-relative path of an argument, or null outside the repository or for a descriptor.
  const repositoryPath = (value, base = process.cwd()) => {
    let text;
    if (typeof value === 'string') text = value;
    else if (value instanceof URL) text = value.protocol === 'file:' ? fileURLToPath(value) : null;
    else if (Buffer.isBuffer(value)) text = value.toString();
    else return null;
    if (text === null) return null;
    const absolute = resolve(base, text);
    if (known.has(absolute)) return known.get(absolute);
    let real = absolute;
    try {
      real = original.realpathSync(absolute);
    } catch {
      real = absolute;
    }
    const inside = relative(rootDir, real);
    const path = inside && !inside.startsWith('..') && !isAbsolute(inside) ? inside : null;
    known.set(absolute, path);
    return path;
  };
  // The module loader reads a module's source through fs; inside the load hook that read is the module load itself.
  let loading = 0;
  const loadingModule = (load) => {
    loading += 1;
    try {
      return load();
    } finally {
      loading -= 1;
    }
  };
  // The trace's own file is no read of the command, also as the preload URL a child turns into a path by text (a stack or
  // source map reader keeps the query after `file://`).
  const self = relative(rootDir, selfPath);
  const record = (kind, value, base) => {
    if (loading > 0 && kind !== 'module') return;
    const path = repositoryPath(value, base);
    if (path === null || path === self || path === `${self}${PRELOAD_QUERY}`) return;
    if (!reads.has(path)) reads.set(path, new Set());
    reads.get(path).add(kind);
    return path;
  };
  // The directories listed with everything below them (`recursive`): Node reads those below inside itself, so no listing
  // of theirs is in the trace.
  const recursiveLists = new Set();
  const listed = (value, options) => {
    const path = record('list', value);
    if (path !== undefined && options?.recursive) recursiveLists.add(path);
  };
  const unobservedCall = (call, value, base) => {
    const path = value === undefined ? undefined : repositoryPath(value, base);
    if (value !== undefined && path === null) return;
    unobserved.set(`${call}\0${path ?? ''}`, path === undefined ? { call } : { call, path });
  };
  const wrap = (target, name, before) => {
    const fn = target[name];
    if (typeof fn !== 'function') return;
    target[name] = function traced(...args) {
      try {
        before(...args);
      } catch {
        // A trace failure never changes the traced call.
      }
      return fn.apply(this, args);
    };
  };
  const readFlags = (flags) =>
    flags === undefined ||
    (typeof flags === 'string' && flags.startsWith('r')) ||
    (typeof flags === 'number' && (flags & 3) !== 1);
  for (const target of [fs, fs.promises]) {
    for (const name of ['readFile', 'readFileSync', 'createReadStream'])
      wrap(target, name, (path) => record('read', path));
    for (const name of ['open', 'openSync'])
      wrap(target, name, (path, flags) => {
        if (readFlags(flags)) record('read', path);
      });
    for (const name of ['readdir', 'readdirSync', 'opendir', 'opendirSync'])
      wrap(target, name, listed);
    for (const name of [
      'exists',
      'existsSync',
      'stat',
      'statSync',
      'lstat',
      'lstatSync',
      'access',
      'accessSync',
    ])
      wrap(target, name, (path) => record('exists', path));
    for (const name of ['copyFile', 'copyFileSync', 'cp', 'cpSync'])
      wrap(target, name, (path) => record('copy', path));
    for (const name of ['glob', 'globSync'])
      wrap(target, name, (pattern, options) => {
        const base = typeof options?.cwd === 'string' ? options.cwd : process.cwd();
        for (const one of Array.isArray(pattern) ? pattern : [pattern])
          unobservedCall(name, one, base);
      });
    for (const name of ['watch', 'watchFile'])
      wrap(target, name, (path) => unobservedCall(name, path));
  }
  return {
    record,
    loadingModule,
    unobservedCall,
    reads,
    recursiveLists,
    unobserved,
    original,
    count: () => (nonNodeSpawns += 1),
    countClosed: () => (closedSpawns += 1),
    state: () => nonNodeSpawns,
    closedState: () => closedSpawns,
    // The rule's file checks use the unwrapped functions, so they record no read of their own.
    closed: (file, args, options) =>
      spawnClosed({
        file,
        args,
        options,
        root: rootDir,
        realpath: original.realpathSync,
        exists: (path) => {
          try {
            return original.statSync(path).isFile();
          } catch {
            return false;
          }
        },
      }),
  };
}

// One preload per process: a second copy of this module at another path (an outer trace around a test that starts its
// own trace) would wrap the same functions again and count every spawn twice.
const PRELOAD_MARK = Symbol.for('knu.runner-read-trace.preload');

// The preload is this file under its own URL. The module map keys a module by its URL, so the preload instance never
// passes the CLI check below, and the CLI of a trace started under a trace of the same file (a dev push run traces each
// test of its own checkout, OSS-RL P7 ③a goal 3) or imported by a dispatcher (scripts/htyc.mjs) is another instance that
// runs after every preload is in place (#1123).
const PRELOAD_QUERY = '?preload';

async function preload() {
  const sinkDir = process.env[SINK];
  const rootDir = process.env[ROOT];
  if (!sinkDir || !rootDir || globalThis[PRELOAD_MARK]) return;
  globalThis[PRELOAD_MARK] = true;
  const trace = installPreload(rootDir);
  const { default: childProcess } = await import('node:child_process');
  const { default: workerThreads } = await import('node:worker_threads');
  const moduleApi = await import('node:module');
  // A node child without this preload in its NODE_OPTIONS is not traced, and one whose env names another sink or root (an
  // inner trace's child) writes its reads elsewhere: both are unobserved calls. Node refuses options that are no object,
  // so the env of any other value is no environment.
  const childEnvironment = (options) => options?.env;
  const nodeChild = (env) => {
    if (env === undefined) return;
    if (!String(env?.NODE_OPTIONS ?? '').includes(pathToFileURL(selfPath).href))
      trace.unobservedCall('node-without-trace');
    else if (env?.[SINK] !== sinkDir || env?.[ROOT] !== rootDir)
      trace.unobservedCall('node-with-another-sink');
  };
  const spawnOf = (file, args, options) => {
    const opts = Array.isArray(args) ? options : args;
    if (opts?.shell) return trace.count();
    if (isNode(file)) return nodeChild(childEnvironment(opts));
    if (trace.closed(file, Array.isArray(args) ? args : [], opts ?? {})) return trace.countClosed();
    trace.count();
  };
  const wrapChild = (name, before) => {
    const fn = childProcess[name];
    childProcess[name] = function traced(...args) {
      try {
        before(...args);
      } catch {
        // A trace failure never changes the spawn.
      }
      return fn.apply(this, args);
    };
  };
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) wrapChild(name, spawnOf);
  for (const name of ['exec', 'execSync']) wrapChild(name, () => trace.count());
  wrapChild('fork', (path, args, options) =>
    nodeChild(childEnvironment(Array.isArray(args) ? options : args)),
  );
  const OriginalWorker = workerThreads.Worker;
  workerThreads.Worker = class TracedWorker extends OriginalWorker {
    constructor(...args) {
      trace.unobservedCall('Worker');
      super(...args);
    }
  };
  if (typeof moduleApi.registerHooks === 'function')
    moduleApi.registerHooks({
      load(url, context, nextLoad) {
        if (url.startsWith('file:')) trace.record('module', new URL(url));
        return trace.loadingModule(() => nextLoad(url, context));
      },
    });
  else trace.unobservedCall('module-load-hook');
  moduleApi.syncBuiltinESMExports();
  process.on('exit', () => {
    const value = {
      reads: Object.fromEntries([...trace.reads].map(([path, kinds]) => [path, [...kinds]])),
      recursiveLists: [...trace.recursiveLists],
      unobserved: [...trace.unobserved.values()],
      nonNodeSpawns: trace.state(),
      closedSpawns: trace.closedState(),
    };
    try {
      trace.original.writeFileSync(
        join(sinkDir, `${process.pid}-${randomUUID()}.json`),
        JSON.stringify(value),
      );
    } catch {
      // A process that cannot write its part leaves its reads out of the trace.
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// CLI.
function gitRoot(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    throw new InputError(`${cwd} is not in a git repository; pass --root <repo>`);
  }
}

function parseOptions(argv) {
  const at = argv.indexOf('--');
  const own = at < 0 ? argv : argv.slice(0, at);
  const command = at < 0 ? [] : argv.slice(at + 1);
  let values;
  try {
    ({ values } = parseArgs({
      args: own,
      options: {
        header: { type: 'string' },
        out: { type: 'string' },
        log: { type: 'string' },
        root: { type: 'string' },
      },
    }));
  } catch (error) {
    throw new InputError(`${error.message}\n${USAGE}`);
  }
  if (!values.header || !values.out || !values.log || command.length === 0)
    throw new InputError(USAGE);
  if (!HEADER.test(values.header))
    throw new InputError(
      '--header must be `<text> sha256:<64 lowercase hex>` (the digest is the last token)',
    );
  return { ...values, command };
}

function merge(sinkDir) {
  const reads = new Map();
  const recursiveLists = new Set();
  const unobserved = new Map();
  let nonNodeSpawns = 0;
  let closedSpawns = 0;
  // In name order, so the merge reads the parts the same way on every file system.
  for (const name of fs.readdirSync(sinkDir).sort()) {
    let part;
    try {
      part = JSON.parse(fs.readFileSync(join(sinkDir, name), 'utf8'));
    } catch {
      continue;
    }
    for (const [path, kinds] of Object.entries(part.reads ?? {})) {
      if (!reads.has(path)) reads.set(path, new Set());
      for (const kind of kinds) reads.get(path).add(kind);
    }
    for (const path of part.recursiveLists ?? []) recursiveLists.add(path);
    for (const entry of part.unobserved ?? [])
      unobserved.set(`${entry.call}\0${entry.path ?? ''}`, entry);
    nonNodeSpawns += Number.isInteger(part.nonNodeSpawns) ? part.nonNodeSpawns : 0;
    closedSpawns += Number.isInteger(part.closedSpawns) ? part.closedSpawns : 0;
  }
  return {
    reads: [...reads.keys()].sort().map((path) => ({ path, kinds: [...reads.get(path)].sort() })),
    recursiveLists: [...recursiveLists].sort(),
    unobserved: [...unobserved.keys()].sort().map((key) => unobserved.get(key)),
    nonNodeSpawns,
    closedSpawns,
  };
}

export function main(argv, { cwd = process.cwd(), error = console.error } = {}) {
  let options;
  let root;
  try {
    options = parseOptions(argv);
    try {
      root = fs.realpathSync(options.root ? resolve(cwd, options.root) : gitRoot(cwd));
    } catch (caught) {
      if (caught instanceof InputError) throw caught;
      throw new InputError(`${options.root}: no such directory`);
    }
  } catch (caught) {
    if (!(caught instanceof InputError)) throw caught;
    error(caught.message);
    return 2;
  }
  const logPath = resolve(cwd, options.log);
  const outPath = resolve(cwd, options.out);
  const sinkDir = fs.mkdtempSync(join(tmpdir(), 'runner-read-trace-sink-'));
  const [file, ...args] = options.command;
  // The command itself is a spawn of this wrapper: one that is not node reads outside the trace.
  const topNonNode = isNode(file) ? 0 : 1;
  fs.writeFileSync(logPath, `${options.header}\n${process.version}\n`);
  const fd = fs.openSync(logPath, 'a');
  let exit;
  try {
    const preloadOption = `--import=${pathToFileURL(selfPath).href}${PRELOAD_QUERY}`;
    const run = spawnSync(file, args, {
      cwd,
      stdio: ['ignore', fd, fd],
      env: {
        ...process.env,
        NODE_OPTIONS: [process.env.NODE_OPTIONS, preloadOption].filter(Boolean).join(' '),
        [SINK]: sinkDir,
        [ROOT]: root,
      },
    });
    if (run.error) {
      fs.writeSync(fd, `runner-read-trace: ${run.error.message}\n`);
      exit = 127;
    } else exit = run.status ?? 128 + (constants.signals[run.signal] ?? 0);
  } finally {
    fs.closeSync(fd);
  }
  const text = fs.readFileSync(logPath, 'utf8');
  fs.writeFileSync(logPath, `${text.endsWith('\n') ? text : `${text}\n`}exit=${exit}\n`);
  const merged = merge(sinkDir);
  fs.rmSync(sinkDir, { recursive: true, force: true });
  const bytes = fs.readFileSync(logPath);
  const trace = {
    schema: TRACE_SCHEMA,
    header: options.header,
    argv: options.command,
    log: {
      path: relative(root, fs.realpathSync(logPath)),
      sha256: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
    },
    reads: merged.reads,
    recursiveLists: merged.recursiveLists,
    nonNodeSpawns: merged.nonNodeSpawns + topNonNode,
    closedSpawns: merged.closedSpawns,
    unobserved: merged.unobserved,
  };
  fs.writeFileSync(outPath, `${JSON.stringify(trace, null, 2)}\n`);
  return exit;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.stack ?? error.message);
    process.exitCode = 2;
  }
} else if (process.env[SINK]) await preload();
