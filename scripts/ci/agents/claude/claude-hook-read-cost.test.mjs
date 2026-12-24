// The cost rule of the paths that run by themselves (umbrella D-OSS-42, OSS-RL P11): what a Claude hook, a registration
// or a settlement reads grows with the work open now, never with the records of finished work. The measure is the number
// of state files whose content is read, not the time: the same open work beside one set of finished records and beside
// ten gives the same number. Listing names and asking whether a file exists do not count.
//
// Every Claude hook entry of the repository has a case here: the entries of .claude/settings.json and of the role and
// skill heads under .claude/ are compared with the `hooks` of the cases, so an added entry fails until it has one. The git
// hooks and the Codex hooks are not listed: the commit check and the Codex message hook still read finished work
// (umbrella registry S246, S248), and the changes that mend them add their cases.
// Two commands beside the hooks have a case as well: the completion of a task with a linked reviewer and the open packet
// check (`claude:review-packet-open` without `--all`).
// The first registration of a checkout without an index is no case: it reads the older records once to name them.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs, {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, join, relative, resolve } from 'node:path';
import test from 'node:test';

import {
  ROLE_EFFORT,
  fixture,
  writeChildTranscript,
  writeRole,
} from './fixtures/claude-native-session-fixture.mjs';
import {
  SESSION as SENSOR_SESSION,
  UNFORMATTED,
  sensorRepo,
} from '../common/fixtures/edit-sensors-repo.mjs';
import {
  guardClaudeNativeFileWrite,
  guardClaudeReviewRead,
  handleClaudeNativeSessionEvent,
  registerClaudeNativeTask,
  releaseClaudeNativeTask,
} from '../../../agents/claude/native-session.mjs';
import {
  buildClaudeNativeReview,
  prepareClaudeNativeTask,
  settleClaudeNativeTask,
} from '../../../agents/claude/native-task-helper.mjs';
import { checkOpenPackets } from '../../../agents/claude/review-packet-open.mjs';
import {
  EDIT_SENSOR_WORKSPACES,
  claudeSensorHook,
  recordParentBaseline,
} from '../../../agents/common/edit-sensors.mjs';

const repo = resolve(import.meta.dirname, '../../../..');

// ---- The count: each state file (under .artifacts/) this process opens to read. ----
let reads = null;
{
  const { readFileSync: readFile, openSync: open } = fs;
  let inside = false;
  const note = (path) => {
    if (reads !== null && !inside && String(path).includes('/.artifacts/'))
      reads.push(String(path));
  };
  fs.readFileSync = (path, ...rest) => {
    let content;
    const outer = inside;
    inside = true;
    try {
      content = readFile(path, ...rest);
    } finally {
      inside = outer;
    }
    if (typeof path !== 'number') note(path);
    return content;
  };
  fs.openSync = (path, flags = 'r', ...rest) => {
    const fd = open(path, flags, ...rest);
    if (/^r/u.test(String(flags)) || flags === fs.constants.O_RDONLY) note(path);
    return fd;
  };
  syncBuiltinESMExports();
}
function counted(run) {
  reads = [];
  try {
    return { result: run(), reads };
  } finally {
    reads = null;
  }
}

// ---- A repository with one open review that binds bound.md, its running reviewer, and `past` sets of finished work. ----
const STATE = '.artifacts/state';
const TEMPLATE_CHILD = 'template-child';
const digest = (value) => `sha256:${createHash('sha256').update(value).digest('hex')}`;
const short = () => randomUUID().slice(0, 8);

function workspace(t, past) {
  const f = fixture(t);
  const root = realpathSync(f.root);
  const registry = join(root, STATE, 'claude-native');
  const packets = join(root, STATE, 'claude-review-packets');
  writeRole(root, 'knu_reviewer', 'Read, Grep, Glob', 'Read only.');
  writeFileSync(join(root, '.git/info/exclude'), '.artifacts/\n.claude/agents/knu_reviewer.md\n');
  f.input.nativeRequest.expiresAt = new Date(Date.now() + 20 * 60_000).toISOString();
  const session = (event) => handleClaudeNativeSessionEvent(event, { root });
  const register = () => {
    const sessionId = randomUUID();
    const task = registerClaudeNativeTask({
      ...f.options,
      workflowInput: structuredClone(f.input),
      sessionId,
    });
    const call = {
      hook_event_name: 'PreToolUse',
      session_id: sessionId,
      cwd: root,
      permission_mode: 'auto',
      tool_name: 'Agent',
      tool_use_id: `tool-${sessionId.slice(0, 8)}`,
      tool_input: task.invocation,
    };
    return { ...task, call };
  };
  // The transcript of a registered child and the events of its background run.
  const child = (task, agentId) => {
    const { prompt, subagent_type: role } = task.invocation;
    const transcript = writeChildTranscript(root, {
      sessionId: task.call.session_id,
      agentId,
      prompt,
      model: f.options.expectedResolvedModel,
      effort: ROLE_EFFORT[role],
    });
    writeFileSync(
      transcript,
      `${JSON.stringify({
        type: 'user',
        sessionId: task.call.session_id,
        message: {
          content: `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${task.call.tool_use_id}</tool-use-id>\n<status>completed</status>\n</task-notification>`,
        },
      })}\n`,
    );
    return {
      launch: {
        ...task.call,
        hook_event_name: 'PostToolUse',
        transcript_path: transcript,
        tool_response: {
          status: 'async_launched',
          agentId,
          resolvedModel: f.options.expectedResolvedModel,
          prompt,
        },
      },
      stop: {
        hook_event_name: 'SubagentStop',
        session_id: task.call.session_id,
        cwd: root,
        agent_id: agentId,
        agent_type: role,
        agent_transcript_path: join(
          transcript.slice(0, -'.jsonl'.length),
          'subagents',
          `agent-${agentId}.jsonl`,
        ),
        transcript_path: transcript,
      },
    };
  };

  // Finished records are copies of one task that ended the ordinary way.
  const template = register();
  assert.deepEqual(session(template.call), {});
  const run = child(template, TEMPLATE_CHILD);
  session(run.launch);
  session(run.stop);
  const files = Object.fromEntries(
    readdirSync(template.evidenceDirectory).map((name) => [
      name,
      readFileSync(join(template.evidenceDirectory, name), 'utf8'),
    ]),
  );
  assert.ok(files['completion.json'], 'the template task completed');
  let clock = Date.now() - 24 * 60 * 60_000;
  const record = ({
    review,
    subject,
    called = true,
    completed = called,
    released = false,
  } = {}) => {
    const taskId = randomUUID();
    const sessionId = randomUUID();
    const agentId = `child-${taskId.slice(0, 8)}`;
    const { record: stored, invocation } = JSON.parse(files['task.json']);
    Object.assign(stored, { taskId, sessionId });
    clock += 1000;
    stored.input.nativeRequest.issuedAt = new Date(clock).toISOString();
    if (!called) stored.input.nativeRequest.expiresAt = new Date(clock + 60_000).toISOString();
    if (subject) stored.independentReview = { subjectTaskId: subject };
    if (review) {
      stored.input.nativeRequest.task.role = 'knu_reviewer';
      invocation.subagent_type = 'knu_reviewer';
      stored.prompt = `Review.\nKNU_REVIEW_PACKET_FILE:${STATE}/claude-review-packets/${review}.json sha256:${'0'.repeat(64)}\nRead it first.`;
    }
    invocation.prompt = `${stored.prompt}\n\nKNU_NATIVE_TASK:${taskId}:${digest(JSON.stringify(stored))}`;
    const dir = join(registry, taskId);
    mkdirSync(dir);
    writeFileSync(join(dir, 'task.json'), JSON.stringify({ record: stored, invocation }));
    const copied = !called
      ? []
      : Object.keys(files).filter(
          (name) =>
            name !== 'task.json' && (completed || ['attempt.json', 'launch.json'].includes(name)),
        );
    for (const name of copied)
      writeFileSync(
        join(dir, name),
        files[name]
          .replaceAll(template.taskId, taskId)
          .replaceAll(template.call.session_id, sessionId)
          .replaceAll(TEMPLATE_CHILD, agentId),
      );
    if (completed)
      writeFileSync(join(registry, 'pending-stops', `${sessionId}-${agentId}.json`), '{}');
    if (released) writeFileSync(join(dir, 'observation-error.json'), '{"reason":"released"}');
    return taskId;
  };
  mkdirSync(packets, { recursive: true });
  const packet = (path) => {
    const review = `${short()}-${short()}`;
    const write = (name, value) =>
      writeFileSync(join(packets, `${review}.${name}.json`), JSON.stringify(value));
    write('inputs', { reviewId: review, files: { [path]: `sha256:${'1'.repeat(64)}` } });
    write('open', { reviewId: review });
    return { review, settle: (taskId) => write('settled', { taskId, valid: true }) };
  };
  for (let set = 0; set < past; set += 1) {
    // An ended task, and a registration never called.
    record();
    record({ called: false });
    // A settled review.
    const settled = packet('bound.md');
    settled.settle(record({ review: settled.review }));
    // A settled review of another registered task.
    const linked = packet('bound.md');
    linked.settle(record({ review: linked.review, subject: randomUUID() }));
    // A released review.
    record({ review: packet('bound.md').review, completed: false, released: true });
    // A released review registered again and settled.
    const again = packet('bound.md');
    record({ review: again.review, completed: false, released: true });
    again.settle(record({ review: again.review }));
    // A review two tasks judged; the later one closed it.
    const twice = packet('bound.md');
    record({ review: twice.review });
    twice.settle(record({ review: twice.review }));
    // A review never called.
    record({ review: packet('bound.md').review, called: false });
  }
  record({ review: packet('bound.md').review, completed: false });
  // The first registration after the older records names them.
  register();
  return { root, registry, session, register, child };
}

const decision = (output) => output?.hookSpecificOutput?.permissionDecision ?? 'pass';
const save = (w, path, extra = {}) =>
  decision(
    guardClaudeNativeFileWrite(
      {
        hook_event_name: 'PreToolUse',
        session_id: randomUUID(),
        cwd: w.root,
        tool_name: 'Edit',
        tool_input: { file_path: join(w.root, path) },
        ...extra,
      },
      { root: w.root },
    ),
  );

// ---- The cases, run in this order on one workspace. `run` answers what `expected` names; `hooks` are the entries a case
// stands for, as hookEntries writes them. ----
const SETTINGS = '.claude/settings.json';
const READ_ROLES = ['knu_explorer', 'knu_explorer_xhigh', 'knu_researcher', 'knu_reviewer'];
const CASES = [
  {
    name: 'SessionStart',
    hooks: [`${SETTINGS} SessionStart * --hook`],
    expected: 'SessionStart',
    run: (w) =>
      w.session({ hook_event_name: 'SessionStart', session_id: randomUUID(), cwd: w.root })
        .hookSpecificOutput.hookEventName,
  },
  {
    name: 'a save of the path an open review binds',
    hooks: [`${SETTINGS} PreToolUse Edit|Write|NotebookEdit --hook --file-guard`],
    expected: 'ask',
    run: (w) => save(w, 'bound.md'),
  },
  {
    name: 'a save of a path a running task compares',
    expected: 'ask',
    run: (w) => save(w, 'free.md'),
  },
  {
    name: 'a save of a path nothing binds',
    expected: 'pass',
    run: (w) => save(w, '.artifacts/notes.md'),
  },
  {
    name: 'a save by a child',
    expected: 'pass',
    run: (w) => save(w, 'free.md', { agent_id: 'a-child', agent_type: 'Explore' }),
  },
  {
    name: 'an Agent call of another role',
    expected: 'pass',
    run: (w) =>
      decision(
        w.session({
          hook_event_name: 'PreToolUse',
          session_id: randomUUID(),
          cwd: w.root,
          tool_name: 'Agent',
          tool_input: { subagent_type: 'Explore', prompt: 'x' },
        }),
      ),
  },
  {
    name: 'a registration',
    expected: false,
    run: (w) => {
      w.task = w.register();
      return w.task.dispatchAuthorized;
    },
  },
  {
    name: 'an Agent call of a registered task',
    hooks: [`${SETTINGS} PreToolUse Agent|SendMessage --hook`],
    expected: 'pass',
    run: (w) => decision(w.session(w.task.call)),
  },
  {
    name: 'the launch of a background child',
    hooks: [`${SETTINGS} PostToolUse Agent --hook`],
    before: (w) => (w.run = w.child(w.task, 'live-child')),
    expected: true,
    run: (w) => {
      w.session(w.run.launch);
      return existsSync(join(w.task.evidenceDirectory, 'launch.json'));
    },
  },
  {
    name: 'a search of a read role inside its read paths',
    hooks: READ_ROLES.map(
      (role) => `.claude/agents/${role}.md PreToolUse Grep|Glob --hook --review-read`,
    ),
    expected: 'pass',
    run: (w) => search(w, 'sample.txt'),
  },
  {
    name: 'a search of a read role outside its read paths',
    expected: 'deny',
    run: (w) => search(w, '.claude'),
  },
  {
    name: 'a search of a read role child without a task',
    before: (w) => w.stranger('stranger', 'a child without a task marker'),
    expected: 'pass',
    run: (w) => search(w, '.claude', { agent_id: 'stranger' }),
  },
  {
    name: 'a message to a session with Korean letters in its name',
    expected: 'pass',
    run: (w) => message(w, '조율-세션'),
  },
  {
    name: 'a message to a session with an ASCII name',
    expected: 'pass',
    run: (w) => message(w, 'other-session'),
  },
  {
    name: 'a message to an ordinary child',
    expected: 'pass',
    run: (w) => message(w, 'stranger'),
  },
  {
    name: 'a message to a running registered child',
    expected: 'deny',
    run: (w) => message(w, 'live-child'),
  },
  {
    name: 'the stop of a registered child',
    hooks: [`${SETTINGS} SubagentStop knu_.* --hook`],
    expected: true,
    run: (w) => {
      w.session(w.run.stop);
      return existsSync(join(w.task.evidenceDirectory, 'completion.json'));
    },
  },
  {
    name: 'a message to an ended registered child',
    expected: 'deny',
    run: (w) => message(w, 'live-child'),
  },
  {
    name: 'the stop of a child without a task marker',
    expected: true,
    run: (w) => {
      const path = w.run.stop.agent_transcript_path.replace('live-child', 'stranger');
      w.session({ ...w.run.stop, agent_id: 'stranger', agent_transcript_path: path });
      return existsSync(
        join(w.registry, 'pending-stops', `${w.run.stop.session_id}-stranger.json`),
      );
    },
  },
  {
    name: 'the stop of a child without a transcript',
    expected: true,
    run: (w) => {
      const path = w.run.stop.agent_transcript_path.replace('live-child', 'gone');
      w.session({ ...w.run.stop, agent_id: 'gone', agent_transcript_path: path });
      return existsSync(join(w.registry, 'pending-stops', `${w.run.stop.session_id}-gone.json`));
    },
  },
  {
    name: 'the launch of a child that stopped before it',
    before: (w) => {
      w.early = w.register();
      w.session(w.early.call);
      w.earlyRun = w.child(w.early, 'early-child');
      w.session(w.earlyRun.stop);
    },
    expected: true,
    run: (w) => {
      w.session(w.earlyRun.launch);
      return existsSync(join(w.early.evidenceDirectory, 'completion.json'));
    },
  },
  {
    name: 'the settlement of an ended task',
    expected: [],
    run: (w) =>
      settleClaudeNativeTask(w.task.taskId, undefined, { root: w.root }).observationErrors,
  },
  {
    name: 'the completion of a task without a linked reviewer',
    expected: true,
    run: (w) => {
      const path = join(w.task.evidenceDirectory, 'completion.json');
      const { responseDigest } = JSON.parse(readFileSync(path, 'utf8'));
      return settleClaudeNativeTask(
        w.task.taskId,
        {
          responseDigest,
          acceptance: [
            { criterion: 'oracle returned', passed: true, evidenceRef: 'fixture:lead-check' },
          ],
          checks: ['compared the response with the source'],
        },
        { root: w.root },
      ).valid;
    },
  },
  {
    name: 'an Agent call the auto classifier denied',
    hooks: [`${SETTINGS} PermissionDenied Agent --hook`],
    before: (w) => {
      w.denied = w.register();
      w.session(w.denied.call);
    },
    expected: true,
    run: (w) => {
      w.session({ ...w.denied.call, hook_event_name: 'PermissionDenied', reason: 'x' });
      return existsSync(join(w.denied.evidenceDirectory, 'attempt-denials.jsonl'));
    },
  },
  {
    name: 'a failed Agent call',
    hooks: [`${SETTINGS} PostToolUseFailure Agent --hook`],
    expected: true,
    run: (w) => {
      w.session({ ...w.denied.call, hook_event_name: 'PostToolUseFailure' });
      return existsSync(join(w.denied.evidenceDirectory, 'completion.json'));
    },
  },
  {
    name: 'the release of a registration never called',
    before: (w) => (w.spare = w.register()),
    expected: true,
    run: (w) => {
      releaseClaudeNativeTask(w.spare.taskId, { root: w.root, notDispatched: true });
      return existsSync(join(w.spare.evidenceDirectory, 'observation-error.json'));
    },
  },
  {
    name: 'the open packet check',
    expected: [1, true, 0],
    run: (w) => {
      const { summary } = checkOpenPackets({ root: w.root, paths: ['bound.md'] });
      return [summary.open, summary.blocking, summary.unreadableTasks];
    },
  },
  {
    name: 'the completion of a task with a linked reviewer',
    before: (w) => (w.reviewed = reviewedTask(w)),
    expected: [],
    run: (w) => w.reviewed.complete().errors,
  },
];
// A read task that ended and its reviewer, settled with a PASS. `complete` is the completion that names the reviewer.
function reviewedTask({ root, session }) {
  const sessionId = randomUUID();
  const facts = (...keys) =>
    keys.map((key) => ({ key, sourceRef: 'plan:fixture', confidence: 'high' }));
  const run = (prepared, toolUseId, response) => {
    const { invocation, registerInput } = prepared;
    const model = registerInput.expectedResolvedModel;
    const agentId = `${toolUseId}-child`;
    const call = {
      hook_event_name: 'PreToolUse',
      session_id: sessionId,
      cwd: root,
      permission_mode: 'auto',
      tool_name: 'Agent',
      tool_use_id: toolUseId,
      tool_input: invocation,
    };
    assert.deepEqual(session(call), {});
    session({
      ...call,
      hook_event_name: 'PostToolUse',
      transcript_path: writeChildTranscript(root, {
        sessionId,
        agentId,
        prompt: invocation.prompt,
        model,
        effort: ROLE_EFFORT[invocation.subagent_type],
      }),
      tool_response: {
        status: 'completed',
        agentId,
        resolvedModel: model,
        content: [{ type: 'text', text: response }],
      },
    });
  };
  const complete = (prepared, criterion, extra = {}) => {
    const path = join(prepared.evidenceDirectory, 'completion.json');
    const { responseDigest } = JSON.parse(readFileSync(path, 'utf8'));
    const judgment = {
      responseDigest,
      acceptance: [{ criterion, passed: true, evidenceRef: 'fixture:lead-check' }],
      checks: ['compared the response with the source'],
      ...extra,
    };
    return settleClaudeNativeTask(prepared.taskId, judgment, { root });
  };
  const subject = prepareClaudeNativeTask(
    {
      sessionId,
      request: 'sample.txt 내용을 분석해줘.',
      role: 'knu_explorer',
      profileId: 'bounded-standard',
      selectionBasisRef: 'plan:fixture/read',
      expectedResolvedModel: 'claude-sonnet-5-5',
      kind: 'read',
      impactRisk: 'medium',
      complexity: 'bounded',
      uncertainty: 'resolved',
      childValue: 'independent-read',
      owner: 'builder',
      readScope: ['sample.txt'],
      writeScope: [],
      acceptance: ['sample.txt analyzed'],
      reviewDisposition: { required: true, reason: 'a repository read requires independent QA' },
      facts: facts('source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'),
      prompt: 'Analyze sample.txt only.',
    },
    { root },
  );
  run(subject, 'read-call', 'sample.txt holds the oracle.');
  const { snapshotDigest } = buildClaudeNativeReview({ subjectTaskId: subject.taskId }, { root });
  const review = buildClaudeNativeReview(
    {
      subjectTaskId: subject.taskId,
      runnerEvidence: {
        runner: 'parent',
        records: [
          {
            command: 'node --test sample.test.mjs',
            exit: 0,
            environment: 'repository root',
            observedResult: '1/1 pass',
            outputPaths: ['.artifacts/runner.log'],
            sourceDigest: snapshotDigest,
          },
        ],
      },
      selectionBasisRef: 'plan:fixture/review',
      reviewerModel: 'claude-opus-4-6',
      reviewRound: 1,
    },
    { root },
  );
  const reviewer = prepareClaudeNativeTask(review.reviewerSpec, { root });
  const result = structuredClone(review.resultTemplate);
  Object.assign(result, { verdict: 'PASS', confidence: 'high' });
  for (const entry of result.acceptanceCoverage)
    Object.assign(entry, {
      sourceRefs: ['sample.txt'],
      evidenceRefs: ['runner:node --test'],
      gap: null,
    });
  run(reviewer, 'review-call', JSON.stringify(result));
  const { acceptance } = JSON.parse(
    readFileSync(join(reviewer.evidenceDirectory, 'task.json'), 'utf8'),
  ).record.input.directAssignment;
  const judged = complete(reviewer, acceptance[0]);
  assert.deepEqual(judged.errors, [], 'the reviewer is settled');
  return {
    complete: () => complete(subject, 'sample.txt analyzed', { reviewerTaskId: reviewer.taskId }),
  };
}
function search(w, path, extra = {}) {
  return decision(
    guardClaudeReviewRead(
      {
        hook_event_name: 'PreToolUse',
        session_id: w.run.stop.session_id,
        transcript_path: w.run.stop.transcript_path,
        cwd: w.root,
        agent_id: 'live-child',
        agent_type: w.run.stop.agent_type,
        tool_name: 'Grep',
        tool_input: { pattern: 'x', path },
        ...extra,
      },
      { root: w.root },
    ),
  );
}
function message(w, to) {
  return decision(
    w.session({
      hook_event_name: 'PreToolUse',
      session_id: w.run.stop.session_id,
      transcript_path: w.run.stop.transcript_path,
      cwd: w.root,
      tool_name: 'SendMessage',
      tool_input: { to, message: 'hello' },
    }),
  );
}

// The reads of every case beside `past` sets of finished work, by case name.
function readsBeside(t, past) {
  const w = workspace(t, past);
  w.stranger = (agentId, prompt) =>
    writeFileSync(
      w.run.stop.agent_transcript_path.replace('live-child', agentId),
      `${JSON.stringify({ type: 'user', message: { content: prompt } })}\n`,
    );
  const found = {};
  for (const { name, before, run, expected } of CASES) {
    before?.(w);
    const { result, reads: opened } = counted(() => run(w));
    assert.deepEqual(result, expected, `${name} beside ${past} sets of finished work`);
    found[name] = opened.length;
  }
  return { w, found };
}

test('a hook, a registration and a settlement read as many state files beside ten sets of finished work as beside one (R11-1)', (t) => {
  const one = readsBeside(t, 1);
  const ten = readsBeside(t, 10);
  assert.deepEqual(ten.found, one.found);
  // The count sees the records: the open review costs its manifest and its record, and without the index a save reads the
  // finished work again.
  const bound = 'a save of the path an open review binds';
  assert.equal(one.found[bound], 2);
  // A child's save and a message to a name no child can have are judged without a record.
  assert.equal(one.found['a save by a child'], 0);
  assert.equal(one.found['a message to a session with Korean letters in its name'], 0);
  const unnamed = [one, ten].map(({ w }) => {
    rmSync(join(w.registry, 'review-tasks'), { recursive: true });
    return counted(() => save(w, 'bound.md')).reads.length;
  });
  assert.ok(unnamed[1] > unnamed[0] && unnamed[0] > one.found[bound], unnamed.join());
});

// The names an earlier version of the index left say nothing of the subject of a task: a save does not need it.
test('a save reads as many state files beside ten sets of finished work without a subject name as beside one (R10-10)', (t) => {
  const beside = (past) => {
    const w = workspace(t, past);
    const index = join(w.registry, 'review-tasks');
    const subjects = readdirSync(index, { recursive: true }).filter((name) =>
      name.includes('.subject.'),
    );
    assert.ok(subjects.length > past, 'the registration left subject names');
    for (const name of subjects) rmSync(join(index, name));
    const { result, reads: opened } = counted(() => save(w, 'bound.md'));
    assert.equal(result, 'ask');
    return opened.length;
  };
  assert.deepEqual([beside(1), beside(10)], [2, 2]);
});

// The meta files read are those of the children no result names, not of the ones that ended (OSS-RL 3.11 goal 2).
test('an Agent call taken again after a refusal reads as many state files beside ten ended children as beside one (R10-2)', (t) => {
  const beside = (ended) => {
    const w = workspace(t, 0);
    const { call } = w.register();
    const transcript = join(w.root, '.artifacts/transcripts', `${call.session_id}.jsonl`);
    const children = join(transcript.slice(0, -'.jsonl'.length), 'subagents');
    mkdirSync(children, { recursive: true });
    const event = { ...call, transcript_path: transcript };
    assert.deepEqual(w.session(event), {});
    const rows = (id, prompt, result, extra) => [
      {
        type: 'assistant',
        message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { prompt } }] },
      },
      {
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: id, ...result }] },
        ...extra,
      },
    ];
    const child = (agentId, toolUseId) => {
      writeFileSync(join(children, `agent-${agentId}.jsonl`), '{}\n');
      writeFileSync(
        join(children, `agent-${agentId}.meta.json`),
        JSON.stringify({ agentType: 'knu_explorer', toolUseId }),
      );
    };
    const all = Array.from({ length: ended }, (_, n) => {
      child(`ended-${n}`, `call-${n}`);
      return rows(
        `call-${n}`,
        'another prompt',
        { content: 'done' },
        { toolUseResult: { status: 'completed', agentId: `ended-${n}` } },
      );
    });
    // One child runs, so no result names it.
    child('running', 'call-running');
    all.push(
      rows(call.tool_use_id, call.tool_input.prompt, {
        is_error: true,
        content: 'Permission denied',
      }),
    );
    writeFileSync(
      transcript,
      all
        .flat()
        .map((row) => `${JSON.stringify(row)}\n`)
        .join(''),
    );
    const { result, reads: opened } = counted(() =>
      w.session({ ...event, tool_use_id: 'taken-again' }),
    );
    assert.deepEqual(result, {}, `the call is taken again beside ${ended} ended children`);
    return {
      all: opened.length,
      metas: opened.filter((path) => path.endsWith('.meta.json')).map((path) => basename(path)),
    };
  };
  const one = beside(1);
  assert.deepEqual(one.metas, ['agent-running.meta.json']);
  assert.deepEqual(beside(10), one);
});

const SENSOR_CASES = [
  {
    name: 'the sensors after an edit',
    hooks: [`${SETTINGS} PostToolUse Edit|Write --hook --sensor`],
    run: (r) => claudeSensorHook(sensorEvent(r, 'PostToolUse'), { root: r.root, env: {} }),
  },
  {
    name: 'the sensors at the end of a turn',
    hooks: [`${SETTINGS} Stop * --hook --sensor`],
    run: (r) => claudeSensorHook(sensorEvent(r, 'Stop'), { root: r.root, env: {} }),
  },
  {
    // The rest of the SessionStart entry: it records the state of the working tree after the session check.
    name: 'the sensor baseline at the session start',
    run: (r) =>
      recordParentBaseline({ root: r.root, sessionId: randomUUID(), host: 'claude', env: {} }),
  },
];
const sensorEvent = (r, event) => ({
  hook_event_name: event,
  session_id: SENSOR_SESSION,
  cwd: r.root,
  ...(event === 'Stop'
    ? { stop_hook_active: false }
    : { tool_name: 'Edit', tool_input: { file_path: join(r.root, r.files.doc) } }),
});

test('the sensors read as many state files beside ten finished sessions as beside one (R11-1)', (t) => {
  const beside = (past) => {
    const r = sensorRepo(t, { workspaces: EDIT_SENSOR_WORKSPACES });
    r.write(r.files.doc, `# notes ${UNFORMATTED}\n`);
    recordParentBaseline({ root: r.root, sessionId: SENSOR_SESSION, host: 'claude', env: {} });
    for (const { run } of SENSOR_CASES) run(r);
    const dir = join(r.root, STATE, 'edit-sensors');
    const own = readdirSync(dir).filter((name) => name.startsWith(SENSOR_SESSION));
    assert.equal(own.length, 3, own.join());
    for (let session = 0; session < past; session += 1) {
      const other = randomUUID();
      for (const name of own)
        writeFileSync(
          join(dir, name.replace(SENSOR_SESSION, other)),
          readFileSync(join(dir, name), 'utf8').replaceAll(SENSOR_SESSION, other),
        );
    }
    return Object.fromEntries(
      SENSOR_CASES.map(({ name, run }) => [name, counted(() => run(r)).reads.length]),
    );
  };
  const one = beside(1);
  assert.ok(one['the sensors at the end of a turn'] > 0, 'the count sees the sensor records');
  assert.deepEqual(beside(10), one);
});

// ---- The hook entries and the callers of the statistics. ----
// The files are listed, not asked of Git: a test of this suite reads only what its project names as inputs
// (scripts/ci/agents/project.json), which leaves out the package.json of the workspaces.
const filesUnder = (...directories) =>
  directories
    .filter((directory) => existsSync(join(repo, directory)))
    .flatMap((directory) =>
      readdirSync(join(repo, directory), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(repo, join(entry.parentPath, entry.name))),
    )
    .sort();
// The definitions of a host whose heads can hold hooks.
const definitions = (host) =>
  filesUnder(`${host}/agents`, `${host}/commands`, `${host}/skills`).filter((path) =>
    path.endsWith('.md'),
  );
const text = (path) => readFileSync(join(repo, path), 'utf8');
const head = (path) => /^---\n(.*?)\n---\n/su.exec(text(path))?.[1] ?? '';
const unquoted = (value) => value.trim().replace(/^(['"])(.*)\1$/u, '$2');
// What the entry point is asked for: the arguments after its name, or the whole command of another program.
const asked = (command) => /claude:native-session (--hook.*)$/u.exec(command)?.[1] ?? command;

// `<file> <event> <matcher> <arguments>` for each hook command of the settings and of the role and skill heads.
function hookEntries() {
  const entries = [];
  const { hooks } = JSON.parse(text(SETTINGS));
  for (const [event, groups] of Object.entries(hooks))
    for (const { matcher = '*', hooks: commands } of groups)
      for (const { command } of commands)
        entries.push(`${SETTINGS} ${event} ${matcher} ${asked(command)}`);
  for (const path of definitions('.claude')) {
    const block = /^hooks:(.*(?:\n[ -].*)*)/mu.exec(head(path))?.[1];
    if (block === undefined) continue;
    let event;
    let matcher;
    const found = [];
    for (const line of block.split('\n')) {
      const [, named] = /^ {2}(\w+):\s*$/u.exec(line) ?? [];
      if (named) event = named;
      // Each list item two levels in is one matcher group.
      if (/^ {4}- /u.test(line)) matcher = '*';
      const [, matched] = /^\s+(?:- )?matcher:(.+)$/u.exec(line) ?? [];
      if (matched) matcher = unquoted(matched);
      const [, command] = /^\s+(?:- )?command:(.+)$/u.exec(line) ?? [];
      if (command) found.push(`${path} ${event} ${matcher} ${asked(unquoted(command))}`);
    }
    assert.ok(
      found.length > 0,
      `${path}: the hooks of its head are not read; write them as a block`,
    );
    entries.push(...found);
  }
  return entries.sort();
}

test('every Claude hook entry has a read cost case, and every case names an entry that is there (R11-1)', () => {
  assert.deepEqual(
    [...CASES, ...SENSOR_CASES].flatMap(({ hooks = [] }) => hooks).sort(),
    hookEntries(),
    'add a case for a new hook entry: what it reads must not grow with finished work',
  );
});

// The ledger sources and the sensor summary read every finished record. A person asks for them; nothing calls them.
test('nothing that runs by itself calls the statistics over finished records (R11-5)', () => {
  const statistics =
    /(?:claude|codex):review-ledger-source|review-ledger-source\.mjs|edit-sensors\b[^\n]*--summary/u;
  const callers = {
    ...Object.fromEntries(
      [
        SETTINGS,
        '.codex/hooks.json',
        ...filesUnder('.codex/hooks', '.codex/agents', '.github/workflows', '.github/actions'),
        // Husky keeps its own shell files in `_`.
        ...filesUnder('.husky').filter((path) => !path.startsWith('.husky/_/')),
      ].map((path) => [path, text(path)]),
    ),
    ...Object.fromEntries(
      [...definitions('.claude'), ...definitions('.agents')].map((path) => [path, head(path)]),
    ),
    'package.json': JSON.stringify(JSON.parse(text('package.json')).scripts, null, 1),
  };
  for (const path of [
    SETTINGS,
    '.codex/hooks.json',
    '.codex/hooks/knu-subagent-hooks.mjs',
    '.husky/pre-commit',
    '.github/workflows/ci.yml',
    '.claude/agents/knu_reviewer.md',
    '.agents/skills/knu-review/SKILL.md',
    'package.json',
  ])
    assert.ok(callers[path], `${path} is read`);
  assert.deepEqual(
    Object.keys(callers).filter((path) => statistics.test(callers[path])),
    [],
  );
});
