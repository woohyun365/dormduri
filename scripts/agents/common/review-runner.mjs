// Review runner: runs the steps a spec declares, one after the other, and writes what a review round registers: one new
// log for each step and the runner evidence JSON (`{ runner, gaps, records }`). The tool holds no value of a repository or
// of a round: the spec names every command, limit, lock place and log line. A log is the review header, the
// `node --version` value, the command line, the output, `seconds=<n>` and the exit the command itself gave (`exit=<n>`).
// The exit of a step that is a script is that script's own: a failure it hides inside does not show in it.
// Rules and usage: docs/development/agent-workflows/adapters/claude-same-host-review.md
//
// Usage: node scripts/agents/common/review-runner.mjs --spec <JSON> --header "<logHeader>" --out <new directory>
//          [--root <repo>]
// --out is a directory that does not exist yet, under .artifacts/ or a plan unit work/ directory. It gets `<step id>.log`
// for each step, `runner-evidence.json` and `runner-log-check.log` (the output of runner-log-check on that evidence).
// Exit 0 = every step ended with its expected exit and the evidence passed runner-log-check, 1 = a problem (each one a
// `problem <kind> <step>` line), 2 = input error (a wrong option or spec, before any step runs), 130 = stopped by a signal
// (SIGINT, SIGTERM or SIGHUP, at any point of the run): no step starts after it and no evidence is left. A command that is
// stopped, by a signal or at its time limit, gets SIGTERM and 5 seconds later SIGKILL, with every process it started, and
// a lock is given back only when they have ended.
// A step that ended with another exit than expected stays in the evidence as it is (`unexpected-exit`, `timed-out`). A
// problem that leaves a record incomplete writes no evidence: a `result` pattern no log line matches (`result-missing`),
// a run plan that cannot be read (`run-plan-unreadable`), a listed output that is not there (`output-missing`), a lock
// not taken in time (`lock-timeout`), a failed `stopOnFailure` step (`stopped`). Fix the spec and take the finished
// steps with `reuse`.
//
// Spec: { "runner": "<ASCII id>", "steps": [...], "environment"?: "<text of every record>", "gaps"?: [{ check, reason,
//         receiver }], "lock"?: { directory, owner, waitSeconds, pollSeconds?, ready? } }
// `{out}` in a step's text is the output directory from the repository root and `{header}` is the review header (a record
// shows it as `<logHeader>`). Steps, each with an `id` that names its log:
//   command   { id, command: [argv], timeoutSeconds, result: ["<regex>", ...], label?, purpose?: "red", expectedExit?,
//               trace?, coverageDir?, outputs?, cwd?, lock?, stopOnFailure?, runPlan?, testsFrom?, reuse? }
//             `result`: for each pattern the text it matches on the last matching log line becomes a fragment of the
//             record; `exit=<n>` always is one, so a step whose exit is its only result gives [].
//             `trace`: true runs the command under runner-read-trace, which writes the log, from the repository root.
//             `coverageDir`: the NODE_V8_COVERAGE directory, below {out}. `outputs`: more files of the record.
//             `runPlan`: the run plan file the command writes (evidence-selector plan). Its `gaps` rows go to the
//             evidence `gaps` and the file is an output of the record; the test lists beside it are not (they have no
//             header line, and the plan names the closed unaffected tests itself).
//             `testsFrom`: the id of an earlier `runPlan` step, whose `local` tests end the command; an empty list
//             skips the step.
//             `reuse`: the output directory of an earlier run. The step does not run: its log there is taken when it has
//             this header, this command line and an exit line. {out} of the step is that directory. A record without the
//             `environment` of the spec names the node version of that log.
//   base      { id, base: "<ref>", label? } records the commit of the base branch and its merge-base with HEAD at the
//             start and at the end of the run, as the checkout knows them (a fetch is a step of its own).
//   carry     { id, carry: { evidence, record, reviewId } } takes the named record of an earlier round's evidence with
//             `carriedFrom`. The review registration checks it against that round; runner-log-check here reads the
//             records of this run only.
// `lock`: a step with `lock`: true holds the directory (made with mkdir, with an `owner` file) while it runs. `ready` is
// a command that must exit 0 once the lock is held; else the lock is given back and taken again after the poll time.

import { spawn, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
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
import { HEADER, recordName } from './runner-log-check.mjs';

class InputError extends Error {}

const USAGE =
  'usage: review-runner --spec <JSON> --header "<logHeader>" --out <new directory> [--root <repo>]';
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
const RUNNER_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u;
const STEP_ID = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const REVIEW_ID = /^[a-z0-9]{8}-[a-f0-9]{8}$/u;
const EXIT_LINE = /^exit=(-?\d+)$/u;
const EVIDENCE = 'runner-evidence.json';
const OWN_EVIDENCE = 'runner-evidence.own.json';
const CHECK = 'runner-log-check';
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

const text = (value) => typeof value === 'string' && value.trim() !== '';
const texts = (value) => Array.isArray(value) && value.length > 0 && value.every(text);
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const positive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
// The roots a review registration takes runner outputs from.
const ARTIFACTS = `${workspaceRoot('artifacts').path}/`;
const evidencePath = (path) => path.startsWith(ARTIFACTS) || unitWorkDirectory(path) !== null;
const NOT_EVIDENCE = `is not under ${ARTIFACTS} or a plan unit work/ directory`;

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
  need(texts(step.command), 'command is a list of texts (argv)');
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
    need(step[key] === undefined || text(step[key]), `${key} is a text`);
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
  if (spec.environment !== undefined && !text(spec.environment)) issues.push('environment text');
  issues.push(...runnerGapIssues(spec.gaps));
  if (spec.lock !== undefined) {
    const lock = object(spec.lock) ? spec.lock : {};
    issues.push(...unknownKeys(lock, LOCK_KEYS, 'lock'));
    if (!text(lock.directory) || !isAbsolute(lock.directory))
      issues.push('lock.directory is an absolute path');
    if (!text(lock.owner) || lock.owner.includes('\n')) issues.push('lock.owner is one line');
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
        issues.push(`${where}.carry is { ${CARRY_FIELDS.join(', ')} }`);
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
  return issues;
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
  for (const path of [...prepared.outputs, ...(prepared.runPlan ? [prepared.runPlan] : [])])
    if (isAbsolute(path) || !evidencePath(path)) issues.push(`${path} ${NOT_EVIDENCE}`);
  if (prepared.coverageDir !== undefined && !inside(`${at}/`, prepared.coverageDir))
    issues.push(`coverageDir ${prepared.coverageDir} is not below {out}`);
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
// Waits until a stopped process group has no process left. What ignored SIGTERM gets SIGKILL at `killAt`; one that even
// SIGKILL does not end (a process stuck in the kernel) is given up after a second grace time.
async function groupEnded(signalGroup, killAt) {
  while (signalGroup(0) && Date.now() < killAt + KILL_GRACE_MS) {
    if (Date.now() >= killAt) signalGroup('SIGKILL');
    await sleep(GROUP_POLL_MS);
  }
}

// Runs one command in a process group of its own, so stopping it (at the time limit or by a signal) ends the processes it
// started too.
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
      if (failure) return done({ exit: NOT_STARTED, timedOut, failure });
      if (killAt !== null) await groupEnded(signalGroup, killAt);
      done({ exit: timedOut ? TIMED_OUT : (code ?? 128 + constants.signals[signal]), timedOut });
    };
    child.on('error', (error) => {
      failure = error;
      finish();
    });
    child.on('close', (code, signal) => failure ?? finish(code, signal));
  });
}

// Runs a command into a new log: header, node version, command line, output, time and exit.
async function runLogged({ root, header, version, log, line, argv, cwd, env, seconds, state }) {
  const path = join(root, log);
  writeFileSync(path, `${header}\n${version}\n$ ${line}\n`, { flag: 'wx' });
  const fd = openSync(path, 'a');
  const started = Date.now();
  let result;
  try {
    result = await runProcess(argv, { cwd, env, stdio: ['ignore', fd, fd], seconds, state });
  } finally {
    closeSync(fd);
  }
  endLog(path, result, seconds, started);
  return result;
}

function endLog(path, { exit, timedOut, failure }, seconds, started) {
  const ending = [
    ...(readFileSync(path, 'utf8').endsWith('\n') ? [] : ['']),
    ...(failure ? [`review-runner: ${failure.message}`] : []),
    ...(timedOut ? [`review-runner: stopped at the time limit of ${seconds}s`] : []),
    `seconds=${Math.round((Date.now() - started) / 1000)}`,
    `exit=${exit}`,
    '',
  ];
  appendFileSync(path, ending.join('\n'));
}

// The log is the trace wrapper's own. Only a wrapper that was stopped leaves a log without its exit line.
async function runTraced({ root, header, step, argv, env, state }) {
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
  if (!existsSync(path)) writeFileSync(path, `${header}\n`);
  if (logExit(readFileSync(path, 'utf8').split('\n')) === null)
    endLog(path, result, step.timeoutSeconds, started);
  return result;
}

function logExit(lines) {
  const last = lines.findLast((line) => line.trim() !== '');
  const exit = EXIT_LINE.exec(last ?? '');
  return exit ? Number(exit[1]) : null;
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
// The last text each pattern matches on the lines after the header and the command line, and the patterns none match.
function resultFragments(lines, patterns) {
  const from = lines.findIndex((line) => line.startsWith('$ ')) === 2 ? 3 : 2;
  const found = [];
  const missing = [];
  for (const pattern of patterns) {
    const expression = new RegExp(pattern, 'u');
    const match = lines
      .slice(from)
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
  environment:
    environment ?? `node ${fields.version ?? version}, ${process.platform} ${process.arch}`,
  observedResult: [...fields.found, `exit=${fields.exit}`].map((part) => `\`${part}\``).join(', '),
  outputPaths: fields.outputPaths,
  ...(fields.coverageDir === undefined ? {} : { coverageDir: fields.coverageDir }),
  sourceDigest: digest,
});

// A log of an earlier run that stands for the step: the same header (the same snapshot), the same command line, an exit.
function reusedLog(root, header, step, tests) {
  const refuse = (why) => ({ refused: `reuse: ${step.log} ${why}` });
  if (!existsSync(join(root, step.log))) return refuse('is not there');
  const lines = readFileSync(join(root, step.log), 'utf8').split('\n');
  if (lines[0] !== header) return refuse('has another header, so another snapshot');
  let line = lines[2];
  if (step.traceFile) {
    const trace = join(root, step.traceFile);
    if (!existsSync(trace)) return refuse('has no trace beside it');
    line = `$ ${JSON.parse(readFileSync(trace, 'utf8')).argv?.join(' ')}`;
  }
  if (line !== `$ ${commandText(step, tests)}`) return refuse('is of another command');
  const exit = logExit(lines);
  if (exit === null) return refuse('has no exit line');
  return { exit, timedOut: exit === TIMED_OUT, version: lines[1] };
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
    if (step.trace) return runTraced({ root, header, step, argv, env, state });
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
    let result;
    if (step.reuse !== undefined) {
      result = reusedLog(this.root, this.header, step, tests);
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

  judge(step, tests, { exit, timedOut, version }) {
    const lines = readFileSync(join(this.root, step.log), 'utf8').split('\n');
    const reused = step.reuse === undefined ? '' : ' (reused)';
    this.log(`step ${step.id} exit=${exit}${reused}`);
    const expected = step.expectedExit ?? 0;
    const failed = exit !== expected;
    if (timedOut) this.problem('timed-out', step.id, `limit ${step.timeoutSeconds}s`);
    else if (failed) this.problem('unexpected-exit', step.id, `exit ${exit}, expected ${expected}`);
    const { found, missing } = resultFragments(lines, step.result);
    for (const pattern of missing)
      this.problem('result-missing', step.id, `no line of ${step.log} matches ${pattern}`, {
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
      version,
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

  // Runs the command steps in order; the base readings frame them and carried records need no run.
  async runSteps() {
    const starts = new Map();
    for (const step of this.steps)
      if (step.base !== undefined) starts.set(step.id, baseReading(this.root, step.base));
    for (const step of this.steps) {
      if (step.command === undefined) continue;
      if (!(await this.command(step)) || this.state.stopped) break;
    }
    if (this.state.stopped) return;
    for (const step of this.steps) {
      if (step.base !== undefined) this.endBase(step, starts.get(step.id));
      if (step.carry !== undefined)
        this.records.set(step.id, carriedRecord(this.root, step, this.digest));
    }
  }

  // The evidence, and runner-log-check on the records of this run. A run stopped during the check leaves no evidence.
  async writeEvidence() {
    const records = this.steps.map((step) => this.records.get(step.id)).filter(Boolean);
    const seen = new Set();
    const gaps = this.gaps.filter((gap) => {
      const key = JSON.stringify(GAP_FIELDS.map((field) => gap[field]));
      return !seen.has(key) && seen.add(key);
    });
    const save = (name, value) =>
      writeFileSync(join(this.root, this.out, name), `${JSON.stringify(value, null, 2)}\n`);
    save(EVIDENCE, { runner: this.spec.runner, gaps, records });
    const own = records.filter((record) => record.carriedFrom === undefined);
    const checked = own.length === records.length ? EVIDENCE : OWN_EVIDENCE;
    if (checked === OWN_EVIDENCE)
      save(OWN_EVIDENCE, { runner: this.spec.runner, gaps, records: own });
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
      if (line.startsWith('record ')) this.log(line);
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
      },
    }));
  } catch (error) {
    throw new InputError(`${error.message}\n${USAGE}`);
  }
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
  if (!path || path.startsWith('..') || isAbsolute(path) || !evidencePath(path))
    throw new InputError(`${given} ${NOT_EVIDENCE}`);
  return path;
}

async function prepare(argv, { cwd, log, state }) {
  const options = parseOptions(argv);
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
  const steps = spec.steps.map((step) => prepareStep(step, { root, out, header }));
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
    const prepared = await prepare(argv, { cwd, log, state });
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
