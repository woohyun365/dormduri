// Review runner: runs the steps a spec declares, one after the other, and writes what a review round registers: one new
// log for each step and the runner evidence JSON (`{ runner, gaps, records }`). The tool holds no value of a repository or
// of a round: the spec names every command, limit, lock place and log line. A log is the review header, the
// `node --version` value, the command line, the output, `seconds=<n>` and the exit the command itself gave (`exit=<n>`;
// 124 when it was stopped at its time limit, 127 when it could not start).
// The exit of a step that is a script is that script's own: a failure it hides inside does not show in it.
// Rules and usage: docs/development/agent-workflows/adapters/claude-same-host-review.md
//
// Usage: node scripts/agents/common/review-runner.mjs --spec <JSON> --header "<logHeader>" --out <new directory>
//          [--root <repo>]   (-h, --help: the usage and where the spec is described, exit 0)
// --out is a directory that does not exist yet, under .artifacts/ or a plan unit work/ directory. It gets `<step id>.log`
// for each step, `runner-evidence.json` and `runner-log-check.log` (the output of runner-log-check on that evidence), and
// `<step id>.step.json` once a command has ended by itself: what ran, its exit and the digests of the files it left.
// Exit 0 = every step ended with its expected exit and the evidence passed runner-log-check, 1 = a problem (each one a
// `problem <kind> <step>` line), 2 = input error (a wrong option or spec, before any step runs), 130 = stopped by a signal
// (SIGINT, SIGTERM or SIGHUP, at any point of the run): no step starts after it and no evidence is left. A command that is
// stopped, by a signal or at its time limit, gets SIGTERM and 5 seconds later SIGKILL, with every process of its process
// group (one that made a group of its own is not followed), and its log says so. What a command that ended by itself left
// running in its group gets 5 seconds to end and is then stopped the same way. Only after that a log is ended and a lock
// given back.
// A step that ended with another exit than expected stays in the evidence as it is (`unexpected-exit`, `timed-out`). A
// problem that leaves a record incomplete writes no evidence: a `result` pattern no output line matches (`result-missing`),
// a run plan that cannot be read (`run-plan-unreadable`), a listed output that is not there (`output-missing`), an earlier
// step that cannot be taken (`reuse-refused`), a lock not taken in time (`lock-timeout`), a failed `stopOnFailure` step
// (`stopped`), a HEAD that moved (`head-changed`) or a base that is gone (`base-unreadable`) at the end. Fix the spec, run
// the step it was about again and take the other finished steps with `reuse`.
//
// Spec: { "runner": "<ASCII id>", "steps": [...], "environment"?: "<text of every record>", "gaps"?: [{ check, reason,
//         receiver, targets? }], "lock"?: { directory, owner, waitSeconds, pollSeconds?, ready? } }
// A `ci` row of `gaps` that no run plan gives names the CI plan targets that run its check: `targets`:
// ["<project>:<target>", ...]. With such a row the runner first writes the CI target list itself (the step `ci-targets`:
// evidence-selector ci-targets, `ci-targets.json` in --out), from the ref of the spec's `base` steps, which then has to be
// one ref. No other step runs when the list cannot be made or lacks a name of a row (`ci-target-unknown`; the names to
// choose from are on the screen), and no evidence is written. runner-log-check compares the names once more at the end,
// without the rows about a check the run plan hands to the CI.
// Every text of a step is one line, as a log and a record show it: a script of more lines is a file the command runs.
// `{out}` in a step's text is the output directory from the repository root and `{header}` is the review header (a record
// shows it as `<logHeader>`). Steps, each with an `id` that names its log:
//   command   { id, command: [argv], timeoutSeconds, result: ["<regex>", ...], label?, purpose?: "red", expectedExit?,
//               trace?, coverageDir?, outputs?, cwd?, lock?, stopOnFailure?, runPlan?, testsFrom?, reuse? }
//             `result`: for each pattern the text it matches on the last matching line the command printed becomes a
//             fragment of the record; `exit=<n>` always is one, so a step whose exit is its only result gives [].
//             `trace`: true runs the command under runner-read-trace, which writes the log, from the repository root.
//             `coverageDir`: the NODE_V8_COVERAGE directory. `outputs`: more files the command writes, for the record.
//             `runPlan`: the run plan file the command writes (evidence-selector plan). Its `gaps` rows go to the
//             evidence `gaps` and the file is an output of the record; the test lists beside it are not (they have no
//             header line, and the plan names the closed unaffected tests itself). All three are below {out}, where no
//             file is from before the run.
//             `testsFrom`: the id of an earlier `runPlan` step, whose `local` tests end the command; an empty list
//             skips the step.
//             `reuse`: the output directory of an earlier run. The step does not run: it is taken as it ended there when
//             its `<step id>.step.json` has this header, node version, argv, cwd, trace and coverage directory, and every
//             file the step names (log, trace, run plan, coverage, `outputs`) is as the step left it. So a `result`
//             pattern can be another one now, but a file that was missing or not named then takes a new run of the step.
//             A log without that `.step.json` is never taken, whatever its last line says: the step was stopped, or its
//             runner was. {out} of the step is that directory. Only the files the step names are checked and recorded: a
//             file it left there without naming it in `outputs` is not taken along.
//   base      { id, base: "<ref>", label? } records the commit of the base branch and its merge-base with HEAD at the
//             start and at the end of the run, as the checkout knows them (a fetch is a step of its own).
//   carry     { id, carry: { evidence, record, reviewId } } takes the named record of an earlier round's evidence with
//             `carriedFrom`. The review registration checks it against that round; runner-log-check here reads the
//             records of this run only, without the `ci` rows that a carried run plan gives.
// `lock`: a step with `lock`: true holds the directory (made with mkdir, with an `owner` file) while it runs. `ready` is
// a command that must exit 0 once the lock is held; else the lock is given back and taken again after the poll time.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { constants } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { unitWorkDirectory, workspaceRoot } from '../../artifacts/workspace-layout.mjs';
import { RUN_PLAN_SCHEMA } from './evidence-selector.mjs';
import { GAP_FIELDS, runnerGapIssues } from './evidence-summary.mjs';
import { readGitOutput } from './read-git.mjs';
import { ciGapChecks, HEADER, recordName, runPlanGaps } from './runner-log-check.mjs';

class InputError extends Error {}

const USAGE =
  'usage: review-runner --spec <JSON> --header "<logHeader>" --out <new directory> [--root <repo>]';
const SPEC_HELP =
  'spec: its fields and steps are in the head comment of scripts/agents/common/review-runner.mjs, from `Spec:`';
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const RUNNER_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u;
const STEP_ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const REVIEW_ID = /^[a-z0-9]{8}-[a-f0-9]{8}$/u;
const STEP_SCHEMA = 'review-runner-step/v1';
const EVIDENCE = 'runner-evidence.json';
const OWN_EVIDENCE = 'runner-evidence.own.json';
const CHECK = 'runner-log-check';
const CI_TARGETS = 'ci-targets';
const CI_TARGETS_SECONDS = 600;
const TIMED_OUT = 124;
const NOT_STARTED = 127;
const KILL_GRACE_MS = 5000;
const GROUP_POLL_MS = 50;
const READY_SECONDS = 60;
const CHECK_SECONDS = 600;
const POLL_SECONDS = 15;
const SPEC_KEYS = ['runner', 'steps', 'environment', 'gaps', 'lock'];
const LOCK_KEYS = ['directory', 'owner', 'waitSeconds', 'pollSeconds', 'ready'];
const COMMAND_KEYS = [
  'id',
  'command',
  'timeoutSeconds',
  'result',
  'label',
  'purpose',
  'expectedExit',
  'trace',
  'coverageDir',
  'outputs',
  'cwd',
  'lock',
  'stopOnFailure',
  'runPlan',
  'testsFrom',
  'reuse',
];
const BASE_KEYS = ['id', 'base', 'label'];
const CARRY_KEYS = ['id', 'carry'];
const CARRY_FIELDS = ['evidence', 'record', 'reviewId'];
const TOOLS = dirname(fileURLToPath(import.meta.url));

// One line: a log keeps the command on its third line, and a record or a prompt keeps each text on one.
const text = (value) => typeof value === 'string' && value.trim() !== '' && !value.includes('\n');
const texts = (value) => Array.isArray(value) && value.length > 0 && value.every(text);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const positive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
// The roots a review registration takes runner outputs from.
const ARTIFACTS = `${workspaceRoot('artifacts').path}/`;
const evidencePath = (path) => path.startsWith(ARTIFACTS) || unitWorkDirectory(path) !== null;
const NOT_EVIDENCE = `is not under ${ARTIFACTS} or a plan unit work/ directory`;
// The digest of a file, or of the names in a directory with the digest of each. Null when neither is there.
function digestOf(path) {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() && !stat?.isDirectory()) return null;
  const inside = (name) => `${name} ${digestOf(join(path, name))}\n`;
  const data = stat.isDirectory()
    ? readdirSync(path).sort().map(inside).join('')
    : readFileSync(path);
  return `sha256:${createHash('sha256').update(data).digest('hex')}`;
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new InputError(`${path}: ${error.message}`);
  }
}

// --- Spec ---------------------------------------------------------------------------------------------------------
function unknownKeys(value, keys, where) {
  const unknown = Object.keys(value).filter((key) => !keys.includes(key));
  return unknown.length ? [`${where}: unknown ${unknown.join(', ')}`] : [];
}

function patternIssue(pattern) {
  try {
    return new RegExp(pattern, 'u').test('') ? 'matches the empty text' : null;
  } catch (error) {
    return error.message;
  }
}

function commandIssues(step, where, earlier, lock) {
  const issues = [];
  const need = (condition, message) => condition || issues.push(`${where}: ${message}`);
  need(
    texts(step.command),
    'command is a list of texts of one line (argv); put a script of more lines in a file',
  );
  need(positive(step.timeoutSeconds), 'timeoutSeconds is a number above 0');
  need(
    Array.isArray(step.result) && step.result.every(text),
    'result is a list of patterns ([] when the exit is the only result)',
  );
  for (const pattern of Array.isArray(step.result) ? step.result.filter(text) : []) {
    const issue = patternIssue(pattern);
    need(!issue, `result ${JSON.stringify(pattern)}: ${issue}`);
  }
  for (const key of ['label', 'cwd', 'coverageDir', 'runPlan', 'testsFrom', 'reuse'])
    need(step[key] === undefined || text(step[key]), `${key} is a text of one line`);
  for (const key of ['trace', 'lock', 'stopOnFailure'])
    need(step[key] === undefined || typeof step[key] === 'boolean', `${key} is true or false`);
  need(step.outputs === undefined || texts(step.outputs), 'outputs is a list of paths');
  const red = step.purpose !== undefined || step.expectedExit !== undefined;
  need(
    !red ||
      (step.purpose === 'red' &&
        Number.isInteger(step.expectedExit) &&
        step.expectedExit >= 1 &&
        step.expectedExit <= 255),
    'a RED step has purpose "red" and an expectedExit from 1 to 255',
  );
  need(!step.lock || lock !== undefined, 'lock needs the lock of the spec');
  need(!step.trace || step.cwd === undefined, 'a traced step runs from the repository root');
  need(
    step.testsFrom === undefined || earlier.get(step.testsFrom)?.runPlan !== undefined,
    'testsFrom names an earlier step with a runPlan',
  );
  return issues;
}

function specIssues(spec) {
  if (!object(spec)) return ['the spec is an object'];
  const issues = unknownKeys(spec, SPEC_KEYS, 'spec');
  if (typeof spec.runner !== 'string' || !RUNNER_ID.test(spec.runner))
    issues.push('runner is an ASCII id: letters, digits, _ and - (64 at most)');
  if (spec.environment !== undefined && !text(spec.environment))
    issues.push('environment is a text of one line');
  issues.push(...runnerGapIssues(spec.gaps));
  if (spec.lock !== undefined) {
    const lock = object(spec.lock) ? spec.lock : {};
    issues.push(...unknownKeys(lock, LOCK_KEYS, 'lock'));
    if (!text(lock.directory) || !isAbsolute(lock.directory))
      issues.push('lock.directory is an absolute path');
    if (!text(lock.owner)) issues.push('lock.owner is a text of one line');
    if (!positive(lock.waitSeconds)) issues.push('lock.waitSeconds is a number above 0');
    if (lock.pollSeconds !== undefined && !positive(lock.pollSeconds))
      issues.push('lock.pollSeconds is a number above 0');
    if (lock.ready !== undefined && !texts(lock.ready))
      issues.push('lock.ready is a list of texts (argv)');
  }
  if (!Array.isArray(spec.steps) || !spec.steps.length)
    return [...issues, 'steps is a list of at least one step'];
  const earlier = new Map();
  for (const [index, step] of spec.steps.entries()) {
    const where = `steps[${index}]`;
    if (!object(step)) {
      issues.push(`${where} is an object`);
      continue;
    }
    if (typeof step.id !== 'string' || !STEP_ID.test(step.id) || step.id === CHECK)
      issues.push(`${where}.id is lowercase letters, digits and - (not ${CHECK})`);
    else if (earlier.has(step.id)) issues.push(`${where}.id ${step.id} is used twice`);
    if (step.base !== undefined) {
      issues.push(...unknownKeys(step, BASE_KEYS, where));
      if (!text(step.base) || step.base.startsWith('-')) issues.push(`${where}.base is a ref`);
      if (step.label !== undefined && !text(step.label)) issues.push(`${where}.label is a text`);
    } else if (step.carry !== undefined) {
      issues.push(...unknownKeys(step, CARRY_KEYS, where));
      if (!object(step.carry) || !CARRY_FIELDS.every((key) => text(step.carry[key])))
        issues.push(`${where}.carry is { ${CARRY_FIELDS.join(', ')} }, texts of one line`);
      else if (!REVIEW_ID.test(step.carry.reviewId))
        issues.push(`${where}.carry.reviewId is the review id of the earlier round`);
    } else {
      issues.push(...unknownKeys(step, COMMAND_KEYS, where));
      issues.push(...commandIssues(step, where, earlier, spec.lock));
    }
    earlier.set(step.id, step);
  }
  if (spec.steps.every((step) => object(step) && step.carry !== undefined))
    issues.push('at least one step runs in this round');
  if (namesTargets(spec)) {
    const refs = baseRefs(spec);
    if (refs.length !== 1)
      issues.push(
        `gaps with targets need one base ref to list the CI targets from: ${refs.length ? `the base steps name ${refs.join(', ')}` : 'add a base step { id, base: "<ref>" }'}`,
      );
    if (earlier.has(CI_TARGETS))
      issues.push(`the id ${CI_TARGETS} is the step the runner adds for gaps with targets`);
  }
  return issues;
}

const namesTargets = (spec) =>
  Array.isArray(spec.gaps) && spec.gaps.some((gap) => gap?.targets !== undefined);
const baseRefs = (spec) => [
  ...new Set(spec.steps.map((step) => step?.base).filter((ref) => ref !== undefined)),
];

// The step that writes the CI target list, as a spec would give it. Without the list no evidence can pass, so its failure
// ends the run.
function ciTargetsStep(ref, place) {
  const list = `{out}/${CI_TARGETS}.json`;
  const command = ['ci-targets', '--base', ref, '--out', list];
  const step = {
    id: CI_TARGETS,
    command: ['node', join(TOOLS, 'evidence-selector.mjs'), ...command],
    timeoutSeconds: CI_TARGETS_SECONDS,
    result: [],
    outputs: [list],
    stopOnFailure: true,
  };
  const prepared = prepareStep(step, place);
  const shown = ['node', 'scripts/agents/common/evidence-selector.mjs', ...prepared.shown.slice(2)];
  return { ...prepared, shown };
}

// A step with its text filled in: where its files are, the command as it runs and as its record shows it.
function prepareStep(step, { root, out, header }) {
  if (step.command === undefined) return { ...step };
  const at = step.reuse === undefined ? out : repositoryPath(root, root, step.reuse);
  const fill = (value) => value.replaceAll('{out}', at).replaceAll('{header}', header);
  const shown = (value) => value.replaceAll('{out}', at).replaceAll('{header}', '<logHeader>');
  const prepared = {
    ...step,
    at,
    log: `${at}/${step.id}.log`,
    finished: `${at}/${step.id}.step.json`,
    traceFile: step.trace ? `${at}/${step.id}.trace.json` : null,
    argv: step.command.map(fill),
    // A trace is matched with its record by the command as it ran.
    shown: step.command.map(step.trace ? fill : shown),
    outputs: (step.outputs ?? []).map(fill),
    coverageDir: step.coverageDir === undefined ? undefined : fill(step.coverageDir),
    runPlan: step.runPlan === undefined ? undefined : fill(step.runPlan),
    cwd: step.cwd === undefined ? undefined : fill(step.cwd),
  };
  const issues = [];
  // The directory of a run is new, so nothing below it is from before the run.
  for (const path of [...prepared.outputs, prepared.coverageDir, prepared.runPlan])
    if (path !== undefined && !inside(`${at}/`, path)) issues.push(`${path} is not below {out}`);
  if (issues.length) throw new InputError(issues.map((issue) => `${step.id}: ${issue}`).join('\n'));
  return prepared;
}
const inside = (prefix, path) =>
  path.startsWith(prefix) &&
  path.length > prefix.length &&
  !path.split('/').some((part) => part === '..' || part === '.');

const commandText = (step, tests = []) => {
  const line = [...step.shown, ...tests].join(' ');
  return step.cwd === undefined ? line : `(cd ${step.cwd}) ${line}`;
};

// The record of an earlier round, as this round carries it. A record that round carried itself keeps the round that
// made its log.
function carriedRecord(root, step, digest) {
  const { evidence, record: name, reviewId } = step.carry;
  const records = readJson(resolve(root, evidence))?.records;
  const record = (Array.isArray(records) ? records : []).find(
    (candidate) => object(candidate) && recordName(candidate) === name,
  );
  if (!record)
    throw new InputError(`${step.id}: ${evidence} has no record ${JSON.stringify(name)}`);
  return { ...record, sourceDigest: digest, carriedFrom: record.carriedFrom ?? reviewId };
}

// --- Processes ----------------------------------------------------------------------------------------------------
// Waits until a process group has no process left, at most to `until`. Returns whether it has none.
async function groupEnded(signalGroup, until) {
  while (signalGroup(0)) {
    if (Date.now() >= until) return false;
    await sleep(GROUP_POLL_MS);
  }
  return true;
}

// Waits for a process group that got SIGTERM. What ignored it gets SIGKILL at `killAt`; one that even SIGKILL does not end
// (a process stuck in the kernel) is given up after a second grace time.
async function groupKilled(signalGroup, killAt) {
  if (await groupEnded(signalGroup, killAt)) return;
  signalGroup('SIGKILL');
  await groupEnded(signalGroup, killAt + KILL_GRACE_MS);
}

// Runs one command in a process group of its own, so stopping it (at the time limit or by a signal, both `stopped`) ends
// the processes it started too.
function runProcess(argv, { cwd, env = process.env, stdio, seconds, state }) {
  return new Promise((done) => {
    let timedOut = false;
    let failure = null;
    let killAt = null;
    let hard;
    const child = spawn(argv[0], argv.slice(1), { cwd, env, stdio, detached: true });
    const signalGroup = (signal) => {
      try {
        return process.kill(-child.pid, signal);
      } catch {
        // The group is gone, or the command never started.
        return false;
      }
    };
    const stop = () => {
      signalGroup('SIGTERM');
      killAt ??= Date.now() + KILL_GRACE_MS;
      hard ??= setTimeout(() => signalGroup('SIGKILL'), KILL_GRACE_MS);
    };
    const limit = setTimeout(() => {
      timedOut = true;
      stop();
    }, seconds * 1000);
    state.stopChild = stop;
    const finish = async (code, signal) => {
      clearTimeout(limit);
      clearTimeout(hard);
      state.stopChild = null;
      const stopped = killAt !== null;
      if (failure) return done({ exit: NOT_STARTED, timedOut, stopped, failure });
      // What a command that ended by itself left running may still write to its log.
      if (stopped) await groupKilled(signalGroup, killAt);
      else if (!(await groupEnded(signalGroup, Date.now() + KILL_GRACE_MS))) {
        signalGroup('SIGTERM');
        await groupKilled(signalGroup, Date.now() + KILL_GRACE_MS);
      }
      const exit = timedOut ? TIMED_OUT : (code ?? 128 + constants.signals[signal]);
      done({ exit, timedOut, stopped });
    };
    child.on('error', (error) => {
      failure = error;
      finish();
    });
    child.on('close', (code, signal) => failure ?? finish(code, signal));
  });
}

// Runs a command into a new log: header, node version, command line, output, time and exit. `output` is the bytes of the
// log the command wrote itself, from and to.
async function runLogged({ root, header, version, log, line, argv, cwd, env, seconds, state }) {
  const path = join(root, log);
  const head = `${header}\n${version}\n$ ${line}\n`;
  writeFileSync(path, head, { flag: 'wx' });
  const fd = openSync(path, 'a');
  const started = Date.now();
  let result;
  try {
    result = await runProcess(argv, { cwd, env, stdio: ['ignore', fd, fd], seconds, state });
  } finally {
    closeSync(fd);
  }
  return { ...result, output: [Buffer.byteLength(head), endLog(path, result, seconds, started)] };
}

// Ends a log with the runner's own lines and returns its size before them.
function endLog(path, { exit, timedOut, stopped, failure }, seconds, started) {
  const written = readFileSync(path);
  const ending = [
    ...(written.at(-1) === 0x0a ? [] : ['']),
    ...(failure ? [`review-runner: ${failure.message}`] : []),
    ...(timedOut ? [`review-runner: stopped at the time limit of ${seconds}s`] : []),
    ...(stopped && !timedOut ? ['review-runner: stopped by a signal'] : []),
    `seconds=${Math.round((Date.now() - started) / 1000)}`,
    `exit=${exit}`,
    '',
  ];
  appendFileSync(path, ending.join('\n'));
  return written.length;
}

// The log is the trace wrapper's own: header, node version, output and exit. A wrapper that did not come to its end wrote
// no exit line, whatever the last line of the command looks like, so the log is ended here.
async function runTraced({ root, header, version, step, argv, env, state }) {
  const path = join(root, step.log);
  const started = Date.now();
  const result = await runProcess(
    [
      'node',
      join(TOOLS, 'runner-read-trace.mjs'),
      '--header',
      header,
      '--out',
      step.traceFile,
      '--log',
      step.log,
      '--root',
      root,
      '--',
      ...argv,
    ],
    {
      cwd: root,
      env,
      stdio: ['ignore', 'inherit', 'inherit'],
      seconds: step.timeoutSeconds,
      state,
    },
  );
  if (!existsSync(path)) writeFileSync(path, `${header}\n${version}\n`);
  const written = readFileSync(path);
  const from = written.indexOf('\n', written.indexOf('\n') + 1) + 1;
  const ending = `exit=${result.exit}\n`;
  const ended = !result.stopped && written.subarray(from).toString('utf8').endsWith(ending);
  const to = ended
    ? written.length - ending.length
    : endLog(path, result, step.timeoutSeconds, started);
  return { ...result, output: [from, to] };
}

// --- Lock ---------------------------------------------------------------------------------------------------------
async function takeLock(lock, step, { root, state }) {
  const ownerFile = join(lock.directory, 'owner');
  const line = `${lock.owner} ${new Date().toISOString()} ${step.id}\n`;
  const deadline = Date.now() + lock.waitSeconds * 1000;
  const release = () => {
    if (!existsSync(ownerFile) || readFileSync(ownerFile, 'utf8') !== line) return false;
    unlinkSync(ownerFile);
    rmdirSync(lock.directory);
    return true;
  };
  while (!state.stopped) {
    let held = false;
    try {
      mkdirSync(lock.directory);
      held = true;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    if (held) {
      writeFileSync(ownerFile, line);
      state.release = release;
      if (!lock.ready) return release;
      const { exit } = await runProcess(lock.ready, {
        cwd: root,
        stdio: ['ignore', 'inherit', 'inherit'],
        seconds: READY_SECONDS,
        state,
      });
      if (exit === 0 && !state.stopped) return release;
      release();
      state.release = null;
    }
    const left = deadline - Date.now();
    if (left <= 0) return null;
    const wait = Math.min((lock.pollSeconds ?? POLL_SECONDS) * 1000, left);
    await sleep(wait, undefined, { signal: state.wake.signal }).catch(() => {});
  }
  return null;
}

// --- Records ------------------------------------------------------------------------------------------------------
// The last text each pattern matches on the lines the command printed, and the patterns none match.
function resultFragments(path, [from, to], patterns) {
  const lines = readFileSync(path).subarray(from, to).toString('utf8').split('\n');
  const found = [];
  const missing = [];
  for (const pattern of patterns) {
    const expression = new RegExp(pattern, 'u');
    const match = lines
      .map((line) => expression.exec(line)?.[0])
      .findLast((value) => value?.trim());
    if (match === undefined || match.includes('`')) missing.push(pattern);
    else found.push(match);
  }
  return { found, missing };
}

const recordOf = (fields, { environment, digest, version }) => ({
  command: fields.command,
  ...(fields.label === undefined ? {} : { label: fields.label }),
  ...(fields.purpose === undefined
    ? {}
    : { purpose: fields.purpose, expectedExit: fields.expectedExit }),
  exit: fields.exit,
  environment: environment ?? `node ${version}, ${process.platform} ${process.arch}`,
  observedResult: [...fields.found, `exit=${fields.exit}`].map((part) => `\`${part}\``).join(', '),
  outputPaths: fields.outputPaths,
  ...(fields.coverageDir === undefined ? {} : { coverageDir: fields.coverageDir }),
  sourceDigest: digest,
});

// What a finished step ran. An earlier run stands for a step only when all of it is the same.
const ranBy = ({ header, version }, step, tests) => ({
  header,
  node: version,
  argv: [...step.argv, ...tests],
  cwd: step.cwd ?? null,
  trace: step.trace === true,
  coverageDir: step.coverageDir ?? null,
});

// What a step names of its own: the paths its record rests on.
const pathsOf = (step) =>
  [step.log, step.traceFile, step.runPlan, step.coverageDir, ...step.outputs].filter(Boolean);

// The finish record of a step whose command ended by itself. A stopped step or a killed runner leaves none, and the text
// of a log cannot tell: the command may print any line. A path with nothing there keeps no digest.
function writeFinished(root, step, ran, { exit, output }) {
  const files = pathsOf(step).map((path) => [path, digestOf(join(root, path))]);
  const left = Object.fromEntries(files.filter(([, digest]) => digest !== null));
  const record = { schema: STEP_SCHEMA, ...ran, exit, output, files: left };
  writeFileSync(join(root, step.finished), `${JSON.stringify(record, null, 2)}\n`, { flag: 'wx' });
}

function reusedStep(root, step, ran) {
  const refuse = (why) => ({ refused: `reuse: ${step.finished} ${why}` });
  let record;
  try {
    record = JSON.parse(readFileSync(join(root, step.finished), 'utf8'));
  } catch {
    return refuse('cannot be read: the step did not end by itself there');
  }
  if (record?.schema !== STEP_SCHEMA) return refuse(`is no ${STEP_SCHEMA}`);
  const other = Object.keys(ran).find(
    (key) => JSON.stringify(record[key]) !== JSON.stringify(ran[key]),
  );
  if (other) return refuse(`has another ${other}`);
  const changed = pathsOf(step).find((path) => digestOf(join(root, path)) !== record.files?.[path]);
  if (changed) return refuse(`is of a step that did not leave ${changed} as it is`);
  return { exit: record.exit, output: record.output };
}

function readRunPlan(root, step) {
  let plan;
  try {
    plan = JSON.parse(readFileSync(join(root, step.runPlan), 'utf8'));
  } catch (error) {
    return { error: `${step.runPlan}: ${error.message}` };
  }
  const local = Array.isArray(plan?.local) ? plan.local.map((entry) => entry?.test) : null;
  if (plan?.schema !== RUN_PLAN_SCHEMA || !Array.isArray(plan.gaps) || !local?.every(text))
    return { error: `${step.runPlan} is no ${RUN_PLAN_SCHEMA} with gaps and local tests` };
  const gaps = plan.gaps.map((gap) =>
    Object.fromEntries(GAP_FIELDS.map((key) => [key, gap?.[key]])),
  );
  const issues = runnerGapIssues(gaps);
  return issues.length ? { error: `${step.runPlan}: ${issues.join('; ')}` } : { gaps, local };
}

function baseReading(root, ref) {
  const git = (...args) => readGitOutput(root, args, { encoding: 'utf8' }).trim();
  return {
    at: new Date().toISOString(),
    head: git('rev-parse', '--verify', 'HEAD^{commit}'),
    base: git('rev-parse', '--verify', `${ref}^{commit}`),
    mergeBase: git('merge-base', ref, 'HEAD'),
  };
}

// --- Run ----------------------------------------------------------------------------------------------------------
class Run {
  constructor({ root, out, header, spec, steps, version, log, state }) {
    Object.assign(this, { root, out, header, spec, steps, version, log, state });
    this.digest = header.split(' ').at(-1);
    this.records = new Map();
    this.gaps = [...(spec.gaps ?? [])];
    this.plans = new Map();
    this.problems = [];
    this.complete = true;
  }

  // An `incomplete` problem leaves the evidence without a record it needs, so none is written.
  problem(kind, id, detail, { incomplete = false } = {}) {
    this.problems.push({ kind, id });
    if (incomplete) this.complete = false;
    this.log(`problem ${kind} ${id}: ${detail}`);
  }

  record(step, fields) {
    this.records.set(step.id, recordOf(fields, { ...this, environment: this.spec.environment }));
  }

  async execute(step, tests) {
    const { root, header, version, state } = this;
    const argv = [...step.argv, ...tests];
    const env = { ...process.env };
    if (step.coverageDir !== undefined) {
      mkdirSync(join(root, step.coverageDir), { recursive: true });
      env.NODE_V8_COVERAGE = join(root, step.coverageDir);
    }
    if (step.trace) return runTraced({ root, header, version, step, argv, env, state });
    return runLogged({
      root,
      header,
      version,
      log: step.log,
      line: commandText(step, tests),
      argv,
      env,
      cwd: resolve(root, step.cwd ?? '.'),
      seconds: step.timeoutSeconds,
      state,
    });
  }

  // Runs a command step (or takes its earlier log) and makes its record. Returns whether the run goes on.
  async command(step) {
    const plan = step.testsFrom === undefined ? null : this.plans.get(step.testsFrom);
    if (step.testsFrom !== undefined && !plan) {
      this.problem('run-plan-unreadable', step.id, `no run plan of ${step.testsFrom}`, {
        incomplete: true,
      });
      return !step.stopOnFailure;
    }
    if (plan && !plan.local.length) {
      this.log(`step ${step.id} skipped: the local list of ${step.testsFrom} is empty`);
      return true;
    }
    const tests = plan?.local ?? [];
    const ran = ranBy(this, step, tests);
    let result;
    if (step.reuse !== undefined) {
      result = reusedStep(this.root, step, ran);
      if (result.refused) {
        this.problem('reuse-refused', step.id, result.refused, { incomplete: true });
        return !step.stopOnFailure;
      }
    } else {
      let release = null;
      if (step.lock) {
        release = await takeLock(this.spec.lock, step, this);
        if (!release) {
          if (!this.state.stopped)
            this.problem('lock-timeout', step.id, `${this.spec.lock.directory} is still held`, {
              incomplete: true,
            });
          return !step.stopOnFailure;
        }
      }
      try {
        result = await this.execute(step, tests);
        if (!result.stopped && !result.failure) writeFinished(this.root, step, ran, result);
      } finally {
        if (release) {
          this.state.release = null;
          if (!release()) this.log(`lock ${step.id}: the owner is another run; left in place`);
        }
      }
    }
    if (this.state.stopped) return false;
    return this.judge(step, tests, result);
  }

  judge(step, tests, { exit, timedOut, output }) {
    const reused = step.reuse === undefined ? '' : ' (reused)';
    this.log(`step ${step.id} exit=${exit}${reused}`);
    const expected = step.expectedExit ?? 0;
    const failed = exit !== expected;
    if (timedOut) this.problem('timed-out', step.id, `limit ${step.timeoutSeconds}s`);
    else if (failed) this.problem('unexpected-exit', step.id, `exit ${exit}, expected ${expected}`);
    const { found, missing } = resultFragments(join(this.root, step.log), output, step.result);
    for (const pattern of missing)
      this.problem('result-missing', step.id, `no output line of ${step.log} matches ${pattern}`, {
        incomplete: true,
      });
    const outputPaths = [step.log, ...step.outputs];
    if (step.traceFile && existsSync(join(this.root, step.traceFile)))
      outputPaths.push(step.traceFile);
    if (step.runPlan !== undefined) {
      const plan = readRunPlan(this.root, step);
      if (plan.error)
        this.problem('run-plan-unreadable', step.id, plan.error, { incomplete: true });
      else {
        this.plans.set(step.id, plan);
        this.gaps.push(...plan.gaps);
      }
      outputPaths.push(step.runPlan);
    }
    for (const path of outputPaths)
      if (!existsSync(join(this.root, path)))
        this.problem('output-missing', step.id, path, { incomplete: true });
    this.record(step, {
      command: commandText(step, tests),
      label: step.label,
      purpose: step.purpose,
      expectedExit: step.expectedExit,
      exit,
      found,
      outputPaths,
      coverageDir: step.coverageDir,
    });
    if (!failed || !step.stopOnFailure) return true;
    this.problem('stopped', step.id, 'a stopOnFailure step failed', { incomplete: true });
    return false;
  }

  // The base record is written when every other step has ended.
  endBase(step, start) {
    let end;
    try {
      end = baseReading(this.root, step.base);
    } catch (error) {
      this.problem('base-unreadable', step.id, error.message, { incomplete: true });
      return;
    }
    const moved = (key) => (start[key] === end[key] ? 'no' : 'yes');
    const row = (name, reading) =>
      `${name} ${reading.at} head=${reading.head} base=${reading.base} merge-base=${reading.mergeBase}`;
    const facts = [
      `base-moved=${moved('base')}`,
      `merge-base-moved=${moved('mergeBase')}`,
      `head-moved=${moved('head')}`,
    ];
    const command = `review-runner base ${step.base}`;
    const log = `${this.out}/${step.id}.log`;
    const lines = [this.header, this.version, `$ ${command}`, row('start', start), row('end', end)];
    writeFileSync(join(this.root, log), [...lines, facts.join(' '), 'exit=0', ''].join('\n'), {
      flag: 'wx',
    });
    this.log(`step ${step.id} ${facts.join(' ')}`);
    if (start.head !== end.head)
      this.problem('head-changed', step.id, `${start.head} -> ${end.head}`, { incomplete: true });
    this.record(step, {
      command,
      label: step.label,
      exit: 0,
      found: [`base=${end.base}`, `merge-base=${end.mergeBase}`, ...facts],
      outputPaths: [log],
    });
  }

  // Whether the CI target list the runner added has every name of the spec's rows. The list's record alone is given, so
  // that a row about a check of a run plan is compared too. Rows without targets are left to the end: a run plan can
  // still give them.
  knowsTargets(step) {
    const gaps = this.spec.gaps.map((gap) => (gap.targets === undefined ? {} : gap));
    const wrong = ciGapChecks(this.root, { gaps, records: [this.records.get(step.id)] });
    for (const { gap, kind, detail } of wrong) this.log(`gaps[${gap}]\t${kind}\t\t${detail}`);
    if (wrong.length)
      this.problem(wrong[0].kind, step.id, 'fix the targets of the gaps rows above in the spec', {
        incomplete: true,
      });
    return !wrong.length;
  }

  // Runs the command steps in order; the base readings frame them and carried records need no run.
  async runSteps() {
    const starts = new Map();
    for (const step of this.steps)
      if (step.base !== undefined) starts.set(step.id, baseReading(this.root, step.base));
    for (const step of this.steps) {
      if (step.command === undefined) continue;
      if (!(await this.command(step)) || this.state.stopped) break;
      const listed = step.id === CI_TARGETS && namesTargets(this.spec);
      if (listed && !this.knowsTargets(step)) break;
    }
    if (this.state.stopped) return;
    for (const step of this.steps) {
      if (step.base !== undefined) this.endBase(step, starts.get(step.id));
      if (step.carry !== undefined)
        this.records.set(step.id, carriedRecord(this.root, step, this.digest));
    }
  }

  // The gaps without the `ci` rows that only the run plan of a carried record gives: runner-log-check on the records of
  // this run does not see that plan and would ask such a row for targets.
  ownGaps(gaps, own) {
    const ciChecks = (records) =>
      new Set(
        runPlanGaps(this.root, records)
          .filter(({ gap }) => gap.receiver === 'ci')
          .map(({ gap }) => gap.check),
      );
    const carried = ciChecks([...this.records.values()].filter((record) => !own.includes(record)));
    const here = ciChecks(own);
    return gaps.filter(
      ({ check, receiver }) => receiver !== 'ci' || !carried.has(check) || here.has(check),
    );
  }

  // The evidence, and runner-log-check on the records of this run. A run stopped during the check leaves no evidence.
  async writeEvidence() {
    const records = this.steps.map((step) => this.records.get(step.id)).filter(Boolean);
    const seen = new Set();
    const gaps = this.gaps.filter((gap) => {
      const key = JSON.stringify([...GAP_FIELDS.map((field) => gap[field]), gap.targets]);
      return !seen.has(key) && seen.add(key);
    });
    const save = (name, value) =>
      writeFileSync(join(this.root, this.out, name), `${JSON.stringify(value, null, 2)}\n`);
    save(EVIDENCE, { runner: this.spec.runner, gaps, records });
    const own = records.filter((record) => record.carriedFrom === undefined);
    const checked = own.length === records.length ? EVIDENCE : OWN_EVIDENCE;
    if (checked === OWN_EVIDENCE)
      save(OWN_EVIDENCE, { runner: this.spec.runner, gaps: this.ownGaps(gaps, own), records: own });
    const log = `${this.out}/${CHECK}.log`;
    const tool = `node scripts/agents/common/${CHECK}.mjs`;
    const evidence = `${this.out}/${checked}`;
    const { exit } = await runLogged({
      root: this.root,
      header: this.header,
      version: this.version,
      log,
      line: `${tool} --evidence ${evidence} --header "<logHeader>"`,
      argv: ['node', join(TOOLS, `${CHECK}.mjs`), '--evidence', evidence, '--header', this.header],
      cwd: this.root,
      seconds: CHECK_SECONDS,
      state: this.state,
    });
    if (this.state.stopped) {
      for (const name of [EVIDENCE, OWN_EVIDENCE])
        rmSync(join(this.root, this.out, name), { force: true });
      return null;
    }
    for (const line of readFileSync(join(this.root, log), 'utf8').split('\n'))
      if (/^(?:record |gaps\[)/u.test(line)) this.log(line);
    if (exit !== 0) this.problem(CHECK, 'evidence', `exit ${exit}, see ${log}`);
    return { records: records.length, gaps: gaps.length };
  }
}

// --- CLI ----------------------------------------------------------------------------------------------------------
function parseOptions(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        spec: { type: 'string' },
        header: { type: 'string' },
        out: { type: 'string' },
        root: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    }));
  } catch (error) {
    throw new InputError(`${error.message}\n${USAGE}`);
  }
  if (values.help) return values;
  if (!values.spec || !values.header || !values.out) throw new InputError(USAGE);
  if (!HEADER.test(values.header))
    throw new InputError(
      '--header must be `<text> sha256:<64 lowercase hex>` (the digest is the last token)',
    );
  return values;
}

// The repository-relative form of a path given from a directory.
function repositoryPath(root, from, given) {
  const path = relative(root, resolve(from, given)).split(sep).join('/');
  if (!text(path) || path.startsWith('..') || isAbsolute(path) || !evidencePath(path))
    throw new InputError(`${given} ${NOT_EVIDENCE}`);
  return path;
}

async function prepare(options, { cwd, log, state }) {
  const { header } = options;
  let root;
  try {
    const at = resolve(cwd, options.root ?? '.');
    root = realpathSync(
      readGitOutput(at, ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trimEnd(),
    );
  } catch {
    throw new InputError(`${options.root ?? cwd} is not in a git repository; pass --root <repo>`);
  }
  const spec = readJson(resolve(cwd, options.spec));
  const issues = specIssues(spec);
  if (issues.length) throw new InputError(`${options.spec}:\n${issues.join('\n')}`);
  if (spec.lock && !existsSync(dirname(spec.lock.directory)))
    throw new InputError(`lock: ${dirname(spec.lock.directory)} is not there`);
  const out = repositoryPath(root, cwd, options.out);
  if (existsSync(join(root, out)))
    throw new InputError(`${out} is there already: a run writes a new directory`);
  const place = { root, out, header };
  const steps = [
    ...(namesTargets(spec) ? [ciTargetsStep(baseRefs(spec)[0], place)] : []),
    ...spec.steps.map((step) => prepareStep(step, place)),
  ];
  const names = new Map();
  for (const step of steps) {
    if (step.base !== undefined)
      try {
        baseReading(root, step.base);
      } catch (error) {
        throw new InputError(`${step.id}: ${error.stderr?.trim() || error.message}`);
      }
    const name = recordName(
      step.carry
        ? carriedRecord(root, step, header)
        : { command: step.command ? commandText(step) : `base ${step.base}`, label: step.label },
    );
    if (names.has(name) && step.testsFrom === undefined)
      throw new InputError(`${step.id} runs the command of ${names.get(name)}: give each a label`);
    names.set(name, step.id);
    if (step.reuse !== undefined && !statSync(join(root, step.at), { throwIfNoEntry: false }))
      throw new InputError(`${step.id}: reuse ${step.reuse} is not there`);
  }
  // The node the steps find on PATH, which need not be the one that runs this file.
  const node = spawnSync('node', ['--version'], { cwd: root, encoding: 'utf8' });
  if (node.status !== 0) throw new InputError('node --version failed: node is not on PATH');
  return { root, out, header, spec, steps, version: node.stdout.trim(), log, state };
}

export async function main(
  argv,
  { cwd = process.cwd(), log = console.log, error = console.error } = {},
) {
  const state = {
    stopped: false,
    stopChild: null,
    release: null,
    wake: new AbortController(),
  };
  const onSignal = () => {
    state.stopped = true;
    state.stopChild?.();
    state.wake.abort();
  };
  for (const signal of SIGNALS) process.on(signal, onSignal);
  try {
    const options = parseOptions(argv);
    if (options.help) {
      log(`${USAGE}\n${SPEC_HELP}`);
      return 0;
    }
    const prepared = await prepare(options, { cwd, log, state });
    mkdirSync(join(prepared.root, prepared.out), { recursive: true });
    const run = new Run(prepared);
    await run.runSteps();
    const written = run.complete && !state.stopped ? await run.writeEvidence() : null;
    if (state.stopped) {
      log('review-runner stopped by a signal: no evidence written');
      return 130;
    }
    log(
      `review-runner records=${written?.records ?? 0} gaps=${written?.gaps ?? 0} problems=${run.problems.length} evidence=${written ? `${run.out}/${EVIDENCE}` : '(not written)'}`,
    );
    return run.problems.length ? 1 : 0;
  } catch (caught) {
    if (!(caught instanceof InputError)) throw caught;
    error(caught.message);
    return 2;
  } finally {
    state.release?.();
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
