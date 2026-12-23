// Open review packet check: lists the review packets whose inputs manifest binds the given paths and whether each is
// still open by the same-host review rule, so a `.plans` promote or status correction does not rewrite a file an open
// review is bound to. The check reads the packet directory and the native registry and writes nothing. The review index
// below is written by the registration and the settlement.
// Rule: docs/development/agent-workflows/adapters/claude-same-host-review.md (정산 결과 파일과 packet 닫힘)
//
// A packet binds a path when a `files` key or a `copies[*].original` of `<reviewId>.inputs.json` is that path or lies
// under it. Its basis task is the latest-issued `knu_reviewer` task of this checkout (`record.root`) that points at the
// packet (a Parent reviewer by its prompt line `KNU_REVIEW_PACKET_FILE:`, a native subject reviewer by the packet id
// `review-<reviewId>`) and has no `observation-error.json`. States:
//   not-open                 no basis task
//   closed                   `<reviewId>.settled.json` names the basis task, or (without `<reviewId>.open.json`) the
//                            basis task has `completion.json`
//   open-expired-unlaunched  the basis task expired without `launch.json`/`attempt.json`: it can no longer be
//                            dispatched, so it is counted apart and does not block
//   open                     any other basis task; `confirmPending: true` when the basis task's PASS waits for the
//                            Parent's confirmation (`<reviewId>.confirm.json` names it), which still blocks
//   open-unreadable-inputs   an open packet whose manifest cannot be read, listed for every path since it may bind it
//
// The file guard asks the same question for one path on every save (openPacketBinding), so it reads the records of the
// open packets only (OSS-RL P11, umbrella D-OSS-42) and finds them by the review index: empty files under
// `<registry>/review-tasks/<digest of the checkout path>/` whose names are all they hold. The folder is per checkout path
// because "reviews no packet here" is only true at that path.
//   <taskId>.<reviewId>.<issued ms>.<expires ms|never>   a reviewer task of this checkout and its packet
//   <taskId>.none                                        a task that reviews no packet of this checkout
//   <taskId>.<reviewId>.closed.<written ns>              the task the packet's closing record of that write time names
// Registration writes the names after the task record and fills the ones older records lack (noteReviewTasks), and
// settlement writes the closed name after the closing record (noteReviewClosed). A name that cannot be written is left
// out, never an error of the registration or settlement. A task without a name is read as before, so a missing or broken
// index only costs reads. The folder may be deleted: the next registration makes and fills it again.
//
// Usage: node scripts/agents/claude/review-packet-open.mjs --paths <path>[,<path>...] [--paths ...] [--root <repo>]
//          [--now <ISO time>] [--json]
// An unreadable registry task record may be the basis task of any packet, so it blocks too (summary `blocking`).
// Exit 0 = nothing blocks, 1 = an open packet binds a path (open or open-unreadable-inputs) or a registry task record
// cannot be read, 2 = input error
// (missing or empty --paths, path outside the repository, invalid --now, missing root, unknown option, positional
// argument). Input errors never count as a pass.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { resolveArtifactPath } from '../../artifacts/paths.mjs';

class InputError extends Error {}

const USAGE =
  'usage: review-packet-open --paths <path>[,<path>...] [--paths ...] [--root <repo>] [--now <ISO time>] [--json]';
// The same packet line and packet id shapes the review ledger source reads.
const PACKET_LINE = /^KNU_REVIEW_PACKET_FILE:\s*\S*?([a-z0-9]{8}-[a-f0-9]{8})\.json\s/gmu;
const PACKET_ID = /^review-([a-z0-9]{8}-[a-f0-9]{8})$/u;
const INPUTS = '.inputs.json';
const REVIEWER_ROLE = 'knu_reviewer';
// The registry folder of the review index. It is no task, so a reader of the task directories passes it over.
export const REVIEW_INDEX = 'review-tasks';
const TASK_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
// Up to fourteen digits of milliseconds are a four-digit year, which sorts as text.
const INDEX_NAME =
  /^(?<taskId>[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.(?:none|(?<reviewId>[a-z0-9]{8}-[a-f0-9]{8})\.(?:closed\.(?<written>\d{1,20})|(?<issued>\d{1,14})\.(?<expires>\d{1,14}|never)))$/u;

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

// The task directories of a registry, in name order: it keeps the output and the counts independent of the file system's
// listing order.
function taskDirectories(registry) {
  if (!isDirectory(registry)) return [];
  return readdirSync(registry, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map(({ name }) => name)
    .sort((left, right) => left.localeCompare(right));
}

const hasRecord = (registry, taskId) => existsSync(join(registry, taskId, 'task.json'));

// What a task record says about the packets of this checkout: the ones it reviews (`reviewIds`, none for another role or
// another checkout) with its issue time and expiry, or `unreadable`. Null without a record.
function reviewsOf(root, registry, taskId) {
  if (!hasRecord(registry, taskId)) return null;
  let record;
  try {
    ({ record } = readJson(join(registry, taskId, 'task.json')));
    if (!record || typeof record !== 'object') throw new Error('no record');
  } catch {
    return { unreadable: true, reviewIds: new Set() };
  }
  const request = record.input?.nativeRequest ?? {};
  if (request.task?.role !== REVIEWER_ROLE) return { reviewIds: new Set() };
  if (record.root !== root) return { foreign: true, reviewIds: new Set() };
  const reviewIds = new Set(
    [...String(record.prompt ?? '').matchAll(PACKET_LINE)].map(([, reviewId]) => reviewId),
  );
  const packetId = PACKET_ID.exec(record.independentReview?.packet?.packetId ?? '')?.[1];
  if (packetId) reviewIds.add(packetId);
  return {
    reviewIds,
    issuedAt: request.issuedAt ?? null,
    expiresAt: Date.parse(request.expiresAt ?? ''),
  };
}

// One reviewer task as the basis rule reads it: issue time, expiry and the marker files of its directory.
function taskState(registry, taskId, { issuedAt, expiresAt }, now) {
  const has = (name) => existsSync(join(registry, taskId, name));
  return {
    taskId,
    issuedAt,
    invalid: has('observation-error.json'),
    completed: has('completion.json'),
    launched: has('launch.json') || has('attempt.json'),
    expired: !Number.isNaN(expiresAt) && expiresAt < now,
  };
}

function collect(byReview, reviewId, value) {
  if (!byReview.has(reviewId)) byReview.set(reviewId, []);
  byReview.get(reviewId).push(value);
}

// Reviewer tasks of this checkout per review id.
function reviewerTasks(root, registry, now) {
  const byReview = new Map();
  const counts = { unreadableTasks: 0, foreignTasks: 0 };
  for (const taskId of taskDirectories(registry)) {
    const reviews = reviewsOf(root, registry, taskId);
    if (reviews?.unreadable) counts.unreadableTasks += 1;
    if (reviews?.foreign) counts.foreignTasks += 1;
    if (!reviews?.reviewIds.size) continue;
    const task = taskState(registry, taskId, reviews, now);
    for (const reviewId of reviews.reviewIds) collect(byReview, reviewId, task);
  }
  return { byReview, counts };
}

function basisTask(tasks) {
  return (
    tasks
      .filter((task) => !task.invalid)
      .sort(
        (left, right) =>
          (left.issuedAt ?? '').localeCompare(right.issuedAt ?? '') ||
          left.taskId.localeCompare(right.taskId),
      )
      .at(-1) ?? null
  );
}

// The task the closing record of a packet names, or null without a readable one.
function settledTask(packets, reviewId) {
  try {
    return readJson(join(packets, `${reviewId}.settled.json`)).taskId ?? null;
  } catch {
    return null;
  }
}

// When the closing record of a packet was last written, or null without one. A closed name carries it, so the name stands
// for that record only: one written since, by a settlement that left no name or by hand, is read.
function closingTime(packets, reviewId) {
  try {
    return String(statSync(join(packets, `${reviewId}.settled.json`), { bigint: true }).mtimeNs);
  } catch {
    return null;
  }
}

function packetState(packets, reviewId, basis) {
  if (!basis) return { state: 'not-open', openRecord: null, settledBy: null };
  const openRecord = existsSync(join(packets, `${reviewId}.open.json`));
  const settledBy = settledTask(packets, reviewId);
  if (settledBy === basis.taskId || (!openRecord && basis.completed))
    return { state: 'closed', openRecord, settledBy };
  if (!basis.launched && basis.expired)
    return { state: 'open-expired-unlaunched', openRecord, settledBy };
  let pendingTask = null;
  try {
    pendingTask = readJson(join(packets, `${reviewId}.confirm.json`)).taskId;
  } catch {
    pendingTask = null;
  }
  return {
    state: 'open',
    openRecord,
    settledBy,
    ...(pendingTask === basis.taskId ? { confirmPending: true } : {}),
  };
}

function boundKeys(manifest) {
  const keys = new Set(
    manifest.files && typeof manifest.files === 'object' ? Object.keys(manifest.files) : [],
  );
  for (const copy of Object.values(manifest.copies ?? {}))
    if (typeof copy?.original === 'string') keys.add(copy.original);
  return keys;
}

const binds = (key, path) => path === '' || key === path || key.startsWith(`${path}/`);

// The review ids of the packets with an inputs manifest, in name order.
function packetIds(packets) {
  if (!isDirectory(packets)) return [];
  return readdirSync(packets)
    .filter((name) => name.endsWith(INPUTS))
    .sort()
    .map((name) => name.slice(0, -INPUTS.length));
}

const stateDirectories = (root) => ({
  packets: resolveArtifactPath(root, ['claude-review-packets'], {}),
  registry: resolveArtifactPath(root, ['claude-native'], {}),
});

const indexDirectory = (root, registry) =>
  join(registry, REVIEW_INDEX, createHash('sha256').update(root).digest('hex').slice(0, 16));

// The names of the review index: per task the packets it reviews, and per packet its closed names. Without a readable
// folder there are none.
function readIndex(root, registry) {
  const index = { directory: indexDirectory(root, registry), tasks: new Map(), closed: new Map() };
  let names;
  try {
    names = readdirSync(index.directory);
  } catch {
    return index;
  }
  for (const name of names) {
    const { taskId, reviewId, written, issued, expires } = INDEX_NAME.exec(name)?.groups ?? {};
    if (taskId === undefined) continue;
    if (written !== undefined) {
      collect(index.closed, reviewId, { name, taskId, written });
      continue;
    }
    if (!index.tasks.has(taskId)) index.tasks.set(taskId, []);
    if (reviewId === undefined) continue;
    index.tasks.get(taskId).push({
      reviewId,
      issuedAt: new Date(Number(issued)).toISOString(),
      expiresAt: expires === 'never' ? NaN : Number(expires),
    });
  }
  return index;
}

// The packets the index and the marker files leave open, in name order, each with its reviewer tasks. Only a task without
// a name has its record read. A packet is passed over when its basis task is gone, closed it, completed it without an open
// record or can no longer be called.
function packetsLeftOpen({ root, packets, registry, now }) {
  // The names are listed first: a task registered in between is then read, not missed.
  const index = readIndex(root, registry);
  const byReview = new Map();
  for (const taskId of taskDirectories(registry)) {
    let reviews = index.tasks.get(taskId);
    const read = reviews === undefined;
    if (read) {
      const record = reviewsOf(root, registry, taskId);
      reviews = [...(record?.reviewIds ?? [])].map((reviewId) => ({ ...record, reviewId }));
    } else if (reviews.length && !hasRecord(registry, taskId)) continue;
    for (const review of reviews)
      collect(byReview, review.reviewId, { ...taskState(registry, taskId, review, now), read });
  }
  const has = (reviewId, name) => existsSync(join(packets, `${reviewId}.${name}.json`));
  const closedByName = (reviewId, basis) => {
    const written = closingTime(packets, reviewId);
    return (index.closed.get(reviewId) ?? []).some(
      (closed) => closed.taskId === basis.taskId && closed.written === written,
    );
  };
  return packetIds(packets)
    .map((reviewId) => ({ reviewId, tasks: byReview.get(reviewId) ?? [] }))
    .filter(({ reviewId, tasks }) => {
      const basis = basisTask(tasks);
      return !(
        basis === null ||
        closedByName(reviewId, basis) ||
        (basis.completed && !has(reviewId, 'open')) ||
        (basis.expired && !basis.launched)
      );
    });
}

// The open packet that binds a path of this checkout, first by name, or null: its review id, its basis task and whether
// its inputs manifest could be read. The index only says which packets to look at. One that binds the path is judged by
// its task records and packetState, as checkOpenPackets judges it. A PASS that waits for the Parent's confirmation does
// not hold a write back.
export function openPacketBinding({ root, path, now = Date.now() }) {
  const { packets, registry } = stateDirectories(root);
  for (const { reviewId, tasks } of packetsLeftOpen({ root, packets, registry, now })) {
    let readable = true;
    try {
      const keys = boundKeys(readJson(join(packets, `${reviewId}${INPUTS}`)));
      if (![...keys].some((key) => binds(key, path))) continue;
    } catch {
      readable = false;
    }
    const recorded = tasks.flatMap((task) => {
      if (task.read) return [task];
      const record = reviewsOf(root, registry, task.taskId);
      return record?.reviewIds.has(reviewId) ? [taskState(registry, task.taskId, record, now)] : [];
    });
    const basis = basisTask(recorded);
    const { state, confirmPending } = packetState(packets, reviewId, basis);
    if (state === 'open' && !confirmPending) return { reviewId, taskId: basis.taskId, readable };
  }
  return null;
}

// The review index to write to, with the names it holds. Its folder is made when missing. Anything else in the place of
// the folder is removed first, a link and not what it points at: no name can be written there.
function writableIndex(root, registry) {
  const directory = indexDirectory(root, registry);
  for (const path of [resolve(directory, '..'), directory]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === false) rmSync(path);
    mkdirSync(path, { recursive: true, mode: 0o700 });
  }
  return readIndex(root, registry);
}

const writeName = (directory, name) => writeFileSync(join(directory, name), '', { mode: 0o600 });

// Leaves one closed name of a packet, the one of its closing record now (none without a record that names a task). The
// time is taken before the read: a record written in between does not match the name.
function writeClosedName({ directory, closed }, packets, reviewId) {
  const written = closingTime(packets, reviewId);
  const taskId = written === null ? null : settledTask(packets, reviewId);
  const name = TASK_ID.test(taskId) ? `${taskId}.${reviewId}.closed.${written}` : null;
  for (const other of closed.get(reviewId) ?? [])
    if (other.name !== name) rmSync(join(directory, other.name), { force: true });
  if (name !== null) writeName(directory, name);
}

// The index name of a task record, or null for one a name cannot stand for: more than one packet, or times that do not
// come back the same.
function taskName(taskId, { reviewIds, issuedAt, expiresAt }) {
  if (reviewIds.size === 0) return `${taskId}.none`;
  const issued = Date.parse(issuedAt);
  const name = `${taskId}.${[...reviewIds].join('.')}.${issued}.${Number.isNaN(expiresAt) ? 'never' : expiresAt}`;
  return INDEX_NAME.test(name) && new Date(issued).toISOString() === issuedAt ? name : null;
}

// Names the tasks of the registry the index does not name yet (the task just registered, and records from before the
// index or of code without it), then the closed packets it still counts as open. Named records are not read again. It
// never fails: without a name the file guard reads the record.
export function noteReviewTasks(root) {
  try {
    const { packets, registry } = stateDirectories(root);
    const index = writableIndex(root, registry);
    for (const taskId of taskDirectories(registry)) {
      if (!TASK_ID.test(taskId) || index.tasks.has(taskId)) continue;
      const record = reviewsOf(root, registry, taskId);
      const name = record === null || record.unreadable ? null : taskName(taskId, record);
      if (name === null) continue;
      // The closed name of its packet first: the code that registered it may have settled the packet too.
      for (const reviewId of record.reviewIds) writeClosedName(index, packets, reviewId);
      writeName(index.directory, name);
    }
    const now = Date.now();
    const { closed, directory } = readIndex(root, registry);
    for (const { reviewId } of packetsLeftOpen({ root, packets, registry, now }))
      writeClosedName({ directory, closed }, packets, reviewId);
  } catch {
    // The task is registered; the file guard reads the records without a name.
  }
}

// Names the task of the closing record a settlement just wrote. It never fails, as noteReviewTasks.
export function noteReviewClosed(root, reviewId) {
  try {
    const { packets, registry } = stateDirectories(root);
    writeClosedName(writableIndex(root, registry), packets, reviewId);
  } catch {
    // The packet is closed; the file guard reads its closing record.
  }
}

// `packets` and `registry` name other directories of the same kinds: the move tool reads them at their place before
// a move bundle (scripts/artifacts/workspace-move.mjs).
export function checkOpenPackets({
  root,
  paths,
  now = Date.now(),
  packets = stateDirectories(root).packets,
  registry = stateDirectories(root).registry,
}) {
  const { byReview, counts } = reviewerTasks(root, registry, now);
  const listed = [];
  let unreadableInputs = 0;
  for (const reviewId of packetIds(packets)) {
    const tasks = byReview.get(reviewId) ?? [];
    const basis = basisTask(tasks);
    const status = packetState(packets, reviewId, basis);
    let keys = null;
    try {
      keys = boundKeys(readJson(join(packets, `${reviewId}${INPUTS}`)));
    } catch {
      unreadableInputs += 1;
    }
    let boundPaths = null;
    if (keys) {
      boundPaths = paths.filter((path) => [...keys].some((key) => binds(key, path)));
      if (boundPaths.length === 0) continue;
    } else if (status.state !== 'open') continue;
    listed.push({
      reviewId,
      state: keys ? status.state : 'open-unreadable-inputs',
      boundPaths,
      openRecord: status.openRecord,
      settledBy: status.settledBy,
      ...(status.confirmPending ? { confirmPending: true } : {}),
      basisTask: basis && {
        taskId: basis.taskId,
        issuedAt: basis.issuedAt,
        launched: basis.launched,
        completed: basis.completed,
        expired: basis.expired,
      },
      tasks: tasks.length,
      invalidTasks: tasks.filter((task) => task.invalid).length,
    });
  }
  const count = (...states) => listed.filter(({ state }) => states.includes(state)).length;
  return {
    summary: {
      packets: listed.length,
      open: count('open', 'open-unreadable-inputs'),
      blocking: count('open', 'open-unreadable-inputs') > 0 || counts.unreadableTasks > 0,
      expiredUnlaunched: count('open-expired-unlaunched'),
      closed: count('closed'),
      notOpen: count('not-open'),
      unreadableInputs,
      ...counts,
    },
    packets: listed,
  };
}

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
  try {
    return parseArgs({
      args: argv,
      options: {
        paths: { type: 'string', multiple: true },
        root: { type: 'string' },
        now: { type: 'string' },
        json: { type: 'boolean' },
      },
    }).values;
  } catch (error) {
    throw new InputError(`${error.message}\n${USAGE}`);
  }
}

// Repository-relative paths with `/` separators; `.` is the whole repository.
function repositoryPaths(root, values) {
  const paths = values.flatMap((value) => value.split(',')).map((value) => value.trim());
  if (paths.length === 0 || paths.some((path) => path === '')) throw new InputError(USAGE);
  return paths.map((path) => {
    const inside = relative(root, resolve(root, path));
    if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside))
      throw new InputError(`${path}: outside the repository ${root}`);
    return inside.split(sep).join('/');
  });
}

function format(result) {
  const lines = result.packets.map(
    ({ reviewId, state, boundPaths, basisTask: basis, confirmPending }) =>
      `${reviewId}\t${state}\t${boundPaths?.join(',') ?? '(unreadable inputs)'}\tbasis ${basis?.taskId ?? 'none'}${confirmPending ? '\tconfirm pending' : ''}`,
  );
  lines.push(
    Object.entries(result.summary)
      .map(([key, value]) => `${key} ${value}`)
      .join(' '),
  );
  return lines.join('\n');
}

export function main(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  try {
    const values = parseOptions(argv);
    if (!values.paths?.length) throw new InputError(USAGE);
    const given = values.root ? resolve(cwd, values.root) : gitRoot(cwd);
    if (!isDirectory(given)) throw new InputError(`${given}: no such directory`);
    const root = realpathSync(given);
    const now = values.now === undefined ? Date.now() : Date.parse(values.now);
    if (Number.isNaN(now)) throw new InputError(`--now ${values.now}: not an ISO time`);
    const result = checkOpenPackets({ root, paths: repositoryPaths(root, values.paths), now });
    log(values.json ? JSON.stringify(result, null, 2) : format(result));
    return result.summary.blocking ? 1 : 0;
  } catch (caught) {
    if (!(caught instanceof InputError)) throw caught;
    error(caught.message);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (caught) {
    console.error(caught.stack ?? caught.message);
    process.exitCode = 2;
  }
}
