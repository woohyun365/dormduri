// Review input watch: runs beside a review and reports the review's inputs that change while a reviewer reads them. It
// hashes the files it is given and nothing else: the read paths of a review inputs manifest (`<reviewId>.inputs.json`,
// its `files` keys and the pinned copies, its `copies` keys) and the files named on the command line. A manifest path is
// compared with the digest the manifest holds, so a change between the registration and the start of the watch counts, and
// by the definition the registration uses: the mode and the bytes of a file, the text of a link. A named file is compared
// with its bytes at the start. A manifest holds ignored files only, so name the tracked files under review as well. The
// output file of the watch is never on the list.
// A change stays in the record when the file is put back later: the reviewer may have read it in between. One undone
// between two readings (`--interval`) is not seen.
// Rules and usage: docs/development/agent-workflows/adapters/claude-same-host-review.md
//
// Usage: node scripts/agents/common/review-watch.mjs --out <file> --seconds <limit> [--until <file>]...
//          [--interval <seconds, default 5>] [--inputs <inputs.json>] [--root <repo>] [<file>...]
//          (-h, --help: the usage, exit 0)
// Ends when an --until file exists (after one comparison when it is there at the start, so give each round a new one), at
// the time limit, or on SIGINT, SIGTERM or SIGHUP. Every change is one stdout line
// (`changed <time> <path>`) as it is seen, and --out holds the whole record as JSON.
// Exit 0 = nothing changed, 1 = a listed file changed, 2 = input error (missing or unknown option, empty list, a named
// file that is not there or cannot be read, a manifest that cannot be read). Input errors never count as unchanged.

import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { readGitOutput } from './read-git.mjs';

class InputError extends Error {}

export const WATCH_SCHEMA = 'review-watch/v1';
const DEFAULT_INTERVAL = 5;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const DIGEST = /^sha256:[0-9a-f]{64}$/u;
const USAGE =
  'usage: review-watch --out <file> --seconds <limit> [--until <file>]... [--interval <seconds>] [--inputs <inputs.json>] [--root <repo>] [<file>...]';

const sha256 = (data) => `sha256:${createHash('sha256').update(data).digest('hex')}`;
// Both digests are null when there is no file to read.
const orNull = (digest) => (path) => {
  try {
    return digest(path);
  } catch {
    return null;
  }
};
const bytesDigest = orNull((path) => sha256(readFileSync(path)));
// The digest a review inputs manifest holds (claude-same-host-review.md): the registration of the host writes it, and a
// common script imports no host module, so the definition is repeated here and the test compares the two.
const inputDigest = orNull((path) => {
  const stat = lstatSync(path);
  const input = stat.isSymbolicLink()
    ? { link: readlinkSync(path) }
    : { mode: stat.mode & 0o777, bytes: sha256(readFileSync(path)) };
  return sha256(JSON.stringify(input));
});

// The read paths of a review inputs manifest with the digests it holds.
function manifestFiles(path) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new InputError(`${path}: ${error.message}`);
  }
  const files = [
    ...Object.entries(manifest?.files ?? {}),
    ...Object.entries(manifest?.copies ?? {}).map(([copy, value]) => [copy, value?.digest]),
  ];
  if (!files.length || !files.every(([, digest]) => DIGEST.test(digest)))
    throw new InputError(`${path}: a review inputs manifest names files or copies with digests`);
  return files;
}

function parseOptions(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: 'string' },
        seconds: { type: 'string' },
        until: { type: 'string', multiple: true },
        interval: { type: 'string' },
        inputs: { type: 'string' },
        root: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (error) {
    throw new InputError(`${error.message}\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  if (values.help) return values;
  if (!values.out || !values.seconds) throw new InputError(USAGE);
  const seconds = Number(values.seconds);
  const interval = values.interval === undefined ? DEFAULT_INTERVAL : Number(values.interval);
  for (const [name, value] of Object.entries({ seconds, interval }))
    if (!Number.isFinite(value) || value <= 0)
      throw new InputError(`--${name} must be a number above 0`);
  return { ...values, seconds, interval, until: values.until ?? [], named: positionals };
}

function rootOf(cwd, given) {
  const at = resolve(cwd, given ?? '.');
  try {
    return readGitOutput(at, ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trimEnd();
  } catch {
    throw new InputError(`${at} is not in a git repository; pass --root <repo>`);
  }
}

// The watched files by absolute path: the name to report, the digest to compare with and how to read it again.
function watchList({ cwd, root, out, inputs, named }) {
  const list = new Map();
  if (inputs)
    for (const [path, digest] of manifestFiles(resolve(cwd, inputs)))
      list.set(resolve(root, path), { path, digest, digestOf: inputDigest });
  for (const name of named) {
    const file = resolve(cwd, name);
    if (list.has(file) || file === out) continue;
    if (!existsSync(file) || !statSync(file).isFile())
      throw new InputError(`${name}: no such file to watch`);
    const inside = relative(root, file);
    const path = inside.startsWith('..') || isAbsolute(inside) ? file : inside;
    // Without a first digest every later reading would look the same: nothing the file does would be reported.
    const digest = bytesDigest(file);
    if (digest === null) throw new InputError(`${name}: the file cannot be read`);
    list.set(file, { path, digest, digestOf: bytesDigest });
  }
  list.delete(out);
  if (!list.size) throw new InputError(`no file to watch\n${USAGE}`);
  return list;
}

export async function main(
  argv,
  { cwd = process.cwd(), log = console.log, error = console.error } = {},
) {
  let signalled = false;
  const wake = new AbortController();
  const onSignal = () => {
    signalled = true;
    wake.abort();
  };
  for (const signal of SIGNALS) process.on(signal, onSignal);
  try {
    const options = parseOptions(argv);
    if (options.help) {
      log(USAGE);
      return 0;
    }
    const root = rootOf(cwd, options.root);
    const out = resolve(cwd, options.out);
    const until = options.until.map((path) => resolve(cwd, path));
    const list = watchList({ cwd, root, out, inputs: options.inputs, named: options.named });
    const started = Date.now();
    const end = started + options.seconds * 1000;
    const record = {
      schema: WATCH_SCHEMA,
      root,
      startedAt: new Date(started).toISOString(),
      endedAt: null,
      endedBy: null,
      files: list.size,
      changes: [],
    };
    const save = () => writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
    const compare = () => {
      const before = record.changes.length;
      for (const [file, entry] of list) {
        const digest = entry.digestOf(file);
        if (digest === entry.digest) continue;
        const at = new Date().toISOString();
        record.changes.push({ path: entry.path, at, from: entry.digest, to: digest });
        entry.digest = digest;
        log(`changed ${at} ${entry.path}`);
      }
      if (record.changes.length > before) save();
    };
    mkdirSync(dirname(out), { recursive: true });
    save();
    log(`watching ${list.size} files for ${options.seconds}s at most`);
    for (;;) {
      // The end is decided before the comparison, so the files are read once more after it.
      const ended = signalled
        ? 'signal'
        : until.some((path) => existsSync(path))
          ? 'until'
          : Date.now() >= end
            ? 'limit'
            : null;
      compare();
      if (ended) {
        record.endedBy = ended;
        break;
      }
      const wait = Math.min(options.interval * 1000, Math.max(end - Date.now(), 1));
      await sleep(wait, undefined, { signal: wake.signal }).catch(() => {});
    }
    record.endedAt = new Date().toISOString();
    save();
    log(
      `review-watch files=${record.files} changes=${record.changes.length} ended-by=${record.endedBy}`,
    );
    return record.changes.length ? 1 : 0;
  } catch (caught) {
    if (!(caught instanceof InputError)) throw caught;
    error(caught.message);
    return 2;
  } finally {
    for (const signal of SIGNALS) process.off(signal, onSignal);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.stack ?? error.message);
    process.exitCode = 2;
  }
}
