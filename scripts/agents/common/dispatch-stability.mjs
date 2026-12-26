// Dispatch stability check: a session runs it right before it registers a review or a read task, so the reviewer reads a
// checkout nobody is writing. The checkout is stable when the coordination board has no `writer-active` line of the same
// checkout and its HEAD, branch and `git status` stay the same for the whole window. The status holds the index as well as
// the working tree, so a `git add` alone ends the window. A file that is already changed and changes again keeps its
// status line: the snapshot digest of the registration covers the reviewed files, not this check.
// The board is a text file whose lines are `<session> | <state> | <work> | <time> | <checkout>`; a line with no checkout
// column is the checkout `main`, and any other line of the file is not read. A last column that is neither a checkout name
// nor a time (`OSS-A`), or a checkout name in a line that is a column short, counts as `main` too, and the check says so
// with the reason (`checkout-name-unread`, `notices` in --out) without changing its judgment. A --checkout that no line has
// is told the same way (`checkout-not-on-board`): it may be free, or misspelled, and then the writer of the right one was
// not looked for. `main` is not told: it is also the checkout of a line without that column. Every git read runs on a copy
// of the index (read-git.mjs), so the check takes no index lock from the session that writes.
// Rules and usage: docs/development/agent-workflows/adapters/claude-same-host-review.md
//
// Usage: node scripts/agents/common/dispatch-stability.mjs --board <file> --checkout <name> --out <file>
//          [--seconds <n, default 90>] [--root <repo>]   (-h, --help: the usage, exit 0)
// Writes the readings and the reasons to --out as JSON and one summary line to stdout. It stops at the first difference; one
// undone between two readings is not seen.
// Exit 0 = stable, 1 = not stable (`writer-active`, `head-changed`, `branch-changed`, `status-changed`), 2 = input error
// (missing or unknown option, unreadable board, no repository or commit). Input errors never count as stable.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { readGit, readGitOutput } from './read-git.mjs';

class InputError extends Error {}

export const STABILITY_SCHEMA = 'dispatch-stability/v1';
const DEFAULT_SECONDS = 90;
const CHECKOUT = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const STATES = ['review-open', 'writer-active'];
const COLUMNS = 5;
const NO_CHECKOUT = 'main';
// The time column, the last one of a line without a checkout.
const TIME = /^\d{4}-\d{2}-\d{2}(?:\s|$)/u;
const USAGE =
  'usage: dispatch-stability --board <file> --checkout <name> --out <file> [--seconds <n>] [--root <repo>]';

// The lines of a board that carry a state: the session, the state and the checkout. The work column may hold a `|`, so
// the checkout is the last column of a line with all of them, when that column is a checkout name and not the time.
export function boardLines(text) {
  return text.split('\n').flatMap((line) => {
    const columns = line.split('|').map((column) => column.trim());
    if (!STATES.includes(columns[1])) return [];
    const last = columns.at(-1);
    const named = columns.length >= COLUMNS && CHECKOUT.test(last);
    return [
      {
        session: columns[0],
        state: columns[1],
        checkout: named ? last : NO_CHECKOUT,
        ...(named || TIME.test(last)
          ? {}
          : {
              unread: last,
              reason: CHECKOUT.test(last)
                ? `the last of ${columns.length} columns, and a line with a checkout has ${COLUMNS}`
                : 'neither a checkout name (lower-case letters, digits and -) nor a time (YYYY-MM-DD HH:MM)',
            }),
      },
    ];
  });
}
// The given checkout when no line has it, and the lines whose checkout column could not be read as one: told, because the
// writer may be in another checkout.
function boardNotices(board, checkout) {
  const lines = boardLines(board);
  return [
    ...(checkout === NO_CHECKOUT || lines.some((line) => line.checkout === checkout)
      ? []
      : [
          {
            kind: 'checkout-not-on-board',
            checkout,
            reason: 'no line of the board has this checkout',
          },
        ]),
    ...lines
      .filter((line) => line.unread !== undefined)
      .map(({ session, unread, reason, checkout: readAs }) => ({
        kind: 'checkout-name-unread',
        session,
        column: unread,
        reason,
        readAs,
      })),
  ];
}
const noticeText = ({ kind, checkout, session, column, reason, readAs }) =>
  kind === 'checkout-not-on-board'
    ? `${checkout}: ${reason}; check the spelling of --checkout (a checkout no session writes or reviews in has no line)`
    : `${session}: "${column}" is ${reason}, so the line counts as ${readAs}`;

function readBoard(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new InputError(`${path}: ${error.message}`);
  }
}

function gitText(root, args) {
  try {
    return readGitOutput(root, args, { encoding: 'utf8' }).trimEnd();
  } catch (error) {
    throw new InputError(`${root}: git ${args.join(' ')}: ${error.stderr || error.message}`);
  }
}

function reading(root) {
  const branch = readGit(root, ['symbolic-ref', '-q', '--short', 'HEAD'], { encoding: 'utf8' });
  return {
    head: gitText(root, ['rev-parse', '--verify', 'HEAD^{commit}']),
    branch: branch.status === 0 ? branch.stdout.trim() : null,
    status: gitText(root, ['status', '--porcelain=v1', '--untracked-files=all']),
  };
}

// What differs from the first reading, and who writes in this checkout.
function differences(first, now, board, checkout) {
  const reasons = boardLines(board)
    .filter((line) => line.state === 'writer-active' && line.checkout === checkout)
    .map((line) => ({ kind: 'writer-active', detail: `${line.session} writes in ${checkout}` }));
  if (now.head !== first.head)
    reasons.push({ kind: 'head-changed', detail: `${first.head} -> ${now.head}` });
  if (now.branch !== first.branch)
    reasons.push({
      kind: 'branch-changed',
      detail: `${first.branch ?? '(detached)'} -> ${now.branch ?? '(detached)'}`,
    });
  if (now.status !== first.status) {
    const before = new Set(first.status.split('\n'));
    const after = new Set(now.status.split('\n'));
    reasons.push({
      kind: 'status-changed',
      detail: [
        ...[...before].filter((line) => line && !after.has(line)).map((line) => `- ${line}`),
        ...[...after].filter((line) => line && !before.has(line)).map((line) => `+ ${line}`),
      ].join(', '),
    });
  }
  return reasons;
}

function parseOptions(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        board: { type: 'string' },
        checkout: { type: 'string' },
        out: { type: 'string' },
        seconds: { type: 'string' },
        root: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }));
  } catch (error) {
    throw new InputError(`${error.message}\n${USAGE}`);
  }
  if (values.help) return values;
  if (!values.board || !values.checkout || !values.out) throw new InputError(USAGE);
  if (!CHECKOUT.test(values.checkout))
    throw new InputError('--checkout is a board checkout name: lowercase letters, digits and -');
  const seconds = values.seconds === undefined ? DEFAULT_SECONDS : Number(values.seconds);
  if (!Number.isFinite(seconds) || seconds <= 0)
    throw new InputError('--seconds must be a number above 0');
  return { ...values, seconds };
}

export async function main(
  argv,
  { cwd = process.cwd(), log = console.log, error = console.error } = {},
) {
  try {
    const options = parseOptions(argv);
    if (options.help) {
      log(USAGE);
      return 0;
    }
    const root = gitText(resolve(cwd, options.root ?? '.'), ['rev-parse', '--show-toplevel']);
    const boardPath = resolve(cwd, options.board);
    const out = resolve(cwd, options.out);
    const started = Date.now();
    const end = started + options.seconds * 1000;
    const step = Math.min(5000, Math.max(100, (options.seconds * 1000) / 10));
    const first = reading(root);
    let board = readBoard(boardPath);
    let reasons = differences(first, first, board, options.checkout);
    if (!reasons.length) log(`watching ${root} for ${options.seconds}s`);
    // The last reading is at the end of the window or after it.
    while (!reasons.length && Date.now() < end) {
      await sleep(Math.min(step, Math.max(end - Date.now(), 1)));
      board = readBoard(boardPath);
      reasons = differences(first, reading(root), board, options.checkout);
    }
    const at = new Date().toISOString();
    const record = {
      schema: STABILITY_SCHEMA,
      root,
      board: boardPath,
      checkout: options.checkout,
      seconds: options.seconds,
      startedAt: new Date(started).toISOString(),
      endedAt: at,
      stable: reasons.length === 0,
      head: first.head,
      branch: first.branch,
      statusLines: first.status ? first.status.split('\n').length : 0,
      statusDigest: `sha256:${createHash('sha256').update(first.status).digest('hex')}`,
      reasons: reasons.map((reason) => ({ ...reason, at })),
      notices: boardNotices(board, options.checkout),
    };
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
    for (const { kind, detail } of reasons) log(`${kind}\t${detail}`);
    for (const notice of record.notices) log(`${notice.kind}\t${noticeText(notice)}`);
    log(
      `stable=${record.stable ? 'yes' : 'no'} seconds=${options.seconds} head=${first.head} branch=${first.branch ?? '(detached)'} status-lines=${record.statusLines}`,
    );
    return record.stable ? 0 : 1;
  } catch (caught) {
    if (!(caught instanceof InputError)) throw caught;
    error(caught.message);
    return 2;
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
