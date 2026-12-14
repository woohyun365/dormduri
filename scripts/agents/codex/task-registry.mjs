// Registration and acceptance of the Codex children a Parent dispatches. Before a spawn the Parent registers the spawn
// arguments its dispatch computed (`createDispatchRecommendation`, `createRetryDispatch`, `createReviewDispatch`); the
// project hook allows the spawn only when its plain arguments equal that unused registration and seals it into the
// allow record. After the child stops, acceptance runs the completion check and records the accepted stop; the hook
// then denies follow-up and message calls to that child, and a lane's retry after its primary was accepted. A child the
// Parent gives up after it ended is released instead, which denies resuming that child. Files live under `.artifacts/state/codex-native/<Parent session>/`, which children can write: the
// hook and the completion check require the fields a task name spells to spell it and read the seal from the protected
// hook records, so an edited file refuses rather than accepts. The Parent compares the rest (`reviewOf`) through the
// digest `codex:register` prints.
import { readFileSync, realpathSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveArtifactPath } from '../../artifacts/paths.mjs';
import { cellsIssue, checkStopAnalysis } from '../common/review-stop-analysis.mjs';
import { ALLOWED_ROLE_MODELS, getModelProfile, ROLE_EFFORTS } from './model-profiles.mjs';
import {
  ACCEPTANCE_SCHEMA,
  checkLaneCompletion,
  checkReviewCompletion,
  hookRecordDigest,
  isDispatchToken,
  isLaneId,
  laneTaskName,
  readHookRecords,
  registrationSpellsTask,
  reviewId,
  reviewTaskName,
} from './subagent-hook-records.mjs';

export const REGISTRY_SEGMENT = 'codex-native';
export const REGISTRATION_SCHEMA = 'knu-codex-task-registration/v1';
export const RELEASE_SCHEMA = 'knu-codex-task-release/v1';
const SESSION_ID = /^[A-Za-z0-9-]{1,128}$/u;
const REVIEW_DISPATCH_INPUTS = new Set(['laneIds', 'dispatchToken', 'round', 'stopAnalysis']);
// From this round a review dispatch carries the quality stop table file it was judged with (qa.md review rounds).
export const STOP_ANALYSIS_ROUND = 4;
const STOP_JUDGMENT_SCHEMA = 'review-stop-judgment/v1';
// The hook reads only task names in this form.
const TASK_NAME = /^[a-z0-9_]{1,128}$/u;

// The hook reads this directory from its own constant and cannot see the Parent's environment, so a configured
// artifact directory does not move it.
export function registryDirectory(root, sessionId) {
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId))
    throw new TypeError('registry session id is invalid');
  return resolveArtifactPath(root, [REGISTRY_SEGMENT, sessionId], {});
}

// The reviewer for one review round of a dispatch: the review role on its review profile model, at its pinned effort.
export function createReviewDispatch(input = {}) {
  for (const key of Object.keys(input ?? {}))
    if (!REVIEW_DISPATCH_INPUTS.has(key))
      throw new TypeError(`Unsupported review dispatch input: ${key}`);
  const { laneIds, dispatchToken, round = 1, stopAnalysis } = input ?? {};
  if (!Array.isArray(laneIds) || laneIds.length === 0 || !laneIds.every(isLaneId))
    throw new TypeError('A review dispatch names the lane ids it reviews.');
  if (
    stopAnalysis !== undefined &&
    !(
      typeof stopAnalysis?.path === 'string' &&
      stopAnalysis.path &&
      /^sha256:[0-9a-f]{64}$/u.test(stopAnalysis?.digest ?? '')
    )
  )
    throw new TypeError(
      'A review dispatch names its stop analysis table by path and sha256 digest.',
    );
  const profile = getModelProfile('review');
  const [role] = profile.roles;
  return {
    kind: 'review',
    reviewId: reviewId(dispatchToken, round),
    dispatchToken,
    round,
    reviewOf: [...laneIds],
    dispatchOwner: 'leader',
    spawnArguments: {
      task_name: reviewTaskName(dispatchToken, round),
      agent_type: role,
      model: profile.model,
      reasoning_effort: ROLE_EFFORTS[role],
      fork_turns: 'none',
    },
    ...(stopAnalysis === undefined
      ? {}
      : { stopAnalysis: { path: stopAnalysis.path, digest: stopAnalysis.digest } }),
  };
}

// The quality stop gate of a review round (qa.md review rounds, OSS-RL P6). Codex keeps no reviewer result in its
// registry, so from round 4 the judgment input is the table file of the token's adjudication records: its bytes are the
// digest the dispatch carries, the common check passes for this round, each round has one record of one review whose
// task is `review_<token>_<round>`, and when the table is a quality stop its three cells are filled. Returns null below
// round 4, else the judgment record's values; throws the refusal.
export function judgeReviewStop({ root, dispatchToken, round, stopAnalysis }) {
  if (!(round >= STOP_ANALYSIS_ROUND)) return null;
  if (stopAnalysis === undefined)
    throw new TypeError(
      `stop-analysis-required: review round ${round} takes the table of the earlier rounds (node scripts/agents/common/review-stop-analysis.mjs build) as --stop-analysis`,
    );
  let bytes;
  try {
    bytes = readFileSync(resolve(root, stopAnalysis.path));
  } catch {
    throw new TypeError(`stop-analysis-stale: ${stopAnalysis.path} is no longer a readable file`);
  }
  if (digest(bytes) !== stopAnalysis.digest)
    throw new TypeError(`stop-analysis-stale: ${stopAnalysis.path} changed after the dispatch`);
  let value;
  try {
    value = JSON.parse(bytes);
  } catch {
    throw new TypeError('stop-analysis-invalid: the table is not JSON');
  }
  const checked = checkStopAnalysis(value, { root, round });
  if (checked.issue) throw new TypeError(checked.issue);
  for (const { round: at, records } of checked.table.rounds) {
    const taskName = reviewTaskName(dispatchToken, at);
    if (records.length !== 1)
      throw new TypeError(
        `stop-analysis-invalid: round ${at} holds ${records.length} records; a Codex round has one reviewer`,
      );
    if (records[0].taskIds.length !== 1 || records[0].taskIds[0] !== taskName)
      throw new TypeError(
        `stop-analysis-invalid: the round ${at} record reviews ${records[0].taskIds.join(', ')}, not ${taskName} of this dispatch`,
      );
  }
  const { qualityStop } = checked.table.signals;
  if (qualityStop && checked.cellsMissing.length)
    throw new TypeError(cellsIssue(checked.cellsMissing));
  return {
    chain: 'codex',
    stopAnalysis: { path: stopAnalysis.path, digest: stopAnalysis.digest },
    qualityStop,
    cells: qualityStop ? 'complete' : 'not-required',
  };
}

// Writes `<task name>.json` once (exclusive create). A lane descriptor is a dispatch or retry dispatch; a review
// descriptor comes from createReviewDispatch().
export function registerDispatch({ root, sessionId, dispatch }) {
  const directory = registryDirectory(root, sessionId);
  const registration = { schema: REGISTRATION_SCHEMA, sessionId, ...describe(dispatch) };
  // A review dispatch, hand-made ones included, is judged again here; the registration keeps no table field.
  const judgment =
    registration.kind === 'review'
      ? judgeReviewStop({
          root,
          dispatchToken: registration.dispatchToken,
          round: registration.round,
          stopAnalysis: dispatch.stopAnalysis,
        })
      : null;
  if (
    registration.kind === 'lane' &&
    registration.retry &&
    readAcceptance({
      root,
      sessionId,
      taskName: laneTaskName(registration.laneId, registration.dispatchToken),
    })
  )
    throw new TypeError('lane-accepted: the primary child was accepted, so the lane has no retry.');
  mkdirSync(directory, { recursive: true });
  try {
    writeFileSync(join(directory, `${registration.taskName}.json`), JSON.stringify(registration), {
      flag: 'wx',
    });
  } catch (error) {
    if (error.code === 'EEXIST')
      throw new TypeError(`task already registered: ${registration.taskName}`);
    throw error;
  }
  // The judgment record of a round 4 or later review, beside the review-run records of that review id.
  if (judgment)
    writeFileSync(
      join(directory, `${registration.reviewId}.stop-analysis.json`),
      `${JSON.stringify({ schema: STOP_JUDGMENT_SCHEMA, reviewId: registration.reviewId, round: registration.round, ...judgment })}\n`,
    );
  return registration;
}

function describe(dispatch) {
  const spawn = dispatch?.spawnArguments;
  if (!spawn || typeof spawn !== 'object') throw new TypeError('A dispatch needs spawn arguments.');
  const { dispatchToken } = dispatch;
  if (!isDispatchToken(dispatchToken))
    throw new TypeError('A registration needs a dispatch token.');
  if (
    dispatch.kind === 'review' ? !dispatch.reviewOf?.every?.(isLaneId) : !isLaneId(dispatch.laneId)
  )
    throw new TypeError('A registration needs lowercase kebab-case lane ids.');
  const base =
    dispatch.kind === 'review'
      ? {
          taskName: reviewTaskName(dispatchToken, dispatch.round),
          kind: 'review',
          reviewId: reviewId(dispatchToken, dispatch.round),
          dispatchToken,
          round: dispatch.round,
          reviewOf: [...dispatch.reviewOf],
        }
      : {
          taskName: laneTaskName(dispatch.laneId, dispatchToken, {
            retry: dispatch.retryOf !== undefined,
          }),
          kind: 'lane',
          laneId: dispatch.laneId,
          dispatchToken,
          retry: dispatch.retryOf !== undefined,
        };
  if (spawn.task_name !== base.taskName)
    throw new TypeError(`The spawn task name must be ${base.taskName}.`);
  if (
    !Object.hasOwn(ALLOWED_ROLE_MODELS, spawn.agent_type) ||
    !ALLOWED_ROLE_MODELS[spawn.agent_type].includes(spawn.model)
  )
    throw new TypeError('The spawn role and model are not an allowed profile pair.');
  if (spawn.reasoning_effort !== ROLE_EFFORTS[spawn.agent_type])
    throw new TypeError('The spawn effort must be the role pin.');
  if (spawn.fork_turns !== 'none')
    throw new TypeError('A registered spawn is a fresh fork (fork_turns none).');
  return {
    ...base,
    spawnArguments: {
      task_name: spawn.task_name,
      agent_type: spawn.agent_type,
      model: spawn.model,
      reasoning_effort: spawn.reasoning_effort,
      fork_turns: spawn.fork_turns,
    },
  };
}

export function readRegistration({ root, sessionId, taskName }) {
  checkTaskName(taskName);
  const text = readTask(root, sessionId, `${taskName}.json`);
  return text === null ? null : { registration: JSON.parse(text), digest: digest(text) };
}

export function readAcceptance({ root, sessionId, taskName }) {
  checkTaskName(taskName);
  const text = readTask(root, sessionId, `${taskName}.accepted.json`);
  return text === null ? null : JSON.parse(text);
}

export function readRelease({ root, sessionId, taskName }) {
  checkTaskName(taskName);
  const text = readTask(root, sessionId, `${taskName}.released.json`);
  return text === null ? null : JSON.parse(text);
}

// Accepts a stopped child once: its registration exists, its completion check passes against the caller's contract
// role and model, and (for a lane retry) the primary child was not accepted. The record names the accepted stop.
export function acceptTask({
  root,
  sessionId,
  taskName,
  expectedRole,
  expectedModel,
  observation,
  now,
}) {
  const found = readRegistration({ root, sessionId, taskName });
  const refused = (reason) => ({
    accepted: false,
    reason,
    agentId: null,
    agentType: null,
    model: null,
    effort: null,
  });
  if (found === null) return refused('registration-missing');
  const { registration } = found;
  if (
    registration?.taskName !== taskName ||
    registration.sessionId !== sessionId ||
    !registrationSpellsTask(registration)
  )
    return refused('registration-invalid');
  let verdict;
  if (registration.kind === 'review') {
    verdict = checkReviewCompletion({
      observation,
      dispatchToken: registration.dispatchToken,
      round: registration.round,
    });
    if (verdict.accepted && (verdict.agentType !== expectedRole || verdict.model !== expectedModel))
      return refused('registration-mismatch');
  } else {
    const { retry } = registration;
    if (
      retry &&
      readAcceptance({
        root,
        sessionId,
        taskName: laneTaskName(registration.laneId, registration.dispatchToken),
      })
    )
      return refused('lane-accepted');
    verdict = checkLaneCompletion({
      observation,
      laneId: registration.laneId,
      dispatchToken: registration.dispatchToken,
      expectedRole,
      expectedModel,
      retry,
    });
  }
  if (!verdict.accepted) return verdict;
  const own = observation.records.filter(
    (record) => record?.sessionId === sessionId && record.agentId === verdict.agentId,
  );
  const stop = own.findLast(({ event }) => event === 'SubagentStop');
  const allow = observation.records.findLast(
    (record) =>
      record?.sessionId === sessionId &&
      record.event === 'PreToolUse' &&
      record.decision === 'allow' &&
      record.input?.task_name === taskName,
  );
  const acceptance = {
    schema: ACCEPTANCE_SCHEMA,
    sessionId,
    taskName,
    kind: registration.kind,
    agentId: verdict.agentId,
    stopDigest: hookRecordDigest(stop),
    registrationDigest: allow.registration.digest,
    acceptedAt: now ?? new Date().toISOString(),
  };
  try {
    writeFileSync(
      join(registryDirectory(root, sessionId), `${taskName}.accepted.json`),
      JSON.stringify(acceptance),
      { flag: 'wx' },
    );
  } catch (error) {
    if (error.code === 'EEXIST') throw new TypeError(`task already accepted: ${taskName}`);
    throw error;
  }
  return { ...verdict, acceptance };
}

// Releases a task the root spawned and never accepted, once, when the Parent states its child ended (`ended`) and the
// session records do not show the child running: no start, follow-up or resume after its last stop. A spawn whose tool
// failed after the allow has no child, so the statement is the only evidence. The hook then treats the task as closed:
// follow-up or message calls to it are denied.
export function releaseTask({ root, sessionId, taskName, ended, observation, now }) {
  const refused = (reason) => ({ released: false, reason });
  const found = readRegistration({ root, sessionId, taskName });
  if (found === null) return refused('registration-missing');
  const { registration } = found;
  if (
    registration?.taskName !== taskName ||
    registration.sessionId !== sessionId ||
    !registrationSpellsTask(registration)
  )
    return refused('registration-invalid');
  if (readAcceptance({ root, sessionId, taskName })) return refused('task-accepted');
  if (ended !== true) return refused('ended-required');
  if (observation?.malformed !== 0 || !Array.isArray(observation.records))
    return refused('observation-malformed');
  const own = observation.records.filter((record) => record?.sessionId === sessionId);
  if (
    !own.some(
      (record) =>
        record.event === 'PreToolUse' &&
        record.caller === 'root' &&
        record.decision === 'allow' &&
        record.input?.task_name === taskName,
    )
  )
    return refused('spawn-missing');
  const taskPath = `/root/${taskName}`;
  const agentIds = [
    ...new Set(
      own
        .filter(({ event, agentPath }) => event === 'SubagentStart' && agentPath === taskPath)
        .map(({ agentId }) => agentId),
    ),
  ];
  // A resumed child gets no new start, only the next stop, so a follow-up the hook let through (from any caller)
  // reopens it.
  const names = new Set([taskName, taskPath, ...agentIds]);
  let running = false;
  for (const record of own) {
    if (record.event === 'SubagentStart' && record.agentPath === taskPath) running = true;
    else if (record.event === 'SubagentStop' && agentIds.includes(record.agentId)) running = false;
    else if (
      record.event === 'PreToolUse' &&
      record.decision !== 'deny' &&
      /followup_task$/u.test(record.toolName ?? '') &&
      names.has(record.input?.target)
    )
      running = true;
  }
  if (running) return refused('child-running');
  const release = {
    schema: RELEASE_SCHEMA,
    sessionId,
    taskName,
    agentIds,
    releasedAt: now ?? new Date().toISOString(),
  };
  try {
    writeFileSync(
      join(registryDirectory(root, sessionId), `${taskName}.released.json`),
      JSON.stringify(release),
      { flag: 'wx' },
    );
  } catch (error) {
    if (error.code === 'EEXIST') throw new TypeError(`task already released: ${taskName}`);
    throw error;
  }
  return { released: true, release };
}

function checkTaskName(taskName) {
  if (typeof taskName !== 'string' || !TASK_NAME.test(taskName))
    throw new TypeError(`task name is invalid: ${taskName}`);
}

function readTask(root, sessionId, name) {
  try {
    return readFileSync(join(registryDirectory(root, sessionId), name), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function digest(text) {
  return `sha256:${createHash('sha256').update(text).digest('hex')}`;
}

// node scripts/htyc.mjs codex:register -- --dispatch <descriptor or {dispatches} JSON file> [--session <parent thread id>]
// node scripts/htyc.mjs codex:accept -- --task <task name> --role <agent_type> --model <contract model> [--session <parent thread id>]
// node scripts/htyc.mjs codex:release -- --task <task name> --ended [--session <parent thread id>]
// The session defaults to CODEX_THREAD_ID, which Codex sets for the Parent's shell commands.
export function runRegistryCommand(argv, { root, env = process.env }) {
  const [command, ...rest] = argv.filter((arg, index) => !(arg === '--' && index <= 1));
  const keys = {
    register: ['--dispatch', '--session'],
    accept: ['--task', '--role', '--model', '--session'],
    release: ['--task', '--ended', '--session'],
  };
  // Flags that take no value.
  const flags = new Set(['--ended']);
  if (!Object.hasOwn(keys, command)) throw new TypeError('expected register, accept or release');
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const key = rest[index];
    if (keys[command].includes(key) && flags.has(key)) {
      options[key.slice(2)] = true;
      continue;
    }
    if (!keys[command].includes(key) || rest[index + 1] === undefined)
      throw new TypeError(`unexpected ${command} argument: ${key}`);
    options[key.slice(2)] = rest[(index += 1)];
  }
  // registryDirectory() refuses a missing or unsafe session id before any file is read or written.
  const sessionId = options.session ?? env.CODEX_THREAD_ID;
  if (command === 'register') {
    if (!options.dispatch) throw new TypeError('--dispatch is required');
    const file = JSON.parse(readFileSync(options.dispatch, 'utf8'));
    const dispatches = Array.isArray(file?.dispatches) ? file.dispatches : [file];
    // The digest is what the hook seals and the acceptance records, so the Parent can compare both with it.
    const registered = dispatches.map((dispatch) => {
      const { taskName, spawnArguments } = registerDispatch({ root, sessionId, dispatch });
      const { digest } = readRegistration({ root, sessionId, taskName });
      return { taskName, digest, spawnArguments };
    });
    return { exitCode: 0, stdout: `${JSON.stringify({ sessionId, registered }, null, 2)}\n` };
  }
  if (command === 'release') {
    if (!options.task) throw new TypeError('--task is required');
    const { records, malformed } = readHookRecords({ root, sessionId });
    const verdict = releaseTask({
      root,
      sessionId,
      taskName: options.task,
      ended: options.ended === true,
      observation: { sessionId, records, malformed },
    });
    return {
      exitCode: verdict.released ? 0 : 1,
      stdout: `${JSON.stringify({ sessionId, taskName: options.task, ...verdict }, null, 2)}\n`,
    };
  }
  if (!options.task || !options.role || !options.model)
    throw new TypeError('--task, --role and --model are required');
  const { records, malformed } = readHookRecords({ root, sessionId });
  const verdict = acceptTask({
    root,
    sessionId,
    taskName: options.task,
    expectedRole: options.role,
    expectedModel: options.model,
    observation: { sessionId, records, malformed },
  });
  return {
    exitCode: verdict.accepted ? 0 : 1,
    stdout: `${JSON.stringify({ sessionId, taskName: options.task, ...verdict }, null, 2)}\n`,
  };
}

// Compare real paths: module URLs resolve symlinks, argv does not (a silent exit 0 would read as accepted).
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { exitCode, stdout } = runRegistryCommand(process.argv.slice(2), {
      root: resolve(import.meta.dirname, '../../..'),
    });
    process.stdout.write(stdout);
    process.exitCode = exitCode;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
