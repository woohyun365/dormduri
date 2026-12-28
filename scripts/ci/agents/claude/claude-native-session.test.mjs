import assert from 'node:assert/strict';
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  readdirSync,
  renameSync,
  rmSync,
  realpathSync,
  truncateSync,
  existsSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  ROLE_EFFORT,
  fixture,
  writeChildTranscript,
  writeRole,
} from './fixtures/claude-native-session-fixture.mjs';
import {
  SESSION as SENSOR_SESSION,
  TYPE_ERROR,
  UNFORMATTED,
  sensorRepo,
  stubCommand,
} from '../common/fixtures/edit-sensors-repo.mjs';
import {
  registerClaudeNativeTask,
  handleClaudeNativeSessionEvent,
  completeClaudeNativeTask,
  observeClaudeNativeTask,
  releaseClaudeNativeTask,
  writeClaudeNativeSubjectResponse,
  claudeNativeSnapshotDigest,
  claudeReviewInputs,
  REVIEW_INPUTS_LINE,
} from '../../../agents/claude/native-session.mjs';
import { CHILD_TRANSCRIPT_BYTE_LIMIT } from '../../../agents/claude/native-session-evidence.mjs';
import {
  prepareClaudeNativeTask,
  settleClaudeNativeTask,
  writeClaudeReviewPacket,
} from '../../../agents/claude/native-task-helper.mjs';
import * as policy from '../../../agents/claude/model-policy.mjs';
import { buildTaskEnvelope } from '../../../agents/common/intake-policy.mjs';
import { PLAN_ROOT } from '../../../agents/common/plan-store.mjs';
// New exports are read through the namespace, so a missing one fails its own test and not the file.
import * as sessionModule from '../../../agents/claude/native-session.mjs';

// `adjust(f)` changes the fixture before registration.
function setup(t, adjust) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  adjust?.(f);
  const sessionId = randomUUID();
  const registered = registerClaudeNativeTask({ ...f.options, workflowInput: f.input, sessionId });
  const event = {
    hook_event_name: 'PreToolUse',
    session_id: sessionId,
    cwd: f.root,
    permission_mode: 'auto',
    tool_name: 'Agent',
    tool_use_id: 'tool-1',
    tool_input: registered.invocation,
  };
  return { ...f, registered, event };
}
function handle(f, event = f.event) {
  return handleClaudeNativeSessionEvent(event, { root: f.root });
}
// A foreground completion: the finished child's transcript sits beside the parent transcript the
// PostToolUse event names, with the role's effort on each assistant row unless a case overrides it.
// Each registered task gets its own child id, so two children never share a transcript path.
const agentIdOf = (f) => `child-${f.registered.taskId.slice(0, 8)}`;
function finish(f, patch = {}, child = {}) {
  const agentId = patch.agentId ?? agentIdOf(f);
  const completed = (patch.status ?? 'completed') === 'completed';
  const transcriptPath =
    completed && /^[a-zA-Z0-9_-]{1,80}$/u.test(agentId) && child.write !== false
      ? writeChildTranscript(f.root, {
          sessionId: f.event.session_id,
          agentId,
          prompt: f.registered.invocation.prompt,
          model: f.options.expectedResolvedModel,
          effort: ROLE_EFFORT[f.registered.invocation.subagent_type],
          ...child,
        })
      : join(realpathSync(f.root), '.artifacts/transcripts', `${f.event.session_id}.jsonl`);
  return handle(f, {
    ...f.event,
    hook_event_name: 'PostToolUse',
    transcript_path: transcriptPath,
    tool_response: {
      status: 'completed',
      agentId,
      resolvedModel: f.options.expectedResolvedModel,
      content: [{ type: 'text', text: 'oracle' }],
      ...patch,
    },
  });
}

test('auto hook validates selected model but returns no allow: classifier retains ownership', (t) => {
  const f = setup(t);
  assert.deepEqual(handle(f), {});
  assert.equal(f.registered.invocation.model, 'haiku');
  assert.equal(Object.hasOwn(f.registered.invocation, 'run_in_background'), false);
  assert.equal(f.registered.workflow.native.requestStatus, 'eligible');
  assert.equal(f.registered.workflow.dispatchAuthorized, false);
  assert.equal(f.registered.workflow.runtimeQualified, false);
  assert.match(f.registered.invocation.prompt, /KNU_NATIVE_TASK/);
});
for (const [name, mutate] of [
  ['missing model', (e) => delete e.tool_input.model],
  ['wrong model', (e) => (e.tool_input.model = 'opus')],
  ['foreign session', (e) => (e.session_id = randomUUID())],
  ['permission drift', (e) => (e.permission_mode = 'bypassPermissions')],
  ['foreign role', (e) => (e.tool_input.subagent_type = 'knu_reviewer')],
  ['unregistered', (e) => (e.tool_input.prompt = 'no registration')],
  ['background', (e) => (e.tool_input.run_in_background = true)],
  ['missing tool id', (e) => delete e.tool_use_id],
  ['prompt drift', (e) => (e.tool_input.prompt = 'changed\n' + e.tool_input.prompt)],
])
  test(`auto rejects ${name}`, (t) => {
    const f = setup(t);
    mutate(f.event);
    assert.equal(handle(f).hookSpecificOutput.permissionDecision, 'deny');
  });
// KNU-CFG 14③ goal 11: the foreign session/root refusal names the event cwd and the task root, and both session ids
// when the sessions differ; the call from the task root in its session is admitted as before.
test('the foreign session/root refusal names the cwd, the task root and a differing session (KNU-CFG 14③ goal 11)', (t) => {
  const f = setup(t);
  const root = realpathSync(f.root);
  const sub = join(f.root, 'sub');
  mkdirSync(sub);
  const reasonOf = (event) => handle(f, event).hookSpecificOutput?.permissionDecisionReason;
  const other = randomUUID();
  assert.deepEqual(
    [reasonOf({ ...f.event, cwd: sub }), reasonOf({ ...f.event, session_id: other })],
    [
      `KNU native task: foreign session/root: cwd ${sub} (task root ${root})`,
      `KNU native task: foreign session/root: cwd ${f.root} (task root ${root}), session ${other} (task session ${f.event.session_id})`,
    ],
    'goal 11: a subdirectory cwd and another session',
  );
  assert.deepEqual(handle(f), {}, 'the task root in its session is admitted');
});
test('stale source denied before dispatch without requiring a clean checkout', (t) => {
  const f = setup(t);
  writeFileSync(join(f.root, 'sample.txt'), 'different');
  assert.equal(handle(f).hookSpecificOutput.permissionDecision, 'deny');
});
test('replayed task is denied; an unrelated role remains outside KNU policy', (t) => {
  const f = setup(t);
  assert.deepEqual(handle(f), {});
  assert.equal(handle(f).hookSpecificOutput.permissionDecision, 'deny');
  assert.deepEqual(
    handle(f, {
      ...f.event,
      tool_input: {
        subagent_type: 'example-plugin:planner',
        model: 'opus',
        prompt: 'own policy',
      },
    }),
    {},
  );
});
test('healthy same-run completion is observed but not semantic success', (t) => {
  const f = setup(t);
  handle(f);
  finish(f);
  const status = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
  assert.equal(status.observation.valid, true);
  assert.equal(status.valid, false);
  assert.equal(status.runtimeQualified, false);
});
for (const patch of [
  { resolvedModel: 'claude-opus-4-6' },
  { status: 'async_launched' },
  { modelsUsed: ['claude-opus-4-6'] },
  { agentId: '' },
  { content: [] },
])
  test(`completion rejects ${JSON.stringify(patch)}`, (t) => {
    // Another model refuses the completion of an exact registration only (umbrella D-OSS-20 ④).
    const exactModel = 'resolvedModel' in patch || 'modelsUsed' in patch;
    const f = setup(t, (g) => Object.assign(g.options, { exactModel }));
    handle(f);
    finish(f, patch);
    assert.equal(
      completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root }).observation.valid,
      false,
    );
  });
// A host sentinel in modelsUsed is not a model the child ran on (#1259); a real model must remain. An exact registration
// takes its own model only.
test('completion reads modelsUsed without host sentinels', (t) => {
  for (const [modelsUsed, valid, exactModel = false] of [
    [['<synthetic>', 'EXPECTED'], true],
    [['<synthetic>'], false],
    [['<synthetic>', 'claude-opus-4-6'], true],
    [['<synthetic>', 'EXPECTED'], true, true],
    [['<synthetic>', 'claude-opus-4-6'], false, true],
  ]) {
    const f = setup(t, (g) => Object.assign(g.options, { exactModel }));
    handle(f);
    const used = modelsUsed.map((m) => (m === 'EXPECTED' ? f.options.expectedResolvedModel : m));
    finish(f, { modelsUsed: used });
    assert.equal(
      completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root }).observation.valid,
      valid,
      `${JSON.stringify(used)} exact ${exactModel}`,
    );
  }
});
test('posttool without healthy pretool cannot complete', (t) => {
  const f = setup(t);
  finish(f);
  assert.equal(completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root }).valid, false);
});
test('settings connect real project hooks without overriding auto/Home/plugins/tools', () => {
  const settings = JSON.parse(
    readFileSync(new URL('../../../../.claude/settings.json', import.meta.url)),
  );
  // No project permission rules: an Agent(<role>) ask rule did not prompt in a fresh ordinary auto session.
  assert.deepEqual(Object.keys(settings), ['hooks']);
  assert.deepEqual(Object.keys(settings.hooks), [
    'SessionStart',
    'PreToolUse',
    'PostToolUse',
    'PostToolUseFailure',
    'PermissionDenied',
    'SubagentStop',
    'Stop',
  ]);
  assert.equal(settings.hooks.PreToolUse[0].matcher, 'Agent|SendMessage');
  // A separate entry keeps the file guard's exit rules apart from the task hook's.
  assert.equal(settings.hooks.PreToolUse.length, 2);
  assert.equal(settings.hooks.PreToolUse[1].matcher, 'Edit|Write|NotebookEdit');
  const hook = 'node "$CLAUDE_PROJECT_DIR/scripts/htyc.mjs" claude:native-session --hook';
  assert.deepEqual(settings.hooks.PreToolUse[0].hooks, [
    { type: 'command', command: hook, timeout: 10 },
  ]);
  assert.deepEqual(settings.hooks.PreToolUse[1].hooks, [
    { type: 'command', command: `${hook} --file-guard`, timeout: 10, onFailure: 'continue' },
  ]);
  // A call from code (Code Mode) whose hook ran out of time is refused, but a save goes on: the settlement compares the
  // inputs of a review again, while a message or an Agent call without its hook would leave a registered child unwatched.
  const goesOn = Object.values(settings.hooks)
    .flatMap((entries) => entries.flatMap(({ hooks }) => hooks))
    .filter((entry) => 'onFailure' in entry);
  assert.deepEqual(goesOn, settings.hooks.PreToolUse[1].hooks);
  assert.equal(settings.hooks.PostToolUse[0].matcher, 'Agent');
  // Edit-time sensors (OSS-REVIEW P5 PR ②) are a separate fail-open entry of the same script, limit + 5 seconds.
  assert.deepEqual(
    settings.hooks.PostToolUse.map(({ matcher }) => matcher),
    ['Agent', 'Edit|Write'],
  );
  assert.deepEqual(settings.hooks.PostToolUse[1].hooks, [
    { type: 'command', command: `${hook} --sensor`, timeout: 13 },
  ]);
  assert.deepEqual(settings.hooks.Stop, [
    { hooks: [{ type: 'command', command: `${hook} --sensor`, timeout: 35 }] },
  ]);
  // KNU-CFG 14③ goal 4: an auto classifier denial of an Agent call leaves a denial record on its attempt.
  assert.deepEqual(settings.hooks.PermissionDenied, [
    { matcher: 'Agent', hooks: [{ type: 'command', command: hook, timeout: 10 }] },
  ]);
  // Every knu_* child is read-only (D-OSS-35), so SubagentStop keeps only the completion record entry.
  assert.deepEqual(settings.hooks.SubagentStop, [
    { matcher: 'knu_.*', hooks: [{ type: 'command', command: hook, timeout: 10 }] },
  ]);
});

function semanticResult(f) {
  const path = join(f.registered.evidenceDirectory, 'completion.json');
  const observed = JSON.parse(readFileSync(path));
  const w = f.registered.workflow,
    lane = w.lanes[0];
  return {
    responseDigest: observed.responseDigest,
    acceptance: [
      { criterion: lane.acceptance[0], passed: true, evidenceRef: 'fixture:independent-oracle' },
    ],
    results: [
      {
        resultId: 'actual-1',
        dispatchId: lane.dispatchId,
        laneId: lane.id,
        owner: lane.owner,
        hostId: 'claude-code',
        adapterIdentity: w.adapterIdentity,
        sourceSnapshot: observed.finalSnapshot,
        status: 'complete',
        checks: ['independent oracle compared'],
        findings: [],
        gaps: [],
        changedPaths: [],
      },
    ],
  };
}
test('same response + independently checked acceptance completes common contract, never grants host authority', (t) => {
  const f = setup(t);
  handle(f);
  finish(f);
  const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
    root: f.root,
  });
  assert.equal(checked.valid, true, JSON.stringify(checked.errors));
  assert.equal(checked.dispatchAuthorized, false);
  assert.equal(checked.runtimeQualified, false);
});
test('foreign digest, missing criterion, partial result or later source changes cannot complete', (t) => {
  const f = setup(t);
  handle(f);
  finish(f);
  const input = semanticResult(f);
  assert.equal(completeClaudeNativeTask(f.registered.taskId, input, { root: f.root }).valid, true);
  for (const update of [
    { responseDigest: 'wrong' },
    { acceptance: [] },
    { results: [{ ...input.results[0], status: 'partial', gaps: ['unfinished'] }] },
  ])
    assert.equal(
      completeClaudeNativeTask(f.registered.taskId, { ...input, ...update }, { root: f.root })
        .valid,
      false,
    );
  writeFileSync(join(f.root, 'sample.txt'), 'late change');
  assert.equal(completeClaudeNativeTask(f.registered.taskId, input, { root: f.root }).valid, false);
});
test('ambient forced model conflict denied without scrubbing the normal environment', (t) => {
  const f = setup(t, (g) => Object.assign(g.options, { exactModel: true }));
  const old = [
    process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE,
    process.env.CLAUDE_CODE_SUBAGENT_MODEL,
  ];
  try {
    process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = '1';
    process.env.CLAUDE_CODE_SUBAGENT_MODEL = 'opus';
    assert.match(handle(f).hookSpecificOutput.permissionDecisionReason, /forced model/);
  } finally {
    for (const [key, value] of [
      ['CLAUDE_CODE_SUBAGENT_MODEL_FORCE', old[0]],
      ['CLAUDE_CODE_SUBAGENT_MODEL', old[1]],
    ]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
// The registry names the retirement for a build task (DA-023) instead of a generic gap, so the reason holds for an
// input that never went through the helper. The former role names go through the same isRetiredClaudeTask(), which
// RED 2 covers at prepare.
test('register refuses a build task with the implementation-retired reason', (t) => {
  const f = fixture(t);
  f.input.nativeRequest.task.kind = 'build';
  assert.throws(
    () =>
      registerClaudeNativeTask({ ...f.options, workflowInput: f.input, sessionId: randomUUID() }),
    /implementation-retired: /u,
  );
});

test('expired registration and task/lane ownership disagreement reject before writing task state', (t) => {
  const f = fixture(t);
  const base = { ...f.options, workflowInput: f.input, sessionId: randomUUID() };
  f.input.nativeRequest.issuedAt = new Date(Date.now() - 120000).toISOString();
  f.input.nativeRequest.expiresAt = new Date(Date.now() - 60000).toISOString();
  assert.throws(() => registerClaudeNativeTask(base), /expired/);
  f.input.nativeRequest.issuedAt = new Date(Date.now() - 1000).toISOString();
  f.input.nativeRequest.expiresAt = new Date(Date.now() + 60000).toISOString();
  f.input.directAssignment.writeOwnership = ['sample.txt'];
  assert.throws(() => registerClaudeNativeTask(base));
});

test('completion receipt cannot be replayed to another task with no pre/post', (t) => {
  const f = setup(t);
  handle(f);
  finish(f);
  const another = registerClaudeNativeTask({
    ...f.options,
    workflowInput: f.input,
    sessionId: f.event.session_id,
  });
  writeFileSync(
    join(another.evidenceDirectory, 'completion.json'),
    readFileSync(join(f.registered.evidenceDirectory, 'completion.json')),
  );
  const g = { ...f, registered: another };
  assert.equal(
    completeClaudeNativeTask(another.taskId, semanticResult(g), { root: f.root }).valid,
    false,
  );
});
test('read-only child actual mutation cannot be hidden with empty reported changedPaths', (t) => {
  const f = setup(t);
  handle(f);
  writeFileSync(join(f.root, 'sample.txt'), 'unauthorized mutation');
  finish(f);
  assert.equal(
    completeClaudeNativeTask(f.registered.taskId, semanticResult(f), { root: f.root }).valid,
    false,
  );
});

test('registration rejects artifact ancestor symlink before writing outside repository', (t) => {
  const f = fixture(t);
  const outside = mkdtempSync(join(tmpdir(), 'native-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  mkdirSync(join(f.root, '.artifacts/state'), { recursive: true });
  symlinkSync(outside, join(f.root, '.artifacts/state/claude-native'));
  assert.throws(
    () =>
      registerClaudeNativeTask({ ...f.options, workflowInput: f.input, sessionId: randomUUID() }),
    /ancestor symlink/,
  );
  assert.deepEqual(readdirSync(outside), []);
});
// A read-only repository read that requires independent review; its owner is the builder a review names.
// `adjust(f)` changes the fixture before its files are added and the task is registered.
function subjectTask(t, adjust) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  writeRole(f.root, 'knu_reviewer', 'Read, Grep, Glob', 'Review only.');
  adjust?.(f);
  execFileSync('git', ['add', '.'], { cwd: f.root });
  delete f.input.currentSnapshot;
  f.input.directAssignment.owner = 'builder';
  f.input.reviewDisposition.required = true;
  f.input.nativeRequest.profileId = 'bounded-standard';
  Object.assign(f.input.nativeRequest.task, {
    kind: 'read',
    impactRisk: 'medium',
    role: 'knu_explorer',
    facts: ['source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'].map(
      (key) => ({ key, sourceRef: 'fixture', confidence: 'high' }),
    ),
  });
  f.options.expectedResolvedModel = 'claude-sonnet-5-5';
  const sessionId = randomUUID();
  const registered = registerClaudeNativeTask({ ...f.options, workflowInput: f.input, sessionId });
  return {
    ...f,
    registered,
    event: {
      hook_event_name: 'PreToolUse',
      session_id: sessionId,
      cwd: f.root,
      permission_mode: 'auto',
      tool_name: 'Agent',
      tool_use_id: 'read-1',
      tool_input: registered.invocation,
    },
  };
}

// The helper names a native review packet review-<reviewId>; the registry finds the reviewer's
// prompt record by that id.
const REVIEW_PACKET_ID = 'review-natrev00-0000beef';
// A settled read-only subject's response is review input: review writes it once beside the task record.
function subjectResponse(subject) {
  return existsSync(join(subject.registered.evidenceDirectory, 'completion.json'))
    ? [writeClaudeNativeSubjectResponse(subject.registered.taskId, { root: subject.root })]
    : [];
}
function reviewPacket(subject, snapshot) {
  const { basePacket } = JSON.parse(
    readFileSync(join(import.meta.dirname, '../common/fixtures/cross-model-handoff-cases.json')),
  );
  return {
    ...structuredClone(basePacket),
    packetId: REVIEW_PACKET_ID,
    objective: subject.registered.workflow.envelope.requestSummary,
    snapshot,
    authority: {
      ...basePacket.authority,
      integrationOwner: 'parent',
      writeOwner: 'builder',
      runnerOwner: 'parent',
      parentClarificationOwner: 'parent',
    },
    boundaries: {
      ...basePacket.boundaries,
      allowedReadPaths: [...subjectResponse(subject), 'sample.txt'],
      permittedOutputPaths: ['.artifacts/state/claude-native'],
    },
    lifecycle: {
      ...basePacket.lifecycle,
      dispatchId: 'native-review-dispatch',
      cancelOwner: 'parent',
      cleanupOwner: 'parent',
    },
    intent: { ...basePacket.intent, direction: 'same-host-independent-review' },
  };
}

function reviewResult(packet, model, verdict = 'PASS') {
  const { baseResult } = JSON.parse(
    readFileSync(join(import.meta.dirname, '../common/fixtures/cross-model-handoff-cases.json')),
  );
  return {
    ...structuredClone(baseResult),
    packetId: packet.packetId,
    dispatchId: packet.lifecycle.dispatchId,
    resultId: 'native-review-result',
    reviewedSnapshot: packet.snapshot,
    identity: {
      requestedModelIntent: packet.intent.modelIntent,
      resolvedModel: model,
      observedModel: model,
    },
    acceptanceCoverage: [
      {
        criterion: 'oracle returned',
        sourceRefs: ['fixture'],
        evidenceRefs: ['fixture:review'],
        gap: null,
      },
    ],
    commandsActuallyRun: [],
    verdict,
    disposition: { owner: 'parent', nextAction: 'Adjudicate the native review.' },
    cleanup: { owner: 'parent', status: 'complete', handoff: 'No cleanup required.' },
    handoff: { integrationOwner: 'parent', requestedWriteOwner: null },
  };
}

const PROMPT_RECORD_DIR = '.artifacts/state/claude-review-packets';
const sha256 = (value) => `sha256:${createHash('sha256').update(value).digest('hex')}`;
function writePromptRecord(root, packet, prompt) {
  const reviewId = /^review-([a-z0-9]{8}-[a-f0-9]{8})$/u.exec(packet?.packetId ?? '')?.[1];
  if (reviewId === undefined) return;
  const path = join(root, PROMPT_RECORD_DIR, `${reviewId}.prompt.json`);
  rmSync(path, { force: true });
  if (prompt === null) return;
  mkdirSync(join(root, PROMPT_RECORD_DIR), { recursive: true });
  writeFileSync(
    path,
    `${JSON.stringify({ schema: 'claude-review-prompt/v1', reviewId, promptDigest: sha256(prompt) })}\n`,
  );
}
function reviewer(t, subject, packet, options = {}) {
  const input = structuredClone(subject.input);
  input.request = 'sample.txt 변경을 독립 검토해줘.';
  input.currentSnapshot = options.currentSnapshot ?? packet.snapshot;
  input.directAssignment = {
    owner: 'reviewer',
    dispatchId: 'native-review-lane',
    acceptance: ['review subject acceptance'],
    writeOwnership: [],
  };
  input.reviewDisposition = { required: false, reason: 'terminal independent native review' };
  input.nativeRequest.profileId = 'complex-critical';
  Object.assign(input.nativeRequest.task, {
    taskId: 'review-task',
    kind: 'review',
    impactRisk: 'medium',
    complexity: 'bounded',
    uncertainty: 'resolved',
    role: 'knu_reviewer',
    allowedTools: ['Read', 'Grep', 'Glob'],
    readScope: options.readScope ?? packet.boundaries.allowedReadPaths,
    writeScope: [],
    writeOwner: null,
    childValue: 'independent-review',
    independent: true,
    facts: [
      'source-bound',
      'bounded-scope',
      'acceptance',
      'oracle',
      'independent-qa',
      'fresh-context',
    ].map((key) => ({ key, sourceRef: 'fixture', confidence: 'high' })),
  });
  // `models` is the version the registration names (`expectedResolvedModel`, `exactModel`).
  const { expectedResolvedModel, exactModel } = options.models ?? {
    expectedResolvedModel: 'claude-opus-4-6',
  };
  const prompt = options.prompt ?? 'Review the frozen subject packet only.';
  const independentReview = {
    subjectTaskId: subject.registered.taskId,
    reviewerId: 'reviewer',
    builderIds: ['builder'],
    packet,
    ...options.independentReview,
  };
  // `review` records the digest of the prompt it built; promptRecord null leaves no record and a
  // string records another prompt.
  writePromptRecord(
    subject.root,
    independentReview.packet,
    options.promptRecord === undefined ? prompt : options.promptRecord,
  );
  const registered = registerClaudeNativeTask({
    workflowInput: input,
    sessionId: options.sessionId ?? subject.event.session_id,
    prompt,
    expectedResolvedModel,
    exactModel,
    independentReview,
  });
  return {
    ...subject,
    input,
    options: { ...subject.options, expectedResolvedModel },
    registered,
    event: {
      ...subject.event,
      session_id: options.sessionId ?? subject.event.session_id,
      tool_use_id: 'review-1',
      tool_input: registered.invocation,
    },
  };
}

test('terminal native reviewer receipt completes its subject without recursive QA', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const subjectObservation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, subjectObservation.finalSnapshot);
  const qa = reviewer(t, subject, packet);
  const result = reviewResult(packet, qa.options.expectedResolvedModel);
  assert.match(qa.registered.invocation.prompt, new RegExp(REVIEW_PACKET_ID, 'u'));
  handle(qa);
  finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
  const qaSemantic = semanticResult(qa);
  qaSemantic.reviewResult = result;
  assert.equal(
    completeClaudeNativeTask(qa.registered.taskId, qaSemantic, { root: qa.root }).valid,
    true,
  );
  const subjectSemantic = semanticResult(subject);
  subjectSemantic.reviewerTaskId = qa.registered.taskId;
  assert.equal(
    completeClaudeNativeTask(subject.registered.taskId, subjectSemantic, { root: subject.root })
      .valid,
    true,
  );
  const rawReviewOnly = structuredClone(subjectSemantic);
  delete rawReviewOnly.reviewerTaskId;
  rawReviewOnly.review = {
    requestDigest: subject.registered.workflow.requestDigest,
    reviewerId: 'reviewer',
    builderIds: ['builder'],
    packet,
    result,
  };
  assert.equal(
    completeClaudeNativeTask(subject.registered.taskId, rawReviewOnly, { root: subject.root })
      .valid,
    false,
  );
  releaseClaudeNativeTask(qa.registered.taskId, { root: qa.root, ended: true });
  assert.equal(
    completeClaudeNativeTask(subject.registered.taskId, subjectSemantic, { root: subject.root })
      .valid,
    false,
  );
});

// register --input reaches the registry without prepare, so the registry itself compares the prompt
// with the digest `review` recorded under the packet's review id.
test('a native reviewer registers only with the prompt its review recorded', (t) => {
  const { subject, packet } = reviewedSubject(t);
  assert.throws(
    () => reviewer(t, subject, packet, { promptRecord: null }),
    /review-prompt-unbound/u,
  );
  assert.throws(
    () => reviewer(t, subject, packet, { promptRecord: 'Review the frozen subject packet only!' }),
    /review-prompt-changed/u,
  );
  // A packet id that names no review has no record to compare with.
  assert.throws(
    () => reviewer(t, subject, { ...packet, packetId: 'native-review-packet' }),
    /review-prompt-unbound/u,
  );
  assert.equal(reviewer(t, subject, packet).registered.invocation.subagent_type, 'knu_reviewer');
});

test('terminal reviewer rejects self, stale packet, missing observation and raw review override', (t) => {
  const missing = subjectTask(t);
  const missingPacket = reviewPacket(missing, missing.registered.workflow.currentSnapshot);
  assert.throws(() => reviewer(t, missing, missingPacket), /completion\.json|observation/);

  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  assert.throws(
    () =>
      reviewer(t, subject, packet, {
        independentReview: { builderIds: ['builder', 'reviewer'] },
      }),
    /independent/,
  );
  const stale = structuredClone(packet);
  stale.snapshot.headSHA = 'f'.repeat(40);
  assert.throws(
    () => reviewer(t, subject, stale, { currentSnapshot: observation.finalSnapshot }),
    /stale/,
  );
  const crossHost = structuredClone(packet);
  crossHost.intent.direction = 'codex-maker-claude-checker';
  assert.throws(() => reviewer(t, subject, crossHost), /same-host/);
  const manual = structuredClone(packet);
  manual.lifecycle.transport = 'manual';
  assert.throws(() => reviewer(t, subject, manual), /native/);

  const qa = reviewer(t, subject, packet);
  const result = reviewResult(packet, 'unknown');
  const subjectSemantic = semanticResult(subject);
  subjectSemantic.reviewerTaskId = qa.registered.taskId;
  assert.equal(
    completeClaudeNativeTask(subject.registered.taskId, subjectSemantic, { root: subject.root })
      .valid,
    false,
  );
  const foreign = structuredClone(subjectSemantic);
  foreign.reviewerTaskId = randomUUID();
  assert.equal(
    completeClaudeNativeTask(subject.registered.taskId, foreign, { root: subject.root }).valid,
    false,
  );
  handle(qa);
  finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
  const qaSemantic = semanticResult(qa);
  qaSemantic.reviewResult = { ...result, verdict: 'FAIL' };
  assert.equal(
    completeClaudeNativeTask(qa.registered.taskId, qaSemantic, { root: qa.root }).valid,
    false,
  );
  qaSemantic.reviewResult = result;
  assert.equal(
    completeClaudeNativeTask(qa.registered.taskId, qaSemantic, { root: qa.root }).valid,
    true,
  );
  finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
  assert.equal(
    completeClaudeNativeTask(subject.registered.taskId, subjectSemantic, { root: subject.root })
      .valid,
    false,
  );
  subjectSemantic.review = {
    requestDigest: subject.registered.workflow.requestDigest,
    reviewerId: 'builder',
  };
  const overridden = completeClaudeNativeTask(subject.registered.taskId, subjectSemantic, {
    root: subject.root,
  });
  assert.equal(overridden.valid, false);
  assert.ok(overridden.errors.includes('native reviewer link cannot override review payload'));
});

test('terminal reviewer records complete FAIL but rejects partial BLOCKED and cannot pass builder', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  const failedQa = reviewer(t, subject, packet);
  const failedResult = reviewResult(packet, 'unknown', 'FAIL');
  handle(failedQa);
  finish(failedQa, { content: [{ type: 'text', text: JSON.stringify(failedResult) }] });
  const failedSemantic = semanticResult(failedQa);
  failedSemantic.reviewResult = failedResult;
  assert.equal(
    completeClaudeNativeTask(failedQa.registered.taskId, failedSemantic, {
      root: failedQa.root,
    }).valid,
    true,
  );
  const subjectSemantic = semanticResult(subject);
  subjectSemantic.reviewerTaskId = failedQa.registered.taskId;
  assert.equal(
    completeClaudeNativeTask(subject.registered.taskId, subjectSemantic, { root: subject.root })
      .valid,
    false,
  );

  const blockedQa = reviewer(t, subject, packet);
  const blockedResult = {
    ...reviewResult(packet, 'unknown'),
    status: 'partial',
    verdict: 'BLOCKED',
    blocker: 'Reviewer did not finish.',
  };
  handle(blockedQa);
  finish(blockedQa, { content: [{ type: 'text', text: JSON.stringify(blockedResult) }] });
  const blockedSemantic = semanticResult(blockedQa);
  blockedSemantic.reviewResult = blockedResult;
  assert.equal(
    completeClaudeNativeTask(blockedQa.registered.taskId, blockedSemantic, {
      root: blockedQa.root,
    }).valid,
    false,
  );
});
test('read-only reviewer cites runner-owned checks as runner commands; unexecuted checks block PASS', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  packet.authority.runnerOwner = 'parent';
  const runnerCommand = (runner) => ({
    runner,
    exit: 0,
    observedResult: 'node --test sample: 1 pass',
    environment: 'node, same reviewed snapshot',
    outputPaths: [],
  });
  const reviewed = (result) => {
    const qa = reviewer(t, subject, packet);
    handle(qa);
    finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
    const semantic = semanticResult(qa);
    semantic.reviewResult = result;
    return completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root });
  };

  const unexecuted = reviewResult(packet, 'unknown');
  unexecuted.notRun = ['node --test sample (runner-owned, not provided)'];
  const pending = reviewed(unexecuted);
  assert.equal(pending.valid, false);
  assert.ok(pending.errors.some((error) => /PASS requires/.test(error)));

  const selfReported = reviewResult(packet, 'unknown');
  selfReported.commandsActuallyRun = [runnerCommand('reviewer')];
  const misattributed = reviewed(selfReported);
  assert.equal(misattributed.valid, false);
  assert.ok(misattributed.errors.some((error) => /commandsActuallyRun\[0\]\.runner/.test(error)));

  const runnerEvidence = reviewResult(packet, 'unknown');
  runnerEvidence.commandsActuallyRun = [runnerCommand('parent')];
  assert.equal(reviewed(runnerEvidence).valid, true);
});
test('a reviewer FAIL receipt cannot be bypassed by linking another reviewer of the same subject', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  const completeReview = (verdict) => {
    const qa = reviewer(t, subject, packet);
    const result = reviewResult(packet, 'unknown', verdict);
    handle(qa);
    finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
    const semantic = semanticResult(qa);
    semantic.reviewResult = result;
    assert.equal(
      completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root }).valid,
      true,
    );
    return qa;
  };
  completeReview('FAIL');
  const passing = completeReview('PASS');
  const subjectSemantic = semanticResult(subject);
  subjectSemantic.reviewerTaskId = passing.registered.taskId;
  const shopped = completeClaudeNativeTask(subject.registered.taskId, subjectSemantic, {
    root: subject.root,
  });
  assert.equal(shopped.valid, false);
  assert.ok(shopped.errors.some((error) => /FAIL review receipt/.test(error)));
});
// #1268: a sibling review delivered but not settled is read as the completion reads its result: the whole text or the
// one fenced block that ends it after prose. A fenced PASS does not block linking another reviewer; a fenced FAIL and a
// response of another shape (two result blocks) still do.
test('a delivered sibling review is read from its closing fenced block when linking another reviewer (#1268)', (t) => {
  const fence = (body) => `\`\`\`json\n${body}\n\`\`\``;
  const linkedWith = (text) => {
    const subject = subjectTask(t);
    handle(subject);
    finish(subject);
    const observation = JSON.parse(
      readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
    );
    const packet = reviewPacket(subject, observation.finalSnapshot);
    const sibling = reviewer(t, subject, packet);
    handle(sibling);
    finish(sibling, { content: [{ type: 'text', text: text(packet) }] });
    const qa = reviewer(t, subject, packet);
    const result = reviewResult(packet, 'unknown');
    handle(qa);
    finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
    const semantic = semanticResult(qa);
    semantic.reviewResult = result;
    assert.equal(
      completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root }).valid,
      true,
    );
    const builder = semanticResult(subject);
    builder.reviewerTaskId = qa.registered.taskId;
    return completeClaudeNativeTask(subject.registered.taskId, builder, { root: subject.root });
  };
  const pass = (packet) => JSON.stringify(reviewResult(packet, 'unknown'));
  const fail = (packet) => JSON.stringify(reviewResult(packet, 'unknown', 'FAIL'));
  const bare = linkedWith(pass);
  assert.equal(bare.valid, true, bare.errors.join(' | '));
  const fenced = linkedWith((packet) => `No blocking findings.\n\n${fence(pass(packet))}`);
  assert.equal(fenced.valid, true, fenced.errors.join(' | '));
  for (const text of [
    (packet) => `No blocking findings.\n\n${fence(fail(packet))}`,
    (packet) => `A\n${fence(fail(packet))}\n${fence(pass(packet))}`,
  ]) {
    const blocked = linkedWith(text);
    assert.equal(blocked.valid, false, text.toString());
    assert.ok(
      blocked.errors.some((error) => /delivered non-PASS review/.test(error)),
      blocked.errors.join(' | '),
    );
  }
});
test('a delivered non-PASS or unsettled review of the subject blocks linking another reviewer', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  const passingReview = () => {
    const qa = reviewer(t, subject, packet);
    const result = reviewResult(packet, 'unknown');
    handle(qa);
    finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
    const semantic = semanticResult(qa);
    semantic.reviewResult = result;
    assert.equal(
      completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root }).valid,
      true,
    );
    return qa;
  };
  const builderLinkedTo = (qa) => {
    const semantic = semanticResult(subject);
    semantic.reviewerTaskId = qa.registered.taskId;
    return completeClaudeNativeTask(subject.registered.taskId, semantic, { root: subject.root });
  };

  const unsettled = reviewer(t, subject, packet);
  handle(unsettled);
  const pending = builderLinkedTo(passingReview());
  assert.equal(pending.valid, false);
  assert.ok(pending.errors.some((error) => /unsettled or released review attempt/.test(error)));

  finish(unsettled, {
    content: [{ type: 'text', text: JSON.stringify(reviewResult(packet, 'unknown', 'FAIL')) }],
  });
  const delivered = builderLinkedTo(passingReview());
  assert.equal(delivered.valid, false);
  assert.ok(delivered.errors.some((error) => /delivered non-PASS review/.test(error)));

  const empty = join(subject.root, '.artifacts/state/claude-native', randomUUID());
  mkdirSync(empty);
  const malformed = builderLinkedTo(passingReview());
  assert.equal(malformed.valid, false);
  assert.ok(malformed.errors.some((error) => /unreadable native task/.test(error)));

  // The hooks skip a task copied from another checkout; linked-review settlement still refuses one
  // that names this subject.
  rmSync(empty, { recursive: true });
  plantForeignTask(subject.root, subject.registered.taskId);
  const foreign = builderLinkedTo(passingReview());
  assert.equal(foreign.valid, false);
  assert.ok(foreign.errors.some((error) => /unreadable native task/.test(error)));
});
test('a task copied from another checkout blocks a linked builder only when it may be its review', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  const qa = reviewer(t, subject, packet);
  const result = reviewResult(packet, 'unknown');
  handle(qa);
  finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
  const semantic = semanticResult(qa);
  semantic.reviewResult = result;
  assert.equal(
    completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root }).valid,
    true,
  );
  const base = join(realpathSync(subject.root), '.artifacts/state/claude-native');
  const linkBuilder = () => {
    const builder = semanticResult(subject);
    builder.reviewerTaskId = qa.registered.taskId;
    return completeClaudeNativeTask(subject.registered.taskId, builder, { root: subject.root });
  };
  const refusedFor = (id) => {
    const outcome = linkBuilder();
    assert.equal(outcome.valid, false);
    assert.deepEqual(outcome.errors, [`unreadable native task: ${id}`]);
  };

  const naming = plantForeignTask(subject.root, subject.registered.taskId);
  refusedFor(naming);
  rmSync(join(base, naming), { recursive: true });

  const elsewhere = mkdtempSync(join(tmpdir(), 'knu-foreign-'));
  t.after(() => rmSync(elsewhere, { recursive: true, force: true }));
  const real = plantForeignTask(elsewhere);
  const linked = randomUUID();
  symlinkSync(
    join(realpathSync(elsewhere), '.artifacts/state/claude-native', real),
    join(base, linked),
  );
  refusedFor(linked);
  rmSync(join(base, linked));

  // A record of this checkout that fails its digest is damaged, not copied.
  const tampered = plantForeignTask(subject.root);
  const tamperedPath = join(base, tampered, 'task.json');
  const copy = JSON.parse(readFileSync(tamperedPath));
  copy.record.root = realpathSync(subject.root);
  writeFileSync(tamperedPath, JSON.stringify(copy));
  refusedFor(tampered);
  rmSync(join(base, tampered), { recursive: true });

  for (const text of [
    '{"record":',
    '{"record":{"version":1}}',
    '{"record":{"root":""}}',
    '{"record":{"root":"moved/checkout"}}',
  ]) {
    const garbled = randomUUID();
    mkdirSync(join(base, garbled));
    writeFileSync(join(base, garbled, 'task.json'), text);
    refusedFor(garbled);
    rmSync(join(base, garbled), { recursive: true });
  }

  plantForeignTask(subject.root);
  plantForeignTask(subject.root, randomUUID());
  const unrelated = linkBuilder();
  assert.deepEqual(
    { valid: unrelated.valid, errors: unrelated.errors },
    { valid: true, errors: [] },
  );
});
// What the completion of a reviewed task decides does not change with the review index (OSS-RL 3.11 goal 11): it passes
// over a record only while the name a registration left stands for it.
function plantReviewOf(qa, subjectTaskId, taskId = randomUUID()) {
  const { record, invocation } = JSON.parse(
    readFileSync(join(qa.registered.evidenceDirectory, 'task.json')),
  );
  Object.assign(record, { taskId });
  record.independentReview.subjectTaskId = subjectTaskId;
  invocation.prompt = `${record.prompt}\n\nKNU_NATIVE_TASK:${taskId}:${sha256(JSON.stringify(record))}`;
  const dir = join(dirname(qa.registered.evidenceDirectory), taskId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'task.json'), JSON.stringify({ record, invocation }));
  return { taskId, dir, path: join(dir, 'task.json') };
}
for (const [state, change] of [
  ['the names a registration left', () => {}],
  [
    'an index without subject names',
    (directory) =>
      readdirSync(directory)
        .filter((name) => name.includes('.subject.'))
        .forEach((name) => rmSync(join(directory, name))),
  ],
  ['no index', (directory) => rmSync(directory, { recursive: true })],
])
  for (const [name, damage, refused] of [
    ['a review of another task', () => {}, () => []],
    [
      'a record broken since',
      ({ path }) => writeFileSync(path, '{'),
      ({ taskId }) => [`unreadable native task: ${taskId}`],
    ],
    [
      'a record that is a link now',
      ({ path, dir }) => {
        renameSync(path, join(dir, 'moved.json'));
        symlinkSync('moved.json', path);
      },
      ({ taskId }) => [`unreadable native task: ${taskId}`],
    ],
    [
      'a task directory that is a link now',
      ({ dir, taskId }, root) => {
        renameSync(dir, join(root, '.artifacts', taskId));
        symlinkSync(join(root, '.artifacts', taskId), dir);
      },
      ({ taskId }) => [`unreadable native task: ${taskId}`],
    ],
    [
      'a record that reviews this task now',
      ({ taskId, dir }, root, qa, subject) => {
        plantReviewOf(qa, subject.registered.taskId, taskId);
        copyFileSync(
          join(qa.registered.evidenceDirectory, 'attempt.json'),
          join(dir, 'attempt.json'),
        );
      },
      ({ taskId }) => [`subject has an unsettled or released review attempt: ${taskId}`],
    ],
  ])
    test(`a linked builder beside ${name} is judged the same with ${state} (R10-10)`, (t) => {
      const { subject, packet, builderLinkedTo } = reviewedSubject(t);
      const qa = completedReview(t, subject, packet);
      const root = realpathSync(subject.root);
      const elsewhere = randomUUID();
      const other = plantReviewOf(qa, elsewhere);
      registerClaudeNativeTask({
        ...subject.options,
        workflowInput: structuredClone(subject.input),
        sessionId: randomUUID(),
      });
      assert.ok(
        registryNames(root).some((entry) =>
          entry.startsWith(`${other.taskId}.subject.${elsewhere}.`),
        ),
        'the registration named the subject of the other review',
      );
      const base = join(root, '.artifacts/state/claude-native/review-tasks');
      change(join(base, readdirSync(base)[0]));
      damage(other, root, qa, subject);
      const errors = refused(other);
      const linked = builderLinkedTo(qa);
      assert.deepEqual([linked.valid, linked.errors], [errors.length === 0, errors]);
    });
function reviewedSubject(t, adjust) {
  const subject = subjectTask(t, adjust);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  const builderLinkedTo = (qa) => {
    const semantic = semanticResult(subject);
    semantic.reviewerTaskId = qa.registered.taskId;
    return completeClaudeNativeTask(subject.registered.taskId, semantic, { root: subject.root });
  };
  return { subject, packet, builderLinkedTo };
}
function completedReview(t, subject, packet, verdict = 'PASS') {
  const qa = reviewer(t, subject, packet);
  const result = reviewResult(packet, 'unknown', verdict);
  handle(qa);
  finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
  const semantic = semanticResult(qa);
  semantic.reviewResult = result;
  assert.equal(
    completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root }).valid,
    true,
  );
  return qa;
}
// Settles a reviewer through SubagentStop + parent notification, as ordinary auto does.
function asyncReview(
  t,
  subject,
  packet,
  parentRows = [],
  effort = 'xhigh',
  padding = '',
  models = undefined,
) {
  const qa = reviewer(t, subject, packet, { models });
  const result = reviewResult(packet, 'unknown');
  const agentId = `review-${randomUUID().slice(0, 8)}`;
  handle(qa);
  finish(qa, { status: 'async_launched', agentId, prompt: qa.registered.invocation.prompt });
  const base = join(realpathSync(qa.root), '.artifacts/transcripts'),
    childDir = join(base, qa.event.session_id, 'subagents');
  mkdirSync(childDir, { recursive: true });
  const childPath = join(childDir, `agent-${agentId}.jsonl`),
    parentPath = join(base, `${qa.event.session_id}.jsonl`);
  const childRows = [
    {
      type: 'user',
      sessionId: qa.event.session_id,
      agentId,
      message: { content: qa.registered.invocation.prompt },
    },
    // A long tool result, as a researcher reading many pages produces.
    ...(padding
      ? [
          {
            type: 'user',
            sessionId: qa.event.session_id,
            agentId,
            message: {
              content: [{ type: 'tool_result', tool_use_id: 'toolu_pad', content: padding }],
            },
          },
        ]
      : []),
    {
      type: 'assistant',
      sessionId: qa.event.session_id,
      agentId,
      ...(effort === null ? {} : { effort }),
      message: {
        model: qa.options.expectedResolvedModel,
        content: [{ type: 'text', text: JSON.stringify(result) }],
      },
    },
  ];
  writeFileSync(childPath, childRows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const notification = {
    type: 'user',
    sessionId: qa.event.session_id,
    message: {
      content: `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${qa.event.tool_use_id}</tool-use-id>\n<status>completed</status>\n</task-notification>`,
    },
  };
  const extraRows = typeof parentRows === 'function' ? parentRows(qa) : parentRows;
  writeFileSync(
    parentPath,
    [...extraRows, notification].map((r) => JSON.stringify(r)).join('\n') + '\n',
  );
  handle(qa, {
    hook_event_name: 'SubagentStop',
    session_id: qa.event.session_id,
    cwd: qa.root,
    agent_id: agentId,
    agent_type: 'knu_reviewer',
    agent_transcript_path: childPath,
    transcript_path: parentPath,
  });
  // A background settlement failure names its reason here instead of a missing completion file.
  assert.ok(
    existsSync(join(qa.registered.evidenceDirectory, 'completion.json')),
    observeClaudeNativeTask(qa.registered.taskId, { root: qa.root }).errors.join(','),
  );
  const semantic = semanticResult(qa);
  semantic.reviewResult = result;
  const completed = completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root });
  // Only a child that ran at the reviewer role's effort completes.
  assert.equal(completed.valid, effort === 'xhigh', completed.errors.join(','));
  return qa;
}

test('undispatched, PASS and failed-call sibling reviews do not block a PASS review', (t) => {
  const { subject, packet, builderLinkedTo } = reviewedSubject(t);
  reviewer(t, subject, packet); // registered, never dispatched
  completedReview(t, subject, packet, 'PASS');
  const failedCall = reviewer(t, subject, packet);
  handle(failedCall);
  handle(failedCall, { ...failedCall.event, hook_event_name: 'PostToolUseFailure' });
  const linked = builderLinkedTo(completedReview(t, subject, packet));
  assert.equal(linked.valid, true, linked.errors.join(','));
});

test('released attempts and malformed sibling receipts block without throwing', (t) => {
  const { subject, packet, builderLinkedTo } = reviewedSubject(t);
  const released = reviewer(t, subject, packet);
  handle(released);
  releaseClaudeNativeTask(released.registered.taskId, { root: released.root, ended: true });
  const pending = builderLinkedTo(completedReview(t, subject, packet));
  assert.ok(pending.errors.some((error) => /unsettled or released review attempt/.test(error)));

  const second = reviewedSubject(t);
  const broken = completedReview(t, second.subject, second.packet);
  writeFileSync(join(broken.registered.evidenceDirectory, 'review-receipt.json'), '{');
  let result;
  assert.doesNotThrow(() => {
    result = second.builderLinkedTo(completedReview(t, second.subject, second.packet));
  });
  assert.ok(result.errors.some((error) => /FAIL review receipt/.test(error)));

  // Only an error-only failed call is exempt; failed content and unreadable completions still block.
  for (const damage of ['failed-with-content', 'malformed-completion']) {
    const third = reviewedSubject(t);
    const sibling = reviewer(t, third.subject, third.packet);
    handle(sibling);
    finish(sibling, {
      status: damage === 'failed-with-content' ? 'failed' : 'completed',
      content: [
        { type: 'text', text: JSON.stringify(reviewResult(third.packet, 'unknown', 'FAIL')) },
      ],
    });
    if (damage === 'malformed-completion')
      writeFileSync(join(sibling.registered.evidenceDirectory, 'completion.json'), '{');
    let linked;
    assert.doesNotThrow(() => {
      linked = third.builderLinkedTo(completedReview(t, third.subject, third.packet));
    });
    const expected =
      damage === 'malformed-completion' ? /unreadable native task/ : /delivered non-PASS review/;
    assert.ok(
      linked.errors.some((error) => expected.test(error)),
      damage,
    );
  }
});

test('a sibling review dispatched while hooks were not running blocks the linked PASS', (t) => {
  const { subject, packet, builderLinkedTo } = reviewedSubject(t);
  const unseen = reviewer(t, subject, packet); // hooks never recorded this dispatch
  const agentCall = (prompt) => ({
    type: 'assistant',
    sessionId: subject.event.session_id,
    message: { content: [{ type: 'tool_use', id: 'x', name: 'Agent', input: { prompt } }] },
  });
  const mentioned = {
    type: 'user',
    sessionId: subject.event.session_id,
    message: { content: [{ type: 'tool_result', content: unseen.registered.invocation.prompt }] },
  };
  const quiet = builderLinkedTo(asyncReview(t, subject, packet, [mentioned]));
  assert.equal(quiet.valid, true, quiet.errors.join(','));
  const shopped = builderLinkedTo(
    asyncReview(t, subject, packet, [agentCall(unseen.registered.invocation.prompt)]),
  );
  assert.equal(shopped.valid, false);
  assert.ok(shopped.errors.some((error) => /dispatch not observed by hooks/.test(error)));
});

test('the unseen-dispatch check ignores denied or non-Agent calls and blocks when unreadable', (t) => {
  const { subject, packet, builderLinkedTo } = reviewedSubject(t);
  const sibling = reviewer(t, subject, packet);
  const marker = sibling.registered.invocation.prompt;
  const row = (type, content) => ({
    type,
    sessionId: subject.event.session_id,
    message: { content },
  });
  const denied = [
    row('assistant', [
      { type: 'tool_use', id: 'denied-1', name: 'Agent', input: { prompt: marker } },
    ]),
    row('user', [
      {
        type: 'tool_result',
        tool_use_id: 'denied-1',
        is_error: true,
        content: 'KNU native task: expired binding',
      },
    ]),
    row('assistant', [
      { type: 'tool_use', id: 'bash-1', name: 'Bash', input: { command: `echo '${marker}'` } },
    ]),
  ];
  // A long Lead session: unrelated rows beyond the old 8 MiB cap must not block settlement.
  denied.unshift(row('user', 'x'.repeat(9 * 1024 * 1024)));
  const quiet = builderLinkedTo(asyncReview(t, subject, packet, denied));
  assert.equal(quiet.valid, true, quiet.errors.join(','));

  const settled = asyncReview(t, subject, packet);
  const parentPath = join(
    realpathSync(subject.root),
    '.artifacts/transcripts',
    `${subject.event.session_id}.jsonl`,
  );
  writeFileSync(parentPath, readFileSync(parentPath, 'utf8') + `{${marker}\n`);
  const malformed = builderLinkedTo(settled);
  assert.equal(malformed.valid, false);
  assert.ok(malformed.errors.some((error) => /review dispatch check unavailable/.test(error)));
  rmSync(parentPath);
  const missing = builderLinkedTo(settled);
  assert.ok(missing.errors.some((error) => /review dispatch check unavailable/.test(error)));
});

test('a hook-less retry of an attempted or linked reviewer blocks; a refused attempt does not', (t) => {
  const row = (subject, type, content) => ({
    type,
    sessionId: subject.event.session_id,
    message: { content },
  });
  const call = (subject, id, prompt, isError) => [
    row(subject, 'assistant', [{ type: 'tool_use', id, name: 'Agent', input: { prompt } }]),
    row(subject, 'user', [
      {
        type: 'tool_result',
        tool_use_id: id,
        is_error: isError,
        content: isError ? 'denied' : 'ok',
      },
    ]),
  ];

  // Sibling failed once with hooks healthy, then ran again while PreToolUse was down.
  const retried = reviewedSubject(t);
  const sibling = reviewer(t, retried.subject, retried.packet);
  handle(sibling);
  handle(sibling, { ...sibling.event, hook_event_name: 'PostToolUseFailure' });
  const siblingRetry = call(
    retried.subject,
    'retry-1',
    sibling.registered.invocation.prompt,
    false,
  );
  const shopped = retried.builderLinkedTo(
    asyncReview(t, retried.subject, retried.packet, siblingRetry),
  );
  assert.ok(
    shopped.errors.some((e) => /not observed by hooks: .*/.test(e)),
    shopped.errors.join(),
  );

  // The linked reviewer's own second, unobserved call.
  const self = reviewedSubject(t);
  const selfRetry = self.builderLinkedTo(
    asyncReview(t, self.subject, self.packet, (qa) =>
      call(self.subject, 'retry-2', qa.registered.invocation.prompt, false),
    ),
  );
  assert.ok(
    selfRetry.errors.some((e) => /not observed by hooks/.test(e)),
    selfRetry.errors.join(),
  );

  // The same unobserved retry made with the short agent input, which is all the transcript holds.
  const shortSelf = reviewedSubject(t);
  const shortRetry = shortSelf.builderLinkedTo(
    asyncReview(t, shortSelf.subject, shortSelf.packet, (qa) =>
      call(shortSelf.subject, 'retry-short', qa.registered.agentInput.prompt, false),
    ),
  );
  assert.ok(
    shortRetry.errors.some((e) => /not observed by hooks/.test(e)),
    shortRetry.errors.join(),
  );

  // PreToolUse recorded the call, then a later permission step refused it: no Post event follows.
  const refused = reviewedSubject(t);
  const blocked = reviewer(t, refused.subject, refused.packet);
  blocked.event = { ...blocked.event, tool_use_id: 'refused-1' };
  handle(blocked);
  const refusal = call(refused.subject, 'refused-1', blocked.registered.invocation.prompt, true);
  const linked = refused.builderLinkedTo(asyncReview(t, refused.subject, refused.packet, refusal));
  assert.equal(linked.valid, true, linked.errors.join(','));

  // A refused attempt made with the short agent input is matched the same way.
  const refusedShort = reviewedSubject(t);
  const blockedShort = reviewer(t, refusedShort.subject, refusedShort.packet);
  blockedShort.event = {
    ...blockedShort.event,
    tool_use_id: 'refused-short',
    tool_input: blockedShort.registered.agentInput,
  };
  // The reviewer's short input must really reach injection, or the row below passes vacuously.
  assert.deepEqual(
    handle(blockedShort).hookSpecificOutput?.updatedInput,
    blockedShort.registered.invocation,
  );
  const shortRefusal = call(
    refusedShort.subject,
    'refused-short',
    blockedShort.registered.agentInput.prompt,
    true,
  );
  const linkedShort = refusedShort.builderLinkedTo(
    asyncReview(t, refusedShort.subject, refusedShort.packet, shortRefusal),
  );
  assert.equal(linkedShort.valid, true, linkedShort.errors.join(','));
  const running = call(refused.subject, 'refused-1', blocked.registered.invocation.prompt, false);
  const pending = refused.builderLinkedTo(asyncReview(t, refused.subject, refused.packet, running));
  assert.ok(pending.errors.some((e) => /unsettled or released review attempt/.test(e)));
});

test('an undrifted background PASS sibling does not block another PASS review', (t) => {
  const { subject, packet, builderLinkedTo } = reviewedSubject(t);
  asyncReview(t, subject, packet);
  const linked = builderLinkedTo(asyncReview(t, subject, packet));
  assert.equal(linked.valid, true, linked.errors.join(','));
});

test('a foreground-completed reviewer cannot be resumed and its unreadable completion blocks', (t) => {
  const { subject, packet, builderLinkedTo } = reviewedSubject(t);
  const settled = completedReview(t, subject, packet);
  const resume = handle(settled, {
    ...settled.event,
    tool_name: 'SendMessage',
    tool_input: { to: agentIdOf(settled), message: 'resume' },
  });
  assert.equal(resume.hookSpecificOutput.permissionDecision, 'deny');
  // Messaging a child the registry never bound (for example a third-party plugin child) stays untouched.
  assert.deepEqual(
    handle(settled, {
      ...settled.event,
      tool_name: 'SendMessage',
      tool_input: { to: 'unrelated-agent', message: 'hello' },
    }),
    {},
  );
  writeFileSync(join(settled.registered.evidenceDirectory, 'completion.json'), '{');
  const linked = builderLinkedTo(completedReview(t, subject, packet));
  assert.ok(
    linked.errors.some((e) => /unreadable native task/.test(e)),
    linked.errors.join(),
  );
});

test('a settled sibling review resumed afterwards blocks a later PASS', (t) => {
  const { subject, packet, builderLinkedTo } = reviewedSubject(t);
  const resumed = asyncReview(t, subject, packet);
  const proof = JSON.parse(
    readFileSync(join(resumed.registered.evidenceDirectory, 'transcript-proof.json')),
  );
  writeFileSync(proof.path, readFileSync(proof.path, 'utf8') + '{"type":"assistant"}\n');
  const linked = builderLinkedTo(asyncReview(t, subject, packet));
  assert.equal(linked.valid, false);
  assert.ok(linked.errors.some((e) => /child transcript changed after settlement/.test(e)));
});

test('each reviewer session transcript is compared for synchronous and cross-session reviews', (t) => {
  const { subject, packet, builderLinkedTo } = reviewedSubject(t);
  const base = join(realpathSync(subject.root), '.artifacts/transcripts');
  mkdirSync(base, { recursive: true });
  const call = (sessionId, id, prompt, isError) =>
    [
      {
        type: 'assistant',
        sessionId,
        message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { prompt } }] },
      },
      {
        type: 'user',
        sessionId,
        message: {
          content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: 'x' }],
        },
      },
    ]
      .map((r) => JSON.stringify(r))
      .join('\n') + '\n';

  // A sibling in another session: PreToolUse recorded it, then a later permission step refused it.
  const otherSession = randomUUID();
  const otherPath = join(base, `${otherSession}.jsonl`);
  const refused = reviewer(t, subject, packet, { sessionId: otherSession });
  refused.event = { ...refused.event, tool_use_id: 'refused-x', transcript_path: otherPath };
  handle(refused);
  writeFileSync(
    otherPath,
    call(otherSession, 'refused-x', refused.registered.invocation.prompt, true),
  );

  // The linked reviewer completes synchronously in the subject's session.
  const mainPath = join(base, `${subject.event.session_id}.jsonl`);
  writeFileSync(mainPath, '');
  const qa = reviewer(t, subject, packet);
  qa.event = { ...qa.event, transcript_path: mainPath };
  const result = reviewResult(packet, 'unknown');
  handle(qa);
  finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
  const semantic = semanticResult(qa);
  semantic.reviewResult = result;
  assert.equal(
    completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root }).valid,
    true,
  );
  const clean = builderLinkedTo(qa);
  assert.equal(clean.valid, true, clean.errors.join(','));

  // A hook-less retry of that sibling in its own session is still caught.
  writeFileSync(
    otherPath,
    readFileSync(otherPath, 'utf8') +
      call(otherSession, 'retry-x', refused.registered.invocation.prompt, false),
  );
  const shopped = builderLinkedTo(qa);
  assert.ok(
    shopped.errors.some((e) => /not observed by hooks/.test(e)),
    shopped.errors.join(),
  );
});

// A parent transcript has no size limit (OSS-RL 3.11 goal 5); one that cannot be read is still a gap, not a pass.
for (const [name, change, valid] of [
  ['past 128 MiB is compared', (path) => truncateSync(path, 128 * 1024 * 1024 + 1), true], // sparse
  ['that is gone is a gap, not a pass', (path) => rmSync(path), false],
])
  test(`a parent transcript ${name}`, (t) => {
    const { subject, packet, builderLinkedTo } = reviewedSubject(t);
    const settled = asyncReview(t, subject, packet);
    change(
      join(
        realpathSync(subject.root),
        '.artifacts/transcripts',
        `${subject.event.session_id}.jsonl`,
      ),
    );
    const result = builderLinkedTo(settled);
    assert.equal(result.valid, valid, result.errors.join());
    assert.equal(
      result.errors.some((e) => /review dispatch check unavailable/.test(e)),
      !valid,
    );
  });

test('reviewer completion requires a delivered JSON object, not a falsy JSON value', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const qa = reviewer(t, subject, reviewPacket(subject, observation.finalSnapshot));
  handle(qa);
  finish(qa, { content: [{ type: 'text', text: 'null' }] });
  const semantic = semanticResult(qa);
  semantic.reviewResult = null;
  const completion = completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root });
  assert.equal(completion.valid, false);
  assert.ok(completion.errors.some((error) => /JSON object/.test(error)));
});
// KNU-CFG 14③ goal 19: a native subject reviewer result that is not JSON is review-result-unparsed with where JSON.parse
// stopped, and that place is found for every JSON.parse error: the one JSON.parse names, or the one it leaves out.
const lineColumn = (text, offset) =>
  `line ${text.slice(0, offset).split('\n').length} column ${offset - text.lastIndexOf('\n', offset - 1)} (offset ${offset})`;
const parseMessage = (text) => {
  try {
    JSON.parse(text);
  } catch (error) {
    return error.message;
  }
  return null;
};
test('a native subject reviewer result that is not JSON names where it stops being JSON (KNU-CFG 14③ goal 19)', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const qa = reviewer(t, subject, reviewPacket(subject, observation.finalSnapshot));
  handle(qa);
  const text = '{\n  "verdict": "PA\\qSS"\n}';
  finish(qa, { content: [{ type: 'text', text }] });
  const completion = completeClaudeNativeTask(qa.registered.taskId, semanticResult(qa), {
    root: qa.root,
  });
  assert.equal(completion.valid, false);
  const unparsed = `review-result-unparsed: ${parseMessage(text)}; at ${lineColumn(text, text.indexOf('\\q') + 1)}`;
  assert.ok(
    completion.errors.includes(unparsed),
    `goal 19: no parse position in ${completion.errors.join(' | ')}`,
  );
});
// #1268·V-PR2 r2 (Owner TSR-Q1): a reviewer's final message is read as its result JSON from the whole text, or from the
// one fenced block (``` or ```json) that ends it after any prose. The prose is not read; any other shape has no JSON
// text and names its fence lines and the non-space characters before the first and after the last fence line.
test('a reviewer result is the whole text or the one fenced block that ends it (#1268)', () => {
  const read = sessionModule.claudeResultJsonText;
  assert.equal(typeof read, 'function', '#1268: no result JSON reader');
  const json = '{"verdict":"PASS","findings":[]}';
  const fence = (body, info = 'json') => `\`\`\`${info}\n${body}\n\`\`\``;
  assert.deepEqual(read(json), { json, shape: { fenceLines: 0, textBefore: 0, textAfter: 0 } });
  assert.deepEqual(read('Overall: PASS'), {
    json: 'Overall: PASS',
    shape: { fenceLines: 0, textBefore: 0, textAfter: 0 },
  });
  assert.deepEqual(read(fence(json)), {
    json,
    shape: { fenceLines: 2, textBefore: 0, textAfter: 0 },
  });
  assert.deepEqual(read(`${fence(json, '')}\r\n`), {
    json,
    shape: { fenceLines: 2, textBefore: 0, textAfter: 0 },
  });
  assert.deepEqual(read(`No blocking findings.\n\n${fence(json)}`), {
    json,
    shape: { fenceLines: 2, textBefore: 21, textAfter: 0 },
  });
  // Prose holding a result JSON is not read: the fenced block is the result.
  assert.equal(read(`Draft: {"verdict":"FAIL","findings":[]}\n${fence(json)}`).json, json);
  for (const [text, shape] of [
    [`A\n${fence(json)}\n${fence(json)}`, [4, 1, 0]],
    [`${fence(json)}\nDone.`, [2, 0, 5]],
    [`~~~json\n${json}\n~~~`, [2, 0, 0]],
    [fence(json, 'js'), [2, 0, 0]],
    [`\`\`\`json\n${json}\n\`\`\`json`, [2, 0, 0]],
    [fence(json, 'JSON'), [2, 0, 0]],
    [`  ${fence(json)}`, [2, 0, 0]],
    [`\`\`\`json\n${json}`, [1, 0, json.length]],
    [`${fence(json)}\n\`\`\``, [3, 0, 0]],
  ]) {
    const [fenceLines, textBefore, textAfter] = shape;
    assert.deepEqual(
      read(text),
      { json: null, shape: { fenceLines, textBefore, textAfter } },
      text,
    );
  }
});
test('a native subject reviewer result is read from a closing fenced block, and another shape is named (#1268)', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  const fence = (body) => `\`\`\`json\n${body}\n\`\`\``;
  const settle = (text, result) => {
    const qa = reviewer(t, subject, packet);
    handle(qa);
    finish(qa, { content: [{ type: 'text', text }] });
    const semantic = semanticResult(qa);
    semantic.reviewResult = result;
    return completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root });
  };
  const result = reviewResult(packet, 'unknown');
  const fenced = settle(`No blocking findings.\n\n${fence(JSON.stringify(result))}`, result);
  assert.equal(fenced.valid, true, fenced.errors.join(' | '));
  const twice = settle(
    `A\n${fence(JSON.stringify(result))}\n${fence(JSON.stringify(result))}`,
    result,
  );
  assert.equal(twice.valid, false);
  assert.ok(
    twice.errors.includes('review-result-unparsed: fence lines 4, text before 1, text after 0'),
    twice.errors.join(' | '),
  );
  const inner = '{\n  "verdict": "PA\\qSS"\n}';
  const broken = settle(fence(inner), result);
  assert.equal(broken.valid, false);
  const failure = `review-result-unparsed: ${parseMessage(inner)}; at ${lineColumn(inner, inner.indexOf('\\q') + 1)}`;
  assert.ok(
    broken.errors.includes(`${failure}; fence lines 2, text before 0, text after 0`),
    broken.errors.join(' | '),
  );
});
test('the place a text stops being JSON is the one JSON.parse names, or found where it names none (KNU-CFG 14③ goal 19)', () => {
  assert.equal(
    typeof sessionModule.claudeJsonFailure,
    'function',
    'goal 19: no JSON failure place',
  );
  assert.equal(sessionModule.claudeJsonFailure('{"a":[1,{"b":null}]}'), null);
  const named = /at position (\d+) \(line \d+ column \d+\)$/u;
  for (const text of [
    '{"a":"\\x"}',
    '{"a":1,}',
    '{"a":1',
    '{"a":1}\ntrailing',
    '{\n  "a": "line\nbreak"\n}',
    '[1,2',
    '[1 2]',
    '{"a" 1}',
    '{"a":-}',
    '{"a":01}',
    '{"a":1.}',
    '{"a":1e}',
    '"\\u12zz"',
    '{"a":"x',
    '{',
    '{"a":1}}',
    '{1:2}',
  ]) {
    const message = parseMessage(text);
    const offset = Number(named.exec(message)?.[1]);
    assert.ok(Number.isInteger(offset), `JSON.parse names a position for ${text}: ${message}`);
    assert.equal(
      sessionModule.claudeJsonFailure(text),
      `${message}; at ${lineColumn(text, offset)}`,
      text,
    );
  }
  for (const [text, offset] of [
    ['{"a":1,"b":}', 11],
    ['[', 1],
    ['nul', 3],
    ['{"a":nulx}', 8],
    ['[1,]', 3],
    ['  \n x', 4],
    ['Overall verdict: PASS', 0],
    ['', 0],
    ['```json\n{}\n```', 0],
  ]) {
    const message = parseMessage(text);
    assert.doesNotMatch(message, named, text);
    assert.equal(
      sessionModule.claudeJsonFailure(text),
      `${message}; at ${lineColumn(text, offset)}`,
      text,
    );
  }
});
test('reviewer registration rejects the reviewer as runner and unbound packet scope', (t) => {
  const subject = subjectTask(t);
  handle(subject);
  finish(subject);
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const packet = reviewPacket(subject, observation.finalSnapshot);
  const selfRunner = structuredClone(packet);
  selfRunner.authority.runnerOwner = 'reviewer';
  assert.throws(() => reviewer(t, subject, selfRunner), /reviewer cannot be the packet runner/);
  const objective = structuredClone(packet);
  objective.objective = 'different request';
  assert.throws(() => reviewer(t, subject, objective), /objective mismatch/);
  const writerMismatch = structuredClone(packet);
  writerMismatch.authority.writeOwner = 'someone-else';
  assert.throws(() => reviewer(t, subject, writerMismatch), /writer\/builders mismatch/);
  const wider = structuredClone(packet);
  wider.boundaries.allowedReadPaths = [...packet.boundaries.allowedReadPaths, 'other.txt'];
  assert.throws(
    () => reviewer(t, subject, wider, { readScope: packet.boundaries.allowedReadPaths }),
    /exceeds reviewer task scope/,
  );
  const unbound = structuredClone(packet);
  unbound.boundaries.allowedReadPaths = ['sample.txt'];
  assert.throws(() => reviewer(t, subject, unbound), /needs its response artifact/);
  const qa = reviewer(t, subject, packet);
  assert.throws(
    () => reviewer(t, qa, reviewPacket(qa, observation.finalSnapshot)),
    /reviewer-of-reviewer/,
  );
});
test('actual hook CLI returns no allow on good and deny on missing model', (t) => {
  const f = setup(t);
  const script = new URL('../../../agents/claude/native-session.mjs', import.meta.url).pathname;
  const good = spawnSync(process.execPath, [script, '--hook'], {
    cwd: f.root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: f.root },
    input: JSON.stringify(f.event),
    encoding: 'utf8',
  });
  assert.equal(good.status, 0, good.stderr);
  assert.deepEqual(JSON.parse(good.stdout), {});
  delete f.event.tool_input.model;
  const bad = spawnSync(process.execPath, [script, '--hook'], {
    cwd: f.root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: f.root },
    input: JSON.stringify(f.event),
    encoding: 'utf8',
  });
  assert.equal(bad.status, 0);
  assert.equal(JSON.parse(bad.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('duplicate completion invalidates the result instead of silently preserving an earlier PASS', (t) => {
  const f = setup(t);
  handle(f);
  finish(f);
  const input = semanticResult(f);
  assert.equal(completeClaudeNativeTask(f.registered.taskId, input, { root: f.root }).valid, true);
  finish(f);
  assert.equal(completeClaudeNativeTask(f.registered.taskId, input, { root: f.root }).valid, false);
});

for (const stopFirst of [false, true])
  test(`async stop/notification association, stopFirst=${stopFirst}`, (t) => {
    const f = setup(t);
    handle(f);
    const agentId = 'async-child';
    const launch = {
      ...f.event,
      hook_event_name: 'PostToolUse',
      tool_response: {
        status: 'async_launched',
        agentId,
        resolvedModel: f.options.expectedResolvedModel,
        prompt: f.registered.invocation.prompt,
      },
    };
    if (!stopFirst) handle(f, launch);
    assert.equal(completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root }).valid, false);
    const base = join(realpathSync(f.root), '.artifacts/transcripts'),
      childDir = join(base, f.event.session_id, 'subagents');
    mkdirSync(childDir, { recursive: true });
    const childPath = join(childDir, `agent-${agentId}.jsonl`),
      parentPath = join(base, `${f.event.session_id}.jsonl`);
    const rows = [
      {
        type: 'user',
        sessionId: f.event.session_id,
        agentId,
        message: { content: f.registered.invocation.prompt },
      },
      {
        type: 'assistant',
        sessionId: f.event.session_id,
        agentId,
        message: {
          model: f.options.expectedResolvedModel,
          content: [{ type: 'text', text: 'oracle' }],
        },
      },
    ];
    writeFileSync(childPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    writeFileSync(parentPath, '');
    const stop = {
      hook_event_name: 'SubagentStop',
      session_id: f.event.session_id,
      cwd: f.root,
      agent_id: agentId,
      agent_type: f.registered.invocation.subagent_type,
      agent_transcript_path: childPath,
      transcript_path: parentPath,
    };
    handle(f, stop);
    if (stopFirst) handle(f, launch);
    assert.equal(completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root }).valid, false);
    writeFileSync(
      parentPath,
      JSON.stringify({
        type: 'user',
        sessionId: f.event.session_id,
        message: {
          content: `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${f.event.tool_use_id}</tool-use-id>\n<status>completed</status>\n</task-notification>`,
        },
      }) + '\n',
    );
    completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
    assert.equal(
      completeClaudeNativeTask(f.registered.taskId, semanticResult(f), { root: f.root }).valid,
      true,
    );
    assert.equal(
      handle(f, {
        ...f.event,
        tool_name: 'SendMessage',
        tool_input: { to: agentId, message: 'resume' },
      }).hookSpecificOutput.permissionDecision,
      'deny',
    );
    writeFileSync(childPath, readFileSync(childPath) + '{}\n');
    assert.equal(
      completeClaudeNativeTask(f.registered.taskId, semanticResult(f), { root: f.root }).valid,
      false,
    );
  });

for (const damage of ['intact', 'oversized', 'malformed'])
  test(`settlement of a ${damage} parent transcript`, (t) => {
    const f = setup(t);
    handle(f);
    const agentId = 'async-cap';
    handle(f, {
      ...f.event,
      hook_event_name: 'PostToolUse',
      tool_response: {
        status: 'async_launched',
        agentId,
        resolvedModel: f.options.expectedResolvedModel,
        prompt: f.registered.invocation.prompt,
      },
    });
    const base = join(realpathSync(f.root), '.artifacts/transcripts'),
      childDir = join(base, f.event.session_id, 'subagents');
    mkdirSync(childDir, { recursive: true });
    const childPath = join(childDir, `agent-${agentId}.jsonl`),
      parentPath = join(base, `${f.event.session_id}.jsonl`);
    const childRows = [
      {
        type: 'user',
        sessionId: f.event.session_id,
        agentId,
        message: { content: f.registered.invocation.prompt },
      },
      {
        type: 'assistant',
        sessionId: f.event.session_id,
        agentId,
        message: {
          model: f.options.expectedResolvedModel,
          content: [{ type: 'text', text: 'oracle' }],
        },
      },
    ];
    writeFileSync(childPath, childRows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const notification = JSON.stringify({
      type: 'user',
      sessionId: f.event.session_id,
      message: {
        content: `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${f.event.tool_use_id}</tool-use-id>\n<status>completed</status>\n</task-notification>`,
      },
    });
    // A malformed row naming the child must not be skipped; a large file is read like any other.
    writeFileSync(
      parentPath,
      (damage === 'malformed' ? `{"agent":"${agentId}"\n` : '') + notification + '\n',
    );
    if (damage === 'oversized') truncateSync(parentPath, 128 * 1024 * 1024 + 1);
    handle(f, {
      hook_event_name: 'SubagentStop',
      session_id: f.event.session_id,
      cwd: f.root,
      agent_id: agentId,
      agent_type: f.registered.invocation.subagent_type,
      agent_transcript_path: childPath,
      transcript_path: parentPath,
    });
    const result = completeClaudeNativeTask(
      f.registered.taskId,
      {},
      {
        root: f.root,
      },
    );
    // The other two use the same fixture and must settle, so the refusal below comes from the damage.
    if (damage !== 'malformed') {
      assert.ok(existsSync(join(f.registered.evidenceDirectory, 'completion.json')));
      assert.ok(!result.errors.includes('no-completion-observation'), result.errors.join());
      return;
    }
    assert.equal(result.valid, false);
    assert.ok(result.errors.includes('no-completion-observation'), result.errors.join());
  });

test('native input key order does not break actual hook association', (t) => {
  const f = setup(t);
  f.event.tool_input = Object.fromEntries(Object.entries(f.event.tool_input).reverse());
  assert.deepEqual(handle(f), {});
  finish(f);
  assert.equal(
    completeClaudeNativeTask(f.registered.taskId, semanticResult(f), { root: f.root }).valid,
    true,
  );
});

test('registration names the concrete policy reason instead of only the generic gap', (t) => {
  const cases = [
    [
      (f) => {
        f.input.nativeRequest.expiresAt = new Date(Date.now() + 31 * 60000).toISOString();
      },
      /binding-lifetime-exceeds-30m/,
    ],
    [
      (f) => {
        f.input.nativeRequest.task.facts[0].sourceRef = '.hidden/supporting/x.md';
      },
      /unsafe-reference:nativeRequest\.task\.facts\[0\]\.sourceRef/,
    ],
    [
      (f) => {
        f.input.nativeRequest.selectionBasisRef = '.hidden/x.md';
      },
      /unsafe-reference:nativeRequest\.selectionBasisRef/,
    ],
    // A writing task keeps the intake comparison; a read delegation is registered (DA-025).
    [
      (f) => {
        f.input.request = 'sample.txt 보안 설정을 수정해줘.';
        f.input.nativeRequest.task.writeScope = ['sample.txt'];
        f.input.directAssignment.writeOwnership = ['sample.txt'];
      },
      /risk-downgrade/,
    ],
  ];
  for (const [mutate, reason] of cases) {
    const f = fixture(t);
    mutate(f);
    assert.throws(
      () =>
        registerClaudeNativeTask({ ...f.options, workflowInput: f.input, sessionId: randomUUID() }),
      (error) =>
        reason.test(error.message) && /strict-native-dispatch-not-qualified/.test(error.message),
    );
  }
});

// KNU-FRICTION D-KRF-4: a refusal names the classification field, the given and allowed values, the profiles that take
// the value and, for uncertainty, its meaning. The reason codes, their order and the decision stay as they were.
const registrationRefusal = (f) => {
  try {
    registerClaudeNativeTask({ ...f.options, workflowInput: f.input, sessionId: randomUUID() });
  } catch (error) {
    return error.message;
  }
  return null;
};
const UNCERTAINTY_MEANING = 'task 정의(범위·acceptance·oracle)';
const CLASSIFICATION_TABLE =
  'docs/development/agent-workflows/adapters/claude-model-profiles.md#분류-field-값과-profile-입장-조건';
// A bounded-standard read by knu_researcher (the routine research row) with its task patched.
function researchFixture(t, patch = {}, profileId = 'bounded-standard') {
  const f = fixture(t);
  writeRole(f.root, 'knu_researcher', 'Read, Grep, Glob, WebSearch, WebFetch', 'Official sources.');
  const git = (...a) => execFileSync('git', a, { cwd: f.root, encoding: 'utf8' });
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'research');
  const head = git('rev-parse', 'HEAD').trim();
  f.input.currentSnapshot = { ...f.input.currentSnapshot, baseSHA: head, headSHA: head };
  f.input.nativeRequest.profileId = profileId;
  Object.assign(f.input.nativeRequest.task, {
    kind: 'read',
    role: 'knu_researcher',
    allowedTools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
    childValue: 'independent-research',
    facts: ['source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'].map(
      (key) => ({
        key,
        sourceRef: 'test-case',
        confidence: 'high',
      }),
    ),
    ...patch,
  });
  return f;
}

test('a classification value outside the allowed values names the field, the value and the allowed values (KNU-FRICTION RED 2 (가)(나))', (t) => {
  for (const [field, value, allowed] of [
    ['kind', 'write', 'extract|read|review'],
    ['impactRisk', 'critical', 'low|medium|high'],
    ['complexity', 'open', 'bounded|complex'],
    ['uncertainty', 'open', 'resolved|uncertain'],
  ]) {
    const f = fixture(t);
    f.input.nativeRequest.task[field] = value;
    const message = registrationRefusal(f);
    assert.ok(message, `${field}: registered`);
    assert.ok(
      message.includes(
        `input: invalid-value:nativeRequest.task.${field} "${value}" (allowed ${allowed}`,
      ),
      `RED 2 (가): ${field} refusal names the field, value and allowed values: ${message}`,
    );
    assert.equal(
      message.includes(UNCERTAINTY_MEANING),
      field === 'uncertainty',
      `RED 2 (가): only the uncertainty refusal carries its meaning: ${message}`,
    );
    if (field === 'uncertainty') assert.ok(message.includes(CLASSIFICATION_TABLE), message);
  }
  const f = fixture(t);
  f.input.nativeRequest.task.childValue = '';
  const message = registrationRefusal(f);
  assert.ok(
    message?.includes('input: invalid-value:nativeRequest.task.childValue'),
    `RED 2 (나): an empty childValue names the field: ${message}`,
  );
});

// The issue sentences of the prepare spec check: a given value is cut to its first sixty characters, and childValue
// takes a text of one to three hundred characters, the bounds its sentence names (model-policy `text`).
test('a classification value is shown to sixty characters and childValue takes one to three hundred (KNU-FRICTION RED 2 boundaries)', (t) => {
  const { nativeRequest } = fixture(t).input;
  const issuesWith = (patch) =>
    sessionModule.nativeRequestIssues({
      ...nativeRequest,
      task: { ...nativeRequest.task, ...patch },
    });
  assert.deepEqual(issuesWith({ kind: 'w'.repeat(100) }), [
    `invalid-value:nativeRequest.task.kind "${'w'.repeat(59)} (allowed extract|read|review)`,
  ]);
  const childIssue =
    'invalid-value:nativeRequest.task.childValue (a text of 1 to 300 characters naming what the child adds)';
  for (const [childValue, issues] of [
    ['', [childIssue]],
    ['x', []],
    ['x'.repeat(300), []],
    ['x'.repeat(301), [childIssue]],
    [42, [childIssue]],
  ])
    assert.deepEqual(
      issuesWith({ childValue }),
      issues,
      `childValue of ${String(childValue).length}`,
    );
});

test('prepare names the classification value before registration (KNU-FRICTION RED 2 (가))', (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  const spec = {
    sessionId: randomUUID(),
    request: 'sample.txt 내용을 분석해줘.',
    role: 'knu_explorer_xhigh',
    profileId: 'bounded-extraction',
    selectionBasisRef: 'plan:session-test/extract',
    expectedResolvedModel: 'claude-haiku-4-5-20251001',
    kind: 'extract',
    impactRisk: 'low',
    complexity: 'bounded',
    uncertainty: 'open',
    childValue: 'independent-extraction',
    owner: 'explorer',
    readScope: ['sample.txt'],
    writeScope: [],
    acceptance: ['oracle returned'],
    reviewDisposition: { required: false, reason: 'bounded extraction checked by oracle' },
    facts: f.input.nativeRequest.task.facts,
    prompt: 'Read sample.txt only.',
  };
  let message = null;
  try {
    prepareClaudeNativeTask(spec, { root: f.root });
  } catch (error) {
    message = error.message;
  }
  assert.ok(
    message?.startsWith(
      'invalid prepare spec: invalid-value:nativeRequest.task.uncertainty "open" (allowed resolved|uncertain',
    ) && message.includes(UNCERTAINTY_MEANING),
    `RED 2 (가): prepare refusal: ${message}`,
  );
});

test('a profile reason names what the chosen profile admits and which profile takes the value (KNU-FRICTION RED 2 (다)(라))', (t) => {
  const xhigh = (patch, profileId) => {
    const f = fixture(t);
    if (profileId) f.input.nativeRequest.profileId = profileId;
    Object.assign(f.input.nativeRequest.task, patch);
    return f;
  };
  for (const [label, f, lines] of [
    [
      '(다) uncertainty',
      researchFixture(t, { uncertainty: 'uncertain' }),
      [
        'profile uncertainty: bounded-standard admits uncertainty resolved; uncertainty uncertain is admitted by complex-critical',
        `uncertainty는 결과 사실의 불확실성이 아니라 ${UNCERTAINTY_MEANING}가 정해졌는가입니다(값과 profile 조건: ${CLASSIFICATION_TABLE})`,
      ],
    ],
    [
      '(라) impact risk and complexity',
      researchFixture(t, { impactRisk: 'high', complexity: 'complex' }),
      [
        'profile impact-risk: bounded-standard admits impactRisk low, medium; impactRisk high is admitted by complex-critical',
        'profile complexity: bounded-standard admits complexity bounded; complexity complex is admitted by complex-critical',
      ],
    ],
    [
      '(라) kind',
      xhigh({ kind: 'read' }),
      [
        'profile kind: bounded-extraction admits kind extract; kind read is admitted by bounded-standard, complex-critical',
      ],
    ],
    [
      '(라) role',
      xhigh({ role: 'knu_explorer' }),
      [
        'profile role: bounded-extraction admits role knu_explorer_xhigh; role knu_explorer is admitted by bounded-standard, complex-critical',
      ],
    ],
    [
      '(라) effort tier',
      xhigh({}, 'bounded-standard'),
      [
        'profile effort-tier: bounded-standard admits role knu_explorer, knu_researcher (knu_explorer_xhigh only as the bound one-step retry of an extraction); role knu_explorer_xhigh is admitted by bounded-extraction',
      ],
    ],
    [
      '(라) child value',
      xhigh({ childValue: 'none' }),
      [
        'profile child-value: bounded-extraction admits any childValue but none; childValue none is admitted by no other profile',
      ],
    ],
    [
      '(라) critical signal',
      researchFixture(t, {}, 'complex-critical'),
      [
        "profile critical-signal: complex-critical admits impactRisk high, complexity complex or uncertainty uncertain; this task's classification is admitted by bounded-standard",
      ],
    ],
  ]) {
    const message = registrationRefusal(f);
    assert.ok(message, `${label}: registered`);
    const [first, ...rest] = message.split('\n');
    assert.match(first, /^workflow not ready: [^;]+; profile: [a-z,-]+$/u, `${label}: ${first}`);
    for (const line of lines)
      assert.ok(
        rest.includes(line),
        `RED 2 ${label}: missing guidance line "${line}" in: ${message}`,
      );
  }
});

// Review round 1 (m1-F1·m2-F3): only a profile that lists the role admits it as the bound retry, so the effort-tier
// line names the retry only there; complex-critical does not list knu_explorer_xhigh at all.
test('the effort-tier guidance names the bound retry only for a profile that lists the role (KNU-FRICTION RED 2 (라) effort tier)', (t) => {
  const f = fixture(t);
  f.input.nativeRequest.profileId = 'complex-critical';
  const message = registrationRefusal(f);
  assert.ok(message, 'registered');
  const tier = message.split('\n').filter((line) => line.startsWith('profile effort-tier: '));
  assert.deepEqual(
    tier,
    [
      'profile effort-tier: complex-critical admits role knu_explorer, knu_researcher, knu_reviewer; role knu_explorer_xhigh is admitted by bounded-extraction',
    ],
    `RED 2 (라) effort tier: complex-critical does not admit knu_explorer_xhigh as a retry: ${message}`,
  );
});

// KNU-CFG 14③ goal 7 (S141 K5): a profile reason outside the classification fields names the field it comes from,
// the values the decision takes and the next step, one line after the refusal line, which stays as it was.
test('a profile reason outside the classification fields names its field, the values taken and the next step (KNU-CFG 14③ goal 7)', (t) => {
  const writing = (f) => {
    Object.assign(f.input.nativeRequest.task, {
      writeScope: ['sample.txt'],
      writeOwner: 'explorer',
    });
    f.input.directAssignment.writeOwnership = ['sample.txt'];
  };
  const missing = [];
  for (const [label, mutate, lines] of [
    [
      'unknown-profile',
      (f) => {
        f.input.nativeRequest.profileId = 'bounded-unknown';
      },
      [
        `profile unknown-profile: field profileId "bounded-unknown"; takes bounded-extraction, bounded-standard, complex-critical; next: choose the profile that takes the task classification (${CLASSIFICATION_TABLE}) and prepare again`,
      ],
    ],
    [
      'required-facts',
      (f) => {
        f.input.nativeRequest.task.facts = f.input.nativeRequest.task.facts.slice(1);
      },
      [
        'profile required-facts: field facts misses source-bound; takes facts source-bound, fixed-input, single-step, output-schema, acceptance, independent-check for kind extract under bounded-extraction; next: add each missing fact with the source that shows it and prepare again',
      ],
    ],
    [
      'known-gaps',
      (f) => {
        f.input.nativeRequest.task.knownGaps = ['open question'];
      },
      [
        'profile known-gaps: field knownGaps (1 entry); takes []; next: resolve the gaps that block acceptance before delegating, then prepare again (the helper sets knownGaps [])',
      ],
    ],
    [
      'read-only and risk-downgrade',
      (f) => {
        writing(f);
        f.input.request = 'sample.txt 배포 설정을 수정해줘.';
      },
      [
        'profile read-only: field writeScope (1 path), writeOwner "explorer"; takes writeScope [] and writeOwner null; next: every KNU role is read-only, so the Parent writes and prepares only the reading with writeScope []',
        'profile risk-downgrade: field impactRisk low below the request risk high; takes impactRisk high; next: raise impactRisk to the request risk or split the request; a read delegation or a reviewer review without a write scope keeps its declared risk (DA-025, DA-027)',
      ],
    ],
  ]) {
    const f = fixture(t);
    mutate(f);
    const message = registrationRefusal(f);
    assert.ok(message, `${label}: registered`);
    const [first, ...rest] = message.split('\n');
    assert.match(first, /^workflow not ready: [^;]+; profile: [a-z,-]+$/u, `${label}: ${first}`);
    missing.push(
      ...lines.filter((line) => !rest.includes(line)).map((line) => `${label}: ${line}`),
    );
  }
  assert.deepEqual(missing, [], 'goal 7: missing guidance lines');
});

// The selection the registration hands to the policy (workflow-entry nativeAssessment), from a fixture request.
function policySelection(t, request = 'sample.txt 내용을 분석해줘.') {
  return {
    ...structuredClone(fixture(t).input.nativeRequest),
    envelope: buildTaskEnvelope({ request }),
    sourceDigest: `sha256:${'a'.repeat(64)}`,
    configDigest: `sha256:${'b'.repeat(64)}`,
  };
}
// One selection per reason model-policy can give, each changing the eligible bounded-extraction fixture.
const PROFILE_REASON_SAMPLES = {
  'implementation-retired': (s) => Object.assign(s.task, { kind: 'build' }),
  'invalid-input': (s) => Object.assign(s.task, { readScope: [] }),
  'unknown-profile': (s) => Object.assign(s, { profileId: 'bounded-unknown' }),
  kind: (s) => Object.assign(s.task, { kind: 'read' }),
  'impact-risk': (s) => Object.assign(s.task, { impactRisk: 'medium' }),
  complexity: (s) => Object.assign(s.task, { complexity: 'complex' }),
  uncertainty: (s) => Object.assign(s.task, { uncertainty: 'uncertain' }),
  'critical-signal': (s) => {
    s.profileId = 'complex-critical';
    s.task.role = 'knu_explorer';
  },
  role: (s) => Object.assign(s.task, { role: 'knu_explorer' }),
  'kind-role': (s) => Object.assign(s.task, { kind: 'review' }),
  tools: (s) =>
    Object.assign(s.task, {
      role: 'knu_researcher',
      allowedTools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
    }),
  'required-facts': (s) => Object.assign(s.task, { facts: s.task.facts.slice(1) }),
  'child-value': (s) => Object.assign(s.task, { childValue: 'none' }),
  independence: (s) => Object.assign(s.task, { independent: false }),
  'known-gaps': (s) => Object.assign(s.task, { knownGaps: ['open question'] }),
  'effort-tier': (s) => Object.assign(s, { profileId: 'bounded-standard' }),
  'read-only': (s) => Object.assign(s.task, { writeScope: ['sample.txt'], writeOwner: 'explorer' }),
  'invalid-intake': (s) =>
    Object.assign(s, {
      envelope: { ...s.envelope, intent: 'implement', authorizedAction: 'produce-analysis' },
    }),
  'intake-not-child-ready': (s) =>
    Object.assign(s, { envelope: buildTaskEnvelope({ request: 'sample.txt 내용을 나열해줘.' }) }),
  'review-not-authorized': (s) => Object.assign(s.task, { kind: 'review' }),
  'risk-downgrade': (s) => {
    s.envelope = buildTaskEnvelope({ request: 'sample.txt 배포 설정을 분석해줘.' });
    Object.assign(s.task, { writeScope: ['sample.txt'], writeOwner: 'explorer' });
  },
};

test('every reason the profile policy can give has a guidance line (KNU-CFG 14③ goal 7)', (t) => {
  const source = readFileSync(
    new URL('../../../agents/claude/model-policy.mjs', import.meta.url),
    'utf8',
  );
  const given = new Set(
    [...source.matchAll(/reasons(?:\.push\(|: \[)'([a-z-]+)'/gu)].map(([, reason]) => reason),
  );
  assert.deepEqual(
    [...given].sort(),
    Object.keys(PROFILE_REASON_SAMPLES).sort(),
    'goal 7: a reason model-policy gives needs a sample here and a guidance line',
  );
  assert.equal(
    typeof sessionModule.claudeProfileGuidance,
    'function',
    'goal 7: the profile guidance is not exported for this check',
  );
  const classification = new Set(['kind', 'impact-risk', 'complexity', 'uncertainty']);
  for (const [reason, change] of Object.entries(PROFILE_REASON_SAMPLES)) {
    const selection = policySelection(t);
    change(selection);
    const { reasons } = policy.evaluateClaudeProfileEligibility(selection);
    assert.ok(reasons.includes(reason), `${reason}: the sample gives ${reasons.join(',')}`);
    const line = sessionModule
      .claudeProfileGuidance(selection, reasons)
      .find((text) => text.startsWith(`profile ${reason}: `));
    assert.ok(line, `goal 7: no guidance line for ${reason} (${reasons.join(',')})`);
    if (
      !classification.has(reason) &&
      !['critical-signal', 'role', 'effort-tier', 'child-value'].includes(reason)
    )
      assert.match(
        line,
        /^profile [a-z-]+: field .+; takes .+; next: .+$/u,
        `goal 7 ${reason}: ${line}`,
      );
  }
});

test('the input refusal of an allowed classification keeps its sentence (KNU-FRICTION R7)', (t) => {
  for (const [mutate, expected] of [
    [
      (f) => {
        f.input.nativeRequest.expiresAt = new Date(Date.now() + 31 * 60000).toISOString();
      },
      'workflow not ready: strict-native-dispatch-not-qualified; profile: invalid-input; input: binding-lifetime-exceeds-30m',
    ],
    [
      (f) => {
        f.input.nativeRequest.task.facts[0].sourceRef = '.hidden/x.md';
      },
      'workflow not ready: strict-native-dispatch-not-qualified; profile: invalid-input; input: unsafe-reference:nativeRequest.task.facts[0].sourceRef',
    ],
    [
      (f) => {
        f.input.nativeRequest.task.readScope = ['../x'];
      },
      'workflow not ready: strict-native-dispatch-not-qualified; profile: invalid-input; input: unsafe-path:nativeRequest.task.readScope:../x',
    ],
  ]) {
    const f = fixture(t);
    mutate(f);
    // The refusal line keeps its sentence; the invalid-input guidance line follows it (KNU-CFG 14③ goal 7).
    assert.deepEqual(registrationRefusal(f).split('\n'), [
      expected,
      'profile invalid-input: field each nativeRequest field the input issues name (none named: the times, digests or envelope the registration fills); takes the value each issue states; next: correct those prepare spec fields and prepare again',
    ]);
  }
});

// Registry S175 ②: a spec or judgment file named through a symlinked directory (macOS /var → /private/var) is read;
// the file itself may still not be a symlink.
test('prepare and settle --judgment read a file through a symlinked directory and refuse a symlinked file (S175 ②)', (t) => {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  const outside = mkdtempSync(join(tmpdir(), 'native-spec-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const real = join(outside, 'real');
  mkdirSync(real);
  symlinkSync(real, join(outside, 'link'));
  writeFileSync(
    join(real, 'spec.json'),
    JSON.stringify({
      sessionId: randomUUID(),
      request: 'sample.txt 내용을 분석해줘.',
      role: 'knu_explorer_xhigh',
      profileId: 'bounded-extraction',
      selectionBasisRef: 'plan:session-test/extract',
      expectedResolvedModel: 'claude-haiku-4-5-20251001',
      kind: 'extract',
      impactRisk: 'low',
      complexity: 'bounded',
      uncertainty: 'resolved',
      childValue: 'independent-extraction',
      owner: 'explorer',
      readScope: ['sample.txt'],
      writeScope: [],
      acceptance: ['oracle returned'],
      reviewDisposition: { required: false, reason: 'bounded extraction checked by oracle' },
      facts: f.input.nativeRequest.task.facts,
      prompt: 'Read sample.txt only.',
    }),
  );
  symlinkSync(join(real, 'spec.json'), join(real, 'spec-link.json'));
  const cli = (...args) =>
    spawnSync(
      process.execPath,
      [new URL('../../../agents/claude/native-session.mjs', import.meta.url).pathname, ...args],
      {
        cwd: realpathSync(f.root),
        encoding: 'utf8',
        env: { ...process.env, CLAUDE_PROJECT_DIR: f.root },
      },
    );
  const viaLink = cli('prepare', '--spec', join(outside, 'link', 'spec.json'));
  assert.equal(
    viaLink.status,
    0,
    `S175 ②: prepare through a symlinked directory: ${viaLink.stderr}`,
  );
  assert.ok(JSON.parse(viaLink.stdout).taskId);
  const fileLink = cli('prepare', '--spec', join(real, 'spec-link.json'));
  assert.notEqual(fileLink.status, 0);
  assert.match(fileLink.stderr, /artifact symlink/u, 'S175 ②: a symlinked spec file stays refused');
  const judgment = cli(
    'settle',
    '--task',
    randomUUID(),
    '--judgment',
    join(outside, 'link', 'spec.json'),
  );
  assert.notEqual(judgment.status, 0);
  assert.doesNotMatch(
    judgment.stderr,
    /artifact symlink/u,
    `S175 ②: settle --judgment: ${judgment.stderr}`,
  );
  // The judgment file is read before the task is looked up: a file that is not JSON fails as JSON.
  writeFileSync(join(real, 'judgment.txt'), 'not json\n');
  const unread = cli(
    'settle',
    '--task',
    randomUUID(),
    '--judgment',
    join(outside, 'link', 'judgment.txt'),
  );
  assert.notEqual(unread.status, 0);
  assert.match(
    unread.stderr,
    /is not valid JSON/u,
    `S175 ②: settle --judgment reads the file: ${unread.stderr}`,
  );
});

// Registry S191: observing or settling a task id that was never registered ends with a named reason, and the root it
// looked in, instead of the ENOENT of resolving its missing directory. A registered task is still observed and a
// symlinked task directory is still refused.
test('observe and settle name a task id that was never registered (S191)', (t) => {
  const f = setup(t);
  const unknown = randomUUID();
  assert.throws(
    () => observeClaudeNativeTask(unknown, { root: f.root }),
    (error) =>
      error.message ===
      `task-not-registered: no native task ${unknown} in ${realpathSync(f.root)}; prepare registers one`,
  );
  const settle = spawnSync(
    process.execPath,
    [
      new URL('../../../agents/claude/native-session.mjs', import.meta.url).pathname,
      'settle',
      '--task',
      unknown,
    ],
    {
      cwd: realpathSync(f.root),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: f.root },
    },
  );
  assert.equal(settle.status, 1);
  assert.equal(
    settle.stderr,
    `task-not-registered: no native task ${unknown} in ${realpathSync(f.root)}; prepare registers one\n`,
  );

  const observed = observeClaudeNativeTask(f.registered.taskId, { root: f.root });
  assert.equal(observed.record.taskId, f.registered.taskId);
  const real = `${observed.evidenceDirectory}-real`;
  cpSync(observed.evidenceDirectory, real, { recursive: true });
  rmSync(observed.evidenceDirectory, { recursive: true });
  symlinkSync(real, observed.evidenceDirectory);
  assert.throws(
    () => observeClaudeNativeTask(f.registered.taskId, { root: f.root }),
    /^TypeError: task path symlink$/u,
  );
});

// Registry S176: the native-session.mjs git calls of the completion and snapshot paths share one timeout that stays
// below the hook timeout .claude/settings.json gives every native-session hook command (a hook killed at its timeout
// records nothing either). The session-preflight.mjs calls a hook event makes share one deadline below it as well.
test('the hook git calls share one timeout below every native-session hook timeout (S176)', () => {
  const repository = resolve(import.meta.dirname, '../../../..');
  assert.equal(sessionModule.CLAUDE_HOOK_GIT_TIMEOUT_MS, 8000, 'S176: the hook git timeout');
  const hooks = Object.values(
    JSON.parse(readFileSync(join(repository, '.claude/settings.json'), 'utf8')).hooks,
  )
    .flat()
    .flatMap((matcher) => matcher.hooks)
    .filter((hook) => hook.command.includes('scripts/htyc.mjs" claude:native-session '));
  assert.ok(hooks.length >= 5, 'native-session hooks read from settings');
  for (const hook of hooks)
    for (const limit of ['CLAUDE_HOOK_GIT_TIMEOUT_MS', 'CLAUDE_HOOK_PREFLIGHT_DEADLINE_MS'])
      assert.ok(
        sessionModule[limit] < hook.timeout * 1000,
        `S176: ${limit} ${sessionModule[limit]} < ${hook.command} timeout ${hook.timeout}s`,
      );
  const source = readFileSync(join(repository, 'scripts/agents/claude/native-session.mjs'), 'utf8');
  assert.deepEqual(
    source.match(/timeout: 5000/gu) ?? [],
    [],
    'S176: no native-session.mjs git call keeps the 5 second timeout',
  );
});

// Registry S176: a completion whose snapshot git stalls ends at the hook preflight deadline, before the hook timeout,
// as not verified with the named git-deadline-exceeded reason. A git shim first on PATH stalls `git status` only.
test('a completion snapshot stalled past the hook preflight deadline ends with git-deadline-exceeded (S176)', (t) => {
  const f = setup(t);
  assert.deepEqual(handle(f), {});
  const shim = mkdtempSync(join(tmpdir(), 'native-session-slow-git-'));
  t.after(() => rmSync(shim, { recursive: true, force: true }));
  const real = process.env.PATH.split(':')
    .map((directory) => join(directory, 'git'))
    .find((file) => statSync(file, { throwIfNoEntry: false })?.isFile());
  writeFileSync(
    join(shim, 'git'),
    `#!/bin/sh\nfor arg in "$@"; do\n  if [ "$arg" = status ]; then sleep 12 </dev/null >/dev/null 2>&1; break; fi\ndone\nexec "${real}" "$@"\n`,
    { mode: 0o755 },
  );
  const path = process.env.PATH;
  process.env.PATH = `${shim}:${path}`;
  const start = Date.now();
  let out;
  try {
    out = finish(f);
  } finally {
    process.env.PATH = path;
  }
  const ms = Date.now() - start;
  assert.match(
    out.hookSpecificOutput.additionalContext,
    /NOT VERIFIED: unobservable source: git-deadline-exceeded\./u,
  );
  assert.ok(ms < 10000, `S176: the completion hook took ${ms} ms`);
});

// Registry S189: the read boundary hook of the four read roles reads a Glob `pattern` as well as its `path`. A read
// role's Glob whose path is inside the read scope (docs/inside) but whose pattern is absolute, steps out with `..`, or
// has such a brace branch reaches the directory that pattern names from the path, branch by branch; outside the read
// scope it is denied with its own code and recorded like a denied path. The task is found as the role's frontmatter
// hook finds it: the child transcript of the dispatched task.
function globReadRun(t) {
  const f = fixture(t);
  for (const path of ['docs/inside/a.md', 'docs/inside/sub/b.md', 'docs/other/c.md']) {
    mkdirSync(dirname(join(f.root, path)), { recursive: true });
    writeFileSync(join(f.root, path), `${path}\n`);
  }
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], {
      cwd: f.root,
      encoding: 'utf8',
    }).trim();
  git('add', '.');
  git('commit', '-qm', 'read scope directories');
  const head = git('rev-parse', 'HEAD');
  f.input.currentSnapshot = { ...f.input.currentSnapshot, baseSHA: head, headSHA: head };
  f.input.nativeRequest.task.readScope = ['docs/inside'];
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  const sessionId = randomUUID();
  const registered = registerClaudeNativeTask({ ...f.options, workflowInput: f.input, sessionId });
  assert.deepEqual(
    handleClaudeNativeSessionEvent(
      {
        hook_event_name: 'PreToolUse',
        session_id: sessionId,
        cwd: f.root,
        permission_mode: 'auto',
        tool_name: 'Agent',
        tool_use_id: 'tool-1',
        tool_input: registered.invocation,
      },
      { root: f.root },
    ),
    {},
  );
  const agentId = 'glob-agent';
  const transcriptPath = writeChildTranscript(f.root, {
    sessionId,
    agentId,
    prompt: registered.invocation.prompt,
    model: f.options.expectedResolvedModel,
    effort: ROLE_EFFORT.knu_explorer_xhigh,
  });
  let call = 0;
  const guard = (input, { tool = 'Glob', agent = agentId } = {}) =>
    sessionModule.guardClaudeReviewRead(
      {
        hook_event_name: 'PreToolUse',
        session_id: sessionId,
        transcript_path: transcriptPath,
        cwd: f.root,
        permission_mode: 'auto',
        tool_name: tool,
        tool_input: input,
        tool_use_id: `toolu_glob_${call++}`,
        agent_id: agent,
        agent_type: 'knu_explorer_xhigh',
      },
      { root: f.root },
    );
  const denials = () => {
    const path = join(registered.evidenceDirectory, 'review-read-denials.jsonl');
    return existsSync(path)
      ? readFileSync(path, 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
          .map(({ toolUseId, tool, path, pattern, reason }) => ({
            toolUseId,
            tool,
            path,
            pattern,
            reason,
          }))
      : [];
  };
  return { root: realpathSync(f.root), guard, denials };
}
const readDecision = (output) => output?.hookSpecificOutput?.permissionDecision ?? 'pass';

test('a read role Glob whose pattern reaches outside the read scope is denied and recorded (S189)', (t) => {
  const run = globReadRun(t);
  // Each case with the directory it reaches: the first branch that leaves decides, and the reach stops at the first
  // wildcard segment. A brace without a comma and an unclosed one stay literal, and the braces inside them are read.
  const outside = [
    ['an absolute pattern', `${run.root}/docs/other/*.md`, 'docs/other'],
    ['an absolute pattern outside the repository', '/etc/*', '/etc'],
    ['a pattern that steps out with ..', '../other/*.md', 'docs/other'],
    ['a pattern that steps out after a wildcard', '*/../../other/*.md', 'docs/other'],
    ['a brace with one branch outside', '{*.md,../other/*.md}', 'docs/other'],
    ['a nested brace with one branch outside', 'sub/{*.md,{x,../../other}/*.md}', 'docs/other'],
    ['a wildcard segment before a literal one', '../*/inside/*.md', 'docs'],
    [
      'a brace without a comma before one with a branch outside',
      '{a}/{*.md,../../other/*.md}',
      'docs/other',
    ],
    [
      'an unclosed brace before one with a branch outside',
      '{x/{*.md,../../other/*.md}',
      'docs/other',
    ],
    ['a branch outside before one reaching the root', '{../other/*.md,../../**}', 'docs/other'],
  ];
  for (const [kind, pattern, reach] of outside) {
    const out = run.guard({ pattern, path: 'docs/inside' });
    assert.equal(readDecision(out), 'deny', `S189: ${kind} passed`);
    assert.match(
      out.hookSpecificOutput.permissionDecisionReason,
      new RegExp(
        `^KNU read: Glob pattern ${pattern.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')} with path docs/inside reaches ${reach}, outside `,
        'u',
      ),
      kind,
    );
  }
  assert.deepEqual(
    run.denials(),
    outside.map(([, pattern], index) => ({
      toolUseId: `toolu_glob_${index}`,
      tool: 'Glob',
      path: 'docs/inside',
      pattern,
      reason: 'pattern-outside-read-paths',
    })),
  );
  // A pattern reaching the repository root is denied as a whole-repository search, with its task or without it.
  for (const agent of ['glob-agent', 'unbound-agent'])
    assert.equal(
      readDecision(run.guard({ pattern: '../../**/*', path: 'docs/inside' }, { agent })),
      'deny',
      `S189: a pattern reaching the root (${agent})`,
    );
  assert.equal(run.denials().at(-1).reason, 'pattern-whole-repository');
});

// Registry S247: Claude Code writes rows of its own before a child's prompt, so the task a read hook serves is named by the
// first `user` row and not by the first row.
test('a read role search is judged by its task when other rows precede its prompt (S247)', (t) => {
  const run = globReadRun(t);
  const base = join(run.root, '.artifacts/transcripts');
  const [session] = readdirSync(base).filter((name) => !name.endsWith('.jsonl'));
  const path = join(base, session, 'subagents/agent-glob-agent.jsonl');
  writeFileSync(
    path,
    `${JSON.stringify({ type: 'attachment', attachment: { type: 'hook_context' } })}\n${readFileSync(path, 'utf8')}`,
  );
  assert.deepEqual(run.guard({ pattern: 'a', path: 'docs/inside' }, { tool: 'Grep' }), {});
  const out = run.guard({ pattern: 'c', path: 'docs/other' }, { tool: 'Grep' });
  assert.equal(readDecision(out), 'deny', 'S247: a search outside the read scope passed');
  assert.deepEqual(
    run.denials().map(({ path: at, reason }) => [at, reason]),
    [['docs/other', 'outside-read-paths']],
  );
});

// The brace branches and the braces are counted up to 256 and an expansion scans up to 4194304 characters: a pattern
// past them cannot be checked branch by branch, so it is denied, with its task as a pattern outside the read scope and without it as a whole-repository search (review
// round 1 m1-F7·m2-F4: an unchecked branch may reach the root).
test('a read role Glob past 256 brace branches or braces is denied, without its task as well (S189)', (t) => {
  const run = globReadRun(t);
  const braces = (count) =>
    `{../inside/a,${Array.from({ length: count - 1 }, (_, index) => `b${index}`).join(',')}}/*.md`;
  for (const [kind, pattern] of [
    ['256 branches', braces(256)],
    ['256 braces', `${'{a}'.repeat(256)}/*.md`],
  ])
    for (const agent of ['unbound-agent', 'glob-agent'])
      assert.deepEqual(
        run.guard({ pattern, path: 'docs/inside' }, { agent }),
        {},
        `S189: ${kind} (${agent})`,
      );
  // 200 braces each rescan the 30000 characters after them, past the 4194304 characters one expansion may scan.
  const over = [
    ['257 branches', braces(257)],
    ['257 braces', `${'{a}'.repeat(257)}/*.md`],
    ['a long pattern past the scan limit', `${'{a}'.repeat(200)}${'x'.repeat(30000)}/*.md`],
  ];
  for (const [kind, pattern] of over)
    for (const agent of ['unbound-agent', 'glob-agent']) {
      const out = run.guard({ pattern, path: 'docs/inside' }, { agent });
      assert.equal(readDecision(out), 'deny', `S189: ${kind} passed (${agent})`);
      assert.match(
        out.hookSpecificOutput.permissionDecisionReason,
        /is past the brace check limit \(256 braces or branches, 4194304 scanned characters\)/u,
        kind,
      );
    }
  assert.deepEqual(
    run.denials().map(({ pattern, reason }) => [pattern, reason]),
    over.map(([, pattern]) => [pattern, 'pattern-outside-read-paths']),
  );
});

// Review round 1 (m1-F3): the expansion takes a step a brace, so a pattern of thousands of braces is denied by the brace
// count before it is expanded (expanding it overflowed the stack, and the hook ended without a decision).
test('a read role Glob of 20000 braces is denied without expanding them (S189)', (t) => {
  const run = globReadRun(t);
  const pattern = `{../other/*.md,${'{a}'.repeat(20000)}}`;
  for (const agent of ['glob-agent', 'unbound-agent']) {
    const out = run.guard({ pattern, path: 'docs/inside' }, { agent });
    assert.equal(readDecision(out), 'deny', `S189: 20000 braces passed (${agent})`);
    assert.match(
      out.hookSpecificOutput.permissionDecisionReason,
      /is past the brace check limit \(256 braces or branches, 4194304 scanned characters\)/u,
    );
  }
  assert.deepEqual(
    run.denials().map(({ pattern: denied, reason }) => [denied, reason]),
    [[pattern, 'pattern-outside-read-paths']],
  );
});

// Review round 1 (m1-F1·m2-F1): a `..` segment or an absolute start can form across a brace edge (a dot before a brace
// of dots, an empty branch) or from escaped dots, so each expanded branch is judged, not the pattern text.
test('a read role Glob whose outside branch forms across a brace edge or from escapes is denied (S189)', (t) => {
  const run = globReadRun(t);
  const outside = [
    ['a dot before a brace of dots', '.{.,x}/other/*.md', 'docs/other'],
    ['an empty branch before a dot', '{,.}./other/*.md', 'docs/other'],
    ['an empty branch before a slash', '{x,}/etc/*', '/etc'],
    ['escaped dots', '\\.\\./other/*.md', 'docs/other'],
  ];
  for (const [kind, pattern, reach] of outside) {
    const out = run.guard({ pattern, path: 'docs/inside' });
    assert.equal(readDecision(out), 'deny', `S189: ${kind} passed`);
    assert.match(
      out.hookSpecificOutput.permissionDecisionReason,
      new RegExp(`reaches ${reach}, outside `, 'u'),
      kind,
    );
  }
  assert.deepEqual(
    run.denials().map(({ pattern, reason }) => [pattern, reason]),
    outside.map(([, pattern]) => [pattern, 'pattern-outside-read-paths']),
  );
  // Without the task, a branch reaching the root through a brace edge is still a whole-repository search.
  assert.equal(
    readDecision(
      run.guard({ pattern: '.{.,x}/.{.,x}/**', path: 'docs/inside' }, { agent: 'unbound-agent' }),
    ),
    'deny',
    'S189: a root branch across brace edges without the task',
  );
});

test('a read role Glob whose pattern stays inside passes and the path rules are unchanged (S189)', (t) => {
  const run = globReadRun(t);
  for (const [kind, pattern] of [
    ['a relative pattern', '**/*.md'],
    ['a pattern whose .. points inside', 'sub/../*.md'],
    ['a pattern that steps out and back in', '../inside/**/*.md'],
    ['a brace whose branches all stay inside', '{*.md,sub/*.md,../inside/*.md}'],
    ['an absolute pattern inside', `${run.root}/docs/inside/**/*.md`],
    ['a numeric range', 'sub/b{1..3}.md'],
    ['an escaped comma that keeps the brace one branch', '{a\\,../../other}/*.md'],
  ])
    assert.deepEqual(run.guard({ pattern, path: 'docs/inside' }), {}, `S189: ${kind}`);
  // Grep's pattern is a regular expression and its glob a file name filter: neither is read as a path.
  assert.deepEqual(
    run.guard({ pattern: '../other', path: 'docs/inside', glob: '../../**' }, { tool: 'Grep' }),
    {},
    'S189: Grep pattern and glob',
  );
  // Without the task, a pattern outside the read scope but inside the repository passes as a path there does.
  assert.deepEqual(
    run.guard({ pattern: '../other/*.md', path: 'docs/inside' }, { agent: 'unbound-agent' }),
    {},
    'S189: no task',
  );
  assert.deepEqual(run.denials(), []);
  for (const [input, reason] of [
    [{ pattern: '*.md' }, 'without-path'],
    [{ pattern: '*.md', path: '.' }, 'whole-repository'],
    [{ pattern: '*.md', path: 'docs/other' }, 'outside-read-paths'],
  ])
    assert.equal(readDecision(run.guard(input)), 'deny', reason);
  assert.deepEqual(
    run.denials().map(({ reason, pattern }) => [reason, pattern]),
    [
      ['without-path', undefined],
      ['whole-repository', undefined],
      ['outside-read-paths', undefined],
    ],
  );
});

// Every profile is read-only, so a task with a write scope or a write owner never reaches the checks
// behind the profile decision: registration refuses it with the `read-only` profile reason and writes
// no task state. The dependency judgment of a registered task therefore never has a writer to judge.
test('no profile registers a task with a write scope or a write owner', (t) => {
  const profiles = policy.listClaudeSubagentProfiles();
  assert.ok(profiles.length > 0);
  assert.deepEqual(
    profiles.map((profile) => profile.readOnly),
    profiles.map(() => true),
  );
  const shapes = [
    [
      'write scope owned by the lane owner',
      (f) => {
        f.input.request = 'sample.txt 내용을 수정해줘.';
        f.input.nativeRequest.task.writeScope = ['sample.txt'];
        f.input.nativeRequest.task.writeOwner = f.input.directAssignment.owner;
        f.input.directAssignment.writeOwnership = ['sample.txt'];
      },
    ],
    [
      'write scope owned by someone else',
      (f) => {
        f.input.request = 'sample.txt 내용을 수정해줘.';
        f.input.nativeRequest.task.writeScope = ['sample.txt'];
        f.input.nativeRequest.task.writeOwner = 'someone-else';
        f.input.directAssignment.writeOwnership = ['sample.txt'];
      },
    ],
    [
      'write owner without a write scope',
      (f) => {
        f.input.nativeRequest.task.writeOwner = 'someone-else';
      },
    ],
  ];
  for (const profile of profiles)
    for (const [shape, mutate] of shapes) {
      const f = fixture(t);
      writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
      f.input.nativeRequest.profileId = profile.id;
      mutate(f);
      assert.throws(
        () =>
          registerClaudeNativeTask({
            ...f.options,
            workflowInput: f.input,
            sessionId: randomUUID(),
          }),
        /workflow not ready: [^\n]*profile: [a-z,-]*\bread-only\b/u,
        `${profile.id}: ${shape}`,
      );
      assert.equal(existsSync(join(f.root, '.artifacts')), false, `${profile.id}: ${shape}`);
    }
});

// Registration-to-settlement changes cannot be told apart from a Parent edit. A read-only task depends
// only on the files it was given or seen reading, so a change elsewhere (another session's edit or
// commit) is recorded in its dependency judgment instead; the stored completion stays repository-wide.
function readOnlyWithOtherFile(t) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  writeFileSync(join(f.root, 'other.txt'), 'outside read scope');
  mkdirSync(join(f.root, 'dir'));
  writeFileSync(join(f.root, 'dir/a.txt'), 'under a searched directory');
  execFileSync('git', ['add', 'other.txt', 'dir/a.txt'], { cwd: f.root });
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'other'],
    { cwd: f.root },
  );
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: f.root, encoding: 'utf8' }).trim();
  Object.assign(f.input.currentSnapshot, { baseSHA: head, headSHA: head });
  f.input.nativeRequest.task.readScope = ['sample.txt', 'in-scope-new.txt'];
  const sessionId = randomUUID();
  const registered = registerClaudeNativeTask({ ...f.options, workflowInput: f.input, sessionId });
  return {
    ...f,
    registered,
    event: {
      hook_event_name: 'PreToolUse',
      session_id: sessionId,
      cwd: f.root,
      permission_mode: 'auto',
      tool_name: 'Agent',
      tool_use_id: 'tool-1',
      tool_input: registered.invocation,
    },
  };
}
const commitIn = (root, ...paths) => {
  execFileSync('git', ['add', '--', ...paths], { cwd: root });
  execFileSync(
    'git',
    [
      '-c',
      'user.name=T',
      '-c',
      'user.email=t@example.invalid',
      'commit',
      '-qm',
      'c',
      '--',
      ...paths,
    ],
    { cwd: root },
  );
};
for (const [kind, path, change] of [
  ['tracked edit in read scope', 'sample.txt', (p) => writeFileSync(p, 'parent edit')],
  ['new file in read scope', 'in-scope-new.txt', (p) => writeFileSync(p, 'new')],
  ['deletion in read scope', 'sample.txt', (p) => rmSync(p)],
])
  test(`unattributable change: ${kind}`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    change(join(f.root, path));
    finish(f);
    const observed = JSON.parse(
      readFileSync(join(f.registered.evidenceDirectory, 'completion.json')),
    );
    assert.deepEqual(observed.errors, [`unattributable-change:${path}`]);
    assert.deepEqual(observed.changedPaths, []);
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    assert.equal(checked.valid, false);
    assert.ok(checked.errors.includes(`unattributable-change:${path}`), checked.errors.join());
    assert.ok(!checked.errors.includes('reported-change-path-mismatch'), checked.errors.join());
    assert.ok(!checked.errors.some((e) => e.startsWith('outside-write')), checked.errors.join());
    assert.deepEqual(checked.dependencyJudgment.inside, [path]);
  });
for (const [kind, path, change] of [
  ['tracked edit outside its reads', 'other.txt', (p) => writeFileSync(p, 'parent edit')],
  ['new file outside its reads', 'outside-new.txt', (p) => writeFileSync(p, 'new')],
  ['deletion outside its reads', 'other.txt', (p) => rmSync(p)],
])
  test(`a read-only task records a ${kind} and settles`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    change(join(f.root, path));
    finish(f);
    const observed = JSON.parse(
      readFileSync(join(f.registered.evidenceDirectory, 'completion.json')),
    );
    // The stored observation stays repository-wide; a recovery binding still reads it.
    assert.deepEqual(observed.errors, [`unattributable-change:${path}`]);
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    assert.equal(checked.valid, true, checked.errors.join());
    assert.equal(checked.dependencyJudgment.basis, 'dependency');
    assert.deepEqual(checked.dependencyJudgment.inside, []);
    assert.deepEqual(checked.dependencyJudgment.outside, [path]);
    assert.equal(checked.dependencyJudgment.headChanged, false);
  });

// After the child stopped, settle --judgment and complete both judge drift over the dependencies.
const explorerJudgment = (f) => ({
  responseDigest: JSON.parse(readFileSync(join(f.registered.evidenceDirectory, 'completion.json')))
    .responseDigest,
  acceptance: [
    {
      criterion: f.registered.workflow.lanes[0].acceptance[0],
      passed: true,
      evidenceRef: 'fixture:independent-oracle',
    },
  ],
  checks: ['independent oracle compared'],
});
for (const via of ['complete', 'settle --judgment'])
  for (const [kind, path, change, inside] of [
    [
      'an edit outside its reads',
      'other.txt',
      (p) => writeFileSync(p, 'parent edit after stop'),
      false,
    ],
    ['a new file outside its reads', 'outside-new.txt', (p) => writeFileSync(p, 'new'), false],
    [
      'an edit in its read scope',
      'sample.txt',
      (p) => writeFileSync(p, 'parent edit after stop'),
      true,
    ],
  ])
    test(`after a read-only child stopped, ${kind} through ${via}`, (t) => {
      const f = readOnlyWithOtherFile(t);
      handle(f);
      finish(f);
      change(join(f.root, path));
      const checked =
        via === 'complete'
          ? completeClaudeNativeTask(f.registered.taskId, semanticResult(f), { root: f.root })
          : settleClaudeNativeTask(f.registered.taskId, explorerJudgment(f), { root: f.root });
      assert.deepEqual(
        JSON.parse(readFileSync(join(f.registered.evidenceDirectory, 'completion.json'))).errors,
        [],
      );
      if (inside) {
        assert.equal(checked.valid, false);
        assert.ok(checked.errors.includes('post-completion-file-drift'), checked.errors.join());
        assert.deepEqual(checked.dependencyJudgment.inside, [path]);
        return;
      }
      assert.equal(checked.valid, true, checked.errors.join());
      assert.deepEqual(checked.dependencyJudgment.outside, [path]);
      // The fan-in source reasons this change raised are replaced by the judgment and recorded.
      assert.ok(checked.dependencyJudgment.replacedSourceGaps.length > 0);
      for (const gap of checked.dependencyJudgment.replacedSourceGaps)
        assert.match(
          gap,
          /^(?:current-source-head-mismatch|current-source-diff-mismatch|current-untracked-input-mismatch)$/u,
        );
    });

for (const [kind, path, inside] of [
  ['outside its reads', 'other.txt', false],
  ['in its read scope', 'sample.txt', true],
])
  test(`a commit ${kind} after a read-only child stopped`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    finish(f);
    writeFileSync(join(f.root, path), 'committed by another session');
    commitIn(f.root, path);
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    assert.equal(checked.dependencyJudgment.headChanged, true);
    assert.equal(checked.valid, !inside, checked.errors.join());
    if (!inside)
      assert.ok(
        checked.dependencyJudgment.replacedSourceGaps.includes('current-source-head-mismatch'),
      );
  });

// What the child's transcript shows it reading joins the dependencies: a Read file, everything under
// a Grep or Glob directory. A search without a path or another tool falls back to the repository.
const readOnlyTools = {
  'a file it read': (root) => [{ name: 'Read', input: { file_path: join(root, 'other.txt') } }],
  'a directory it searched': (root) => [
    { name: 'Grep', input: { pattern: 'a', path: join(realpathSync(root), 'dir') } },
  ],
};
for (const [kind, path] of [
  ['a file it read', 'other.txt'],
  ['a directory it searched', 'dir/a.txt'],
])
  for (const when of ['during the run', 'after it stopped'])
    test(`a read-only task refuses a change to ${kind} ${when}`, (t) => {
      const f = readOnlyWithOtherFile(t);
      handle(f);
      if (when === 'during the run') writeFileSync(join(f.root, path), 'changed');
      finish(f, {}, { tools: readOnlyTools[kind](f.root) });
      if (when === 'after it stopped') writeFileSync(join(f.root, path), 'changed');
      const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
        root: f.root,
      });
      assert.equal(checked.valid, false);
      assert.ok(
        checked.errors.includes(
          when === 'during the run'
            ? `unattributable-change:${path}`
            : 'post-completion-file-drift',
        ),
        checked.errors.join(),
      );
      assert.equal(checked.dependencyJudgment.basis, 'dependency');
      assert.deepEqual(checked.dependencyJudgment.inside, [path]);
    });

test('a file beside a searched directory stays outside the dependencies', (t) => {
  const f = readOnlyWithOtherFile(t);
  handle(f);
  writeFileSync(join(f.root, 'other.txt'), 'changed');
  finish(f, {}, { tools: readOnlyTools['a directory it searched'](f.root) });
  const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
    root: f.root,
  });
  assert.equal(checked.valid, true, checked.errors.join());
  assert.deepEqual(checked.dependencyJudgment.outside, ['other.txt']);
});

// A hand-back (how a live child delivers its answer) and web tools read no repository file, so the
// dependency judgment holds with them; a live read-only settlement depends on this.
test('a read-only task with a hand-back and web tools keeps the dependency judgment', (t) => {
  const f = readOnlyWithOtherFile(t);
  handle(f);
  writeFileSync(join(f.root, 'other.txt'), 'changed');
  finish(
    f,
    {},
    {
      tools: [
        { name: 'WebSearch', input: { query: 'oracle' } },
        { name: 'WebFetch', input: { url: 'https://example.invalid/', prompt: 'read' } },
        { name: 'SubagentHandback', input: { message: 'oracle' } },
      ],
    },
  );
  const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
    root: f.root,
  });
  assert.equal(checked.valid, true, checked.errors.join());
  assert.equal(checked.dependencyJudgment.basis, 'dependency');
  assert.deepEqual(checked.dependencyJudgment.outside, ['other.txt']);
});

for (const [kind, child, reason] of [
  [
    'a search of the repository root',
    { tools: (root) => [{ name: 'Grep', input: { pattern: 'a', path: realpathSync(root) } }] },
    'whole-repository:Grep',
  ],
  [
    'a search of a directory above the repository',
    {
      tools: (root) => [
        { name: 'Glob', input: { pattern: '*', path: dirname(realpathSync(root)) } },
      ],
    },
    'whole-repository:Glob',
  ],
  [
    'a read of a case variant of a file name',
    { tools: (root) => [{ name: 'Read', input: { file_path: join(root, 'OTHER.txt') } }] },
    'case-variant:Read',
  ],
])
  test(`a read-only task with ${kind} is judged over the whole repository`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    writeFileSync(join(f.root, 'other.txt'), 'changed');
    finish(f, {}, { tools: child.tools(f.root) });
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    assert.equal(checked.valid, false);
    assert.ok(checked.errors.includes('unattributable-change:other.txt'), checked.errors.join());
    assert.deepEqual(
      [checked.dependencyJudgment.basis, checked.dependencyJudgment.reason],
      ['repository', reason],
    );
  });

for (const [kind, child] of [
  ['a search without a path', { tools: [{ name: 'Glob', input: { pattern: '**/*.txt' } }] }],
  [
    'a tool it cannot attribute',
    { tools: [{ name: 'Bash', input: { command: 'cat other.txt' } }] },
  ],
  ['no child transcript', { write: false }],
])
  test(`a read-only task with ${kind} is judged over the whole repository`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    writeFileSync(join(f.root, 'other.txt'), 'changed');
    finish(f, {}, child);
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    assert.equal(checked.valid, false);
    assert.ok(checked.errors.includes('unattributable-change:other.txt'), checked.errors.join());
    assert.equal(checked.dependencyJudgment.basis, 'repository');
    assert.equal(typeof checked.dependencyJudgment.reason, 'string');
  });

// Claude Code runs a child's tools inside REPL scripts: the REPL and Poll calls read nothing themselves, and each call a
// script made is a virtual row bound to the REPL call (ranByToolUseId), judged like a direct call. A row that cannot
// be bound, a read the script's text shows without its row, and a row the host says it hid keep the repository-wide
// judgment. Each case names its row of the decision table (D1-D11).
const replCall = (code, inner = [], extra = {}) => ({
  name: 'REPL',
  input: { code },
  inner,
  ...extra,
});
const readOf = (root, path, extra = {}) => ({
  name: 'Read',
  input: { file_path: join(root, path) },
  ...extra,
});
const REPL_DEPENDENCY_CASES = [
  // [case, tools, reason, paths the judgment must hold]
  ['D1 a direct Read', (root) => [readOf(root, 'dir/a.txt')], null, ['dir/a.txt']],
  [
    'D2 a REPL and a Poll call without a read',
    () => [replCall('1 + 1'), { name: 'Poll', input: {} }],
    null,
    [],
  ],
  [
    'D3 a bound Read, Grep and Glob',
    (root) => [
      replCall(
        'await Read({file_path: p}); await Grep({pattern, path}); await Glob({pattern, path})',
        [
          readOf(root, 'dir/a.txt'),
          { name: 'Grep', input: { pattern: 'a', path: join(root, 'dir') } },
          { name: 'Glob', input: { pattern: '*', path: join(root, 'dir') } },
        ],
      ),
    ],
    null,
    ['dir', 'dir/a.txt'],
  ],
  [
    'D4 a bound Grep without a path',
    () => [replCall('await Grep({pattern})', [{ name: 'Grep', input: { pattern: 'a' } }])],
    'without-path:Grep',
  ],
  [
    'D4 a bound Read without a path',
    () => [replCall('await Read({file_path: p})', [{ name: 'Read', input: {} }])],
    'without-path:Read',
  ],
  [
    'D4 a bound Glob of the repository root',
    (root) => [
      replCall('await Glob({pattern, path})', [
        { name: 'Glob', input: { pattern: '*', path: realpathSync(root) } },
      ]),
    ],
    'whole-repository:Glob',
  ],
  [
    'D4 a bound Read of a case variant of a file name',
    (root) => [replCall('await Read({file_path: p})', [readOf(root, 'OTHER.txt')])],
    'case-variant:Read',
  ],
  [
    'D6 a bound Bash call',
    () => [replCall('await $`cat other.txt`', [{ name: 'Bash', input: { command: 'cat' } }])],
    'unattributable-tool:Bash',
  ],
  [
    'D6 a bound MCP tool',
    () => [replCall('await tools.mcp__x__y({})', [{ name: 'mcp__x__y', input: {} }])],
    'unattributable-tool:mcp__x__y',
  ],
  [
    'D6 a bound hand-back and web tools',
    () => [
      replCall('await tools.WebFetch({url}); await tools.WebSearch({query})', [
        { name: 'WebFetch', input: { url: 'https://example.invalid/', prompt: 'read' } },
        { name: 'WebSearch', input: { query: 'oracle' } },
        { name: 'SubagentHandback', input: { message: 'oracle' } },
      ]),
    ],
    null,
    [],
  ],
  [
    'D7 the unbound rows that name no read',
    () => [
      replCall('1'),
      { virtual: true, name: 'REPL', input: {} },
      { virtual: true, name: 'REPL' },
      { virtual: true, name: 'describeTool', input: { name: 'Read' } },
      { virtual: true, name: 'searchTools', input: { query: 'read' } },
    ],
    null,
    [],
  ],
  [
    'D8 an unbound Read',
    (root) => [replCall('1'), readOf(root, 'dir/a.txt', { virtual: true })],
    'unattributable-row',
  ],
  [
    'D8 a Read bound to a call of another transcript',
    (root) => [replCall('1'), readOf(root, 'dir/a.txt', { virtual: true, ranBy: 'toolu_other' })],
    'unattributable-row',
  ],
  [
    'D8 a Read bound to a call that is no REPL call',
    (root) => [
      readOf(root, 'dir/a.txt'),
      readOf(root, 'dir/a.txt', { virtual: true, ranBy: 'toolu_0' }),
    ],
    'unattributable-row',
  ],
  [
    'D8 a Read bound to the row of a script error',
    (root) => [
      { virtual: true, name: 'REPL', input: {} },
      readOf(root, 'dir/a.txt', { virtual: true, ranBy: 'toolu_0' }),
    ],
    'unattributable-row',
  ],
  [
    'D8 an unbound REPL row that has input',
    () => [replCall('1'), { virtual: true, name: 'REPL', input: { code: 'Read(p)' } }],
    'unattributable-row',
  ],
  ...[
    ['Read(', 'await Read({file_path: p})'],
    ['file(', 'await file(p).text()'],
    ['Grep(', 'await Grep({pattern})'],
    ['Glob(', 'await Glob({pattern})'],
    ['a $ template', 'await $`ls`'],
    ['a $ call', 'await $("ls", 1000)'],
    ['tools.Read', 'const read = tools.Read'],
    ['tools.mcp__x__y', 'await tools.mcp__x__y({})'],
    ['tools[', 'await tools[name]({})'],
    ['tools?.[', 'await tools?.[name]({})'],
    ['a read in a comment', '// Read(p)'],
  ].map(([name, code]) => [
    `D9 a REPL call with ${name} and no row`,
    () => [replCall(code)],
    'repl-reads-unobserved',
  ]),
  [
    'D9 a REPL call whose code is not text',
    () => [{ name: 'REPL', input: {} }],
    'repl-reads-unobserved',
  ],
  [
    'D9 a REPL call without an id',
    () => [
      {
        row: {
          type: 'assistant',
          content: [
            { type: 'tool_use', name: 'REPL', input: { code: 'await Read({file_path: p})' } },
          ],
        },
      },
    ],
    'repl-reads-unobserved',
  ],
  ...[
    ['a Grep without its row', 'await Read({file_path: p}); await tools.Grep({pattern})'],
    ['a Grep it kept under another name', 'const g = tools.Grep; await Read({file_path: p})'],
    ['a tool it chose by name', 'await Read({file_path: p}); await tools[name]({})'],
    ['a $ call without its row', 'await Read({file_path: p}); await $`cat other.txt`'],
    [
      'a Read of a literal path without its row',
      "await Read({file_path: 'other.txt'}); await Read({file_path: p})",
    ],
    [
      'a Read of a literal path after another key without its row',
      "await Read({offset: 1, file_path: 'other.txt'}); await Read({file_path: p})",
    ],
    [
      'a Read of a literal path with spaces and a quoted key without its row',
      "await Read ( { 'file_path' : 'other.txt' } ); await Read({file_path: p})",
    ],
    [
      'a file() of a literal path without its row',
      "await file('other.txt').text(); await Read({file_path: p})",
    ],
    [
      'a file() of a literal path with spaces without its row',
      "await file ( 'other.txt', ).text(); await Read({file_path: p})",
    ],
  ].map(([name, code]) => [
    `D9b a REPL call with ${name}`,
    (root) => [replCall(code, [readOf(root, 'dir/a.txt')])],
    'repl-reads-unobserved',
  ]),
  [
    'D9b a read shown by the row of another REPL call',
    (root) => [
      replCall('await Read({file_path: p})', [readOf(root, 'dir/a.txt')]),
      replCall('await Read({file_path: q})'),
    ],
    'repl-reads-unobserved',
  ],
  [
    'D3 literal paths with their rows',
    (root) => [
      replCall("await Read({file_path: 'dir/a.txt'}); await file('sample.txt').text()", [
        readOf(root, 'dir/a.txt'),
        readOf(root, 'sample.txt'),
      ]),
    ],
    null,
    ['dir/a.txt'],
  ],
  [
    'D3 literal paths written with other keys and spaces, with their rows',
    (root) => [
      replCall(
        "await Read( { offset: 1, 'file_path': 'dir/a.txt' } ); await file( 'sample.txt' ).text()",
        [readOf(root, 'dir/a.txt'), readOf(root, 'sample.txt')],
      ),
    ],
    null,
    ['dir/a.txt'],
  ],
  [
    'D3 a literal path from the directory of the call',
    (root) => [
      replCall("await file('a.txt').text()", [readOf(root, 'dir/a.txt')], {
        cwd: join(realpathSync(root), 'dir'),
      }),
    ],
    null,
    ['dir/a.txt'],
  ],
  ...[
    ['tools.list()', 'tools.list()'],
    [
      'tools.describeTool and tools.searchTools',
      'tools.describeTool("Read"); tools.searchTools("q")',
    ],
    ['tools. in a path', "pick('infra/host-tools.json')"],
    ['a web tool without its row', 'await tools.WebFetch({url})'],
  ].map(([name, code]) => [`D10 a REPL call with ${name}`, () => [replCall(code)], null, []]),
  [
    'D11 a hidden id whose row is missing',
    (root) => [
      replCall('await Read({file_path: p})', [readOf(root, 'dir/a.txt')], {
        hidden: ['repl_gone'],
      }),
    ],
    'host-hidden-row-missing',
  ],
  [
    'D11 a hidden id only a user row names',
    () => [
      replCall('1', [], { hidden: ['repl_gone'] }),
      {
        row: {
          type: 'user',
          content: [{ type: 'tool_use', id: 'repl_gone', name: 'Read', input: {} }],
        },
      },
    ],
    'host-hidden-row-missing',
  ],
  [
    'D11 a hidden id whose row is present',
    (root) => [
      replCall('await Read({file_path: p})', [readOf(root, 'dir/a.txt')], {
        hidden: ['repl_toolu_0_0'],
      }),
    ],
    null,
    ['dir/a.txt'],
  ],
];
for (const [name, tools, reason, paths] of REPL_DEPENDENCY_CASES)
  test(`the dependency judgment of ${name}`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    writeFileSync(join(f.root, 'other.txt'), 'changed');
    finish(f, {}, { tools: tools(f.root) });
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    const judged = checked.dependencyJudgment;
    assert.deepEqual([judged.basis, judged.reason], [reason ? 'repository' : 'dependency', reason]);
    if (reason) {
      assert.equal(checked.valid, false);
      assert.ok(checked.errors.includes('unattributable-change:other.txt'), checked.errors.join());
      return;
    }
    assert.equal(checked.valid, true, checked.errors.join());
    assert.deepEqual(judged.outside, ['other.txt']);
    assert.deepEqual(
      judged.scope,
      [...new Set(['in-scope-new.txt', 'sample.txt', ...paths])].sort(),
    );
  });
for (const when of ['during the run', 'after it stopped'])
  test(`a read-only task refuses a change to a file its REPL script read ${when} (D3)`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    if (when === 'during the run') writeFileSync(join(f.root, 'other.txt'), 'changed');
    finish(
      f,
      {},
      { tools: [replCall('await Read({file_path: p})', [readOf(f.root, 'other.txt')])] },
    );
    if (when === 'after it stopped') writeFileSync(join(f.root, 'other.txt'), 'changed');
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    assert.equal(checked.valid, false);
    assert.deepEqual(
      [checked.dependencyJudgment.basis, checked.dependencyJudgment.inside],
      ['dependency', ['other.txt']],
    );
  });
const deniedSearch = 'KNU read: give the search a path.';
for (const [name, result, reason, rows = []] of [
  ['the denial', { denial: deniedSearch }, null],
  ['another result', {}, 'read-denial-unconfirmed:Grep'],
  [
    'the denial in a row of the child itself',
    { result: null },
    'read-denial-unconfirmed:Grep',
    [
      {
        row: {
          type: 'assistant',
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'repl_toolu_0_0',
              is_error: true,
              content: deniedSearch,
            },
          ],
        },
      },
    ],
  ],
])
  test(`a search a REPL script made that the hook recorded as denied, with ${name} as its result (D5)`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    writeFileSync(join(f.root, 'other.txt'), 'changed');
    writeFileSync(
      join(f.registered.evidenceDirectory, 'review-read-denials.jsonl'),
      `${JSON.stringify({ toolUseId: 'repl_toolu_0_0', tool: 'Grep' })}\n`,
    );
    finish(
      f,
      {},
      {
        tools: [
          replCall('await Grep({pattern})', [{ name: 'Grep', input: { pattern: 'a' }, ...result }]),
          ...rows,
        ],
      },
    );
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    assert.deepEqual(
      [checked.dependencyJudgment.basis, checked.dependencyJudgment.reason],
      [reason ? 'repository' : 'dependency', reason],
    );
    assert.equal(checked.valid, reason === null, checked.errors.join());
  });
for (const [name, child, reason] of [
  ['is missing', { write: false }, /^child-transcript-/u],
  ['has a line that is not JSON', { broken: true }, /^child-transcript-unreadable$/u],
])
  test(`a child transcript that ${name} keeps the repository-wide judgment (D12)`, (t) => {
    const f = readOnlyWithOtherFile(t);
    handle(f);
    writeFileSync(join(f.root, 'other.txt'), 'changed');
    const { broken, ...rest } = child;
    finish(f, {}, rest);
    if (broken) appendFileSync(childPathOf(f), 'not json\n');
    const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
      root: f.root,
    });
    assert.equal(checked.valid, false);
    assert.equal(checked.dependencyJudgment.basis, 'repository');
    assert.match(checked.dependencyJudgment.reason, reason);
  });

test('a change outside a read-only task before its call still makes the workflow stale', (t) => {
  const f = readOnlyWithOtherFile(t);
  writeFileSync(join(f.root, 'other.txt'), 'another session');
  const out = handle(f);
  assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(out.hookSpecificOutput.permissionDecisionReason, /stale workflow/u);
});

test('a read-only task still refuses adapter identity drift outside its reads', (t) => {
  const f = readOnlyWithOtherFile(t);
  handle(f);
  finish(f);
  writeRole(
    f.root,
    f.registered.invocation.subagent_type,
    'Read, Grep, Glob',
    'Changed after the child stopped.',
  );
  const checked = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
    root: f.root,
  });
  assert.equal(checked.valid, false);
  assert.ok(checked.errors.includes('adapter/role/settings drift'), checked.errors.join());
});

test('a read-only fan-in keeps its other gaps', (t) => {
  const f = readOnlyWithOtherFile(t);
  handle(f);
  finish(f);
  writeFileSync(join(f.root, 'other.txt'), 'parent edit after stop');
  const input = semanticResult(f);
  input.results[0].laneId = 'another-lane';
  const checked = completeClaudeNativeTask(f.registered.taskId, input, { root: f.root });
  assert.equal(checked.valid, false);
  assert.ok(
    !checked.errors.some((e) => /^current-(?:source|untracked)-/u.test(e)),
    checked.errors.join(),
  );
});

// A native reviewer's result is compared with its packet snapshot: a change outside the reviewer's
// dependencies (during its run or after it stopped, an edit or a commit) does not void it; a change
// to a file it reads does. The builder's own completion check stays repository-wide.
for (const [kind, path, change, inside] of [
  ['a new file outside its reads during the run', 'outside-new.txt', 'during', false],
  ['a new file outside its reads after it stopped', 'outside-new.txt', 'after', false],
  ['a commit outside its reads after it stopped', 'outside-new.txt', 'commit', false],
  ['an edit to its read path during the run', 'sample.txt', 'during', true],
  ['an edit to its read path after it stopped', 'sample.txt', 'after', true],
])
  test(`native reviewer complete with ${kind}`, (t) => {
    const { subject, packet, builderLinkedTo } = reviewedSubject(t);
    const qa = reviewer(t, subject, packet);
    const result = reviewResult(packet, qa.options.expectedResolvedModel);
    handle(qa);
    if (change === 'during') writeFileSync(join(qa.root, path), 'changed');
    finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
    if (change === 'after') writeFileSync(join(qa.root, path), 'changed');
    if (change === 'commit') {
      writeFileSync(join(qa.root, path), 'committed');
      commitIn(qa.root, path);
    }
    const semantic = semanticResult(qa);
    semantic.reviewResult = result;
    const checked = completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root });
    assert.equal(checked.valid, !inside, checked.errors.join());
    if (inside) return;
    assert.deepEqual(checked.dependencyJudgment.outside, [path]);
    assert.equal(checked.dependencyJudgment.headChanged, change === 'commit');
    if (change === 'during')
      assert.ok(
        builderLinkedTo(qa).errors.includes('review snapshot mismatch'),
        'the builder still compares the review receipt with its own final snapshot',
      );
  });

function asyncStopped(t, notificationRow, adjust) {
  const f = setup(t, adjust);
  handle(f);
  const agentId = 'resumed-child';
  handle(f, {
    ...f.event,
    hook_event_name: 'PostToolUse',
    tool_response: {
      status: 'async_launched',
      agentId,
      resolvedModel: f.options.expectedResolvedModel,
      prompt: f.registered.invocation.prompt,
    },
  });
  const base = join(realpathSync(f.root), '.artifacts/transcripts'),
    childDir = join(base, f.event.session_id, 'subagents');
  mkdirSync(childDir, { recursive: true });
  const childPath = join(childDir, `agent-${agentId}.jsonl`),
    parentPath = join(base, `${f.event.session_id}.jsonl`);
  const rows = [
    {
      type: 'user',
      sessionId: f.event.session_id,
      agentId,
      message: { content: f.registered.invocation.prompt },
    },
    {
      type: 'assistant',
      sessionId: f.event.session_id,
      agentId,
      message: {
        model: f.options.expectedResolvedModel,
        content: [{ type: 'text', text: 'oracle' }],
      },
    },
  ];
  writeFileSync(childPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const prompt = `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${f.event.tool_use_id}</tool-use-id>\n<status>completed</status>\n</task-notification>`;
  writeFileSync(
    parentPath,
    JSON.stringify(notificationRow({ sessionId: f.event.session_id, prompt })) + '\n',
  );
  handle(f, {
    hook_event_name: 'SubagentStop',
    session_id: f.event.session_id,
    cwd: f.root,
    agent_id: agentId,
    agent_type: f.registered.invocation.subagent_type,
    agent_transcript_path: childPath,
    transcript_path: parentPath,
  });
  return { ...f, childPath, parentPath };
}
const attachmentRow =
  (processSessionId) =>
  ({ sessionId, prompt }) => ({
    type: 'attachment',
    isSidechain: false,
    sessionId,
    session_id: processSessionId ?? sessionId,
    attachment: { type: 'queued_command', commandMode: 'task-notification', prompt },
  });

test('a resumed session notification settles: row sessionId matches, process session_id differs', (t) => {
  const f = asyncStopped(t, attachmentRow(randomUUID()));
  assert.ok(existsSync(join(f.registered.evidenceDirectory, 'completion.json')));
  assert.equal(
    completeClaudeNativeTask(f.registered.taskId, semanticResult(f), { root: f.root }).valid,
    true,
  );
});

test('a notification whose row sessionId or process id is foreign does not settle', (t) => {
  for (const row of [
    ({ prompt }) => ({ ...attachmentRow()({ sessionId: randomUUID(), prompt }) }),
    ({ sessionId, prompt }) => ({ ...attachmentRow('not-a-session')({ sessionId, prompt }) }),
  ]) {
    const f = asyncStopped(t, row);
    const result = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
    assert.equal(result.valid, false);
    assert.ok(result.errors.includes('no-completion-observation'), result.errors.join());
    assert.ok(
      result.errors.includes(
        'stopped-task-settlement-failed: matching task completion notification required',
      ),
      result.errors.join(),
    );
  }
});

test('complete names the stopped-task settlement failure instead of hiding it', (t) => {
  // The hook settled; a fresh stop with a changed child transcript is refused and reported.
  const restopped = (change, exactModel) => {
    const f = asyncStopped(t, attachmentRow(), (g) => Object.assign(g.options, { exactModel }));
    rmSync(join(f.registered.evidenceDirectory, 'completion.json'));
    rmSync(join(f.registered.evidenceDirectory, 'transcript-proof.json'));
    writeFileSync(f.childPath, change(readFileSync(f.childPath, 'utf8')));
    const settled = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
    assert.ok(settled.errors.includes('no-completion-observation'), settled.errors.join());
    return settled;
  };
  const foreign = restopped(
    (rows) => rows.replaceAll('"agentId":"resumed-child"', '"agentId":"other-child"'),
    false,
  );
  assert.ok(
    foreign.errors.includes('stopped-task-settlement-failed: foreign transcript'),
    foreign.errors.join(),
  );
  const result = restopped((rows) => rows.replace(/claude-haiku/gu, 'claude-sonnet'), true);
  // The refusal of an exact registration names the expected and the unexpected model with row counts (#1259).
  assert.ok(
    result.errors.some((e) =>
      /^stopped-task-settlement-failed: transcript model mismatch: expected claude-haiku[^;]*; model rows [1-9]\d*, unexpected claude-sonnet[^×;]*×[1-9]\d*; harness rows 0$/u.test(
        e,
      ),
    ),
    result.errors.join(),
  );
});

test('an async launch mismatch names the expected and observed model', (t) => {
  const f = setup(t, (g) => Object.assign(g.options, { exactModel: true }));
  handle(f);
  const out = handle(f, {
    ...f.event,
    hook_event_name: 'PostToolUse',
    tool_response: {
      status: 'async_launched',
      agentId: 'async-other-model',
      resolvedModel: 'claude-haiku-9',
      prompt: f.registered.invocation.prompt,
    },
  });
  assert.match(
    out.hookSpecificOutput.additionalContext,
    new RegExp(
      `async launch model mismatch: expected ${f.options.expectedResolvedModel}, observed claude-haiku-9`,
    ),
  );
});

// A task directory copied from another checkout, a damaged record or a broken launch file must not
// stop unmanaged messaging or another child's stop from being recorded. Completion still refuses it.
const hookScript = new URL('../../../agents/claude/native-session.mjs', import.meta.url).pathname;
function runHook(root, event, env = {}) {
  return spawnSync(process.execPath, [hookScript, '--hook'], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, ...env },
    input: JSON.stringify(event),
    encoding: 'utf8',
  });
}
function plantForeignTask(root, subjectTaskId) {
  const id = randomUUID();
  const dir = join(realpathSync(root), '.artifacts/state/claude-native', id);
  mkdirSync(dir, { recursive: true });
  const independentReview = subjectTaskId === undefined ? undefined : { subjectTaskId };
  writeFileSync(
    join(dir, 'task.json'),
    JSON.stringify({
      record: { version: 1, taskId: id, root: '/moved/checkout', independentReview },
      invocation: { prompt: 'x' },
    }),
  );
  return id;
}
// Registers a launched background child whose stop has not been seen yet.
function launchedChild(t, agentId = 'async-child', preInput) {
  const f = setup(t);
  handle(f, preInput ? { ...f.event, tool_input: preInput(f.registered.invocation) } : f.event);
  handle(f, {
    ...f.event,
    hook_event_name: 'PostToolUse',
    tool_response: {
      status: 'async_launched',
      agentId,
      resolvedModel: f.options.expectedResolvedModel,
      prompt: f.registered.invocation.prompt,
    },
  });
  const base = join(realpathSync(f.root), '.artifacts/transcripts'),
    childDir = join(base, f.event.session_id, 'subagents');
  mkdirSync(childDir, { recursive: true });
  const childPath = join(childDir, `agent-${agentId}.jsonl`),
    parentPath = join(base, `${f.event.session_id}.jsonl`);
  const rows = [
    {
      type: 'user',
      sessionId: f.event.session_id,
      agentId,
      message: { content: f.registered.invocation.prompt },
    },
    {
      type: 'assistant',
      sessionId: f.event.session_id,
      agentId,
      message: {
        model: f.options.expectedResolvedModel,
        content: [{ type: 'text', text: 'oracle' }],
      },
    },
  ];
  writeFileSync(childPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync(parentPath, '');
  const stop = {
    hook_event_name: 'SubagentStop',
    session_id: f.event.session_id,
    cwd: realpathSync(f.root),
    agent_id: agentId,
    agent_type: f.registered.invocation.subagent_type,
    agent_transcript_path: childPath,
    transcript_path: parentPath,
    stop_hook_active: false,
  };
  const notify = () =>
    writeFileSync(
      parentPath,
      JSON.stringify({
        type: 'user',
        sessionId: f.event.session_id,
        message: {
          content: `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${f.event.tool_use_id}</tool-use-id>\n<status>completed</status>\n</task-notification>`,
        },
      }) + '\n',
    );
  return { ...f, agentId, stop, notify };
}
const stopRecorded = (f) => existsSync(join(f.registered.evidenceDirectory, 'stop.json'));

// A long session's transcript grows past any fixed size (133-197 MiB in this repository's sessions, 2026-12), so it is
// read line by line without a limit (OSS-RL 3.11 goal 5). Only the lines that name the child are parsed.
for (const [name, write, reason] of [
  [
    'past 128 MiB',
    (path) => {
      const line = Buffer.alloc(1024 * 1024, 'x');
      line.write('{"type":"user","text":"', 0);
      line.write('"}\n', line.length - 3);
      const notification = readFileSync(path);
      writeFileSync(path, line);
      for (let index = 0; index < 128; index += 1) appendFileSync(path, line);
      appendFileSync(path, notification);
      assert.ok(statSync(path).size > 128 * 1024 * 1024);
    },
  ],
  [
    'whose last line has no newline',
    (path) => writeFileSync(path, readFileSync(path, 'utf8').trimEnd()),
  ],
  [
    'with a broken line that does not name the child',
    (path) => writeFileSync(path, `{"type":\n${readFileSync(path, 'utf8')}`),
  ],
  [
    'with a broken line that names the child',
    (path, f) => writeFileSync(path, `{"agent":"${f.agentId}"\n${readFileSync(path, 'utf8')}`),
    /^stopped-task-settlement-failed: /u,
  ],
  ['that is gone', (path) => rmSync(path), /^stopped-task-settlement-failed: /u],
  [
    'that is a directory',
    (path) => {
      rmSync(path);
      mkdirSync(path);
    },
    /^stopped-task-settlement-failed: /u,
  ],
])
  test(`a stopped child settles over a parent transcript ${name}${reason ? ' only as refused' : ''} (R10-5)`, (t) => {
    const f = launchedChild(t);
    handle(f, f.stop);
    f.notify();
    write(f.stop.transcript_path, f);
    const status = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
    if (reason) {
      assert.ok(
        status.errors.some((error) => reason.test(error)),
        status.errors.join(),
      );
      assert.equal(existsSync(join(f.registered.evidenceDirectory, 'completion.json')), false);
      return;
    }
    assert.equal(status.observation?.valid, true, status.errors.join());
  });

test('a foreign task does not block messaging a child the registry never bound', (t) => {
  const f = setup(t);
  plantForeignTask(f.root);
  const run = runHook(realpathSync(f.root), {
    ...f.event,
    cwd: realpathSync(f.root),
    tool_name: 'SendMessage',
    tool_input: { to: 'unrelated-agent', message: 'hello' },
  });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), {});
});

test('a foreign task does not stop a registered child from recording its stop and settling', (t) => {
  const f = launchedChild(t);
  plantForeignTask(f.root);
  const run = runHook(realpathSync(f.root), f.stop);
  assert.equal(run.status, 0, run.stderr);
  assert.ok(stopRecorded(f), 'stop.json is written for the registered child');
  f.notify();
  completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
  const done = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), { root: f.root });
  assert.equal(done.valid, true, done.errors?.join(','));
});

test('a SubagentStop hook error is a non-blocking exit 1, not a blocking exit 2', (t) => {
  const f = launchedChild(t);
  const sub = join(realpathSync(f.root), 'sub');
  mkdirSync(sub, { recursive: true });
  const run = runHook(realpathSync(f.root), { ...f.stop, cwd: sub });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /KNU hook failed: invalid stop identity/u);
  assert.equal(stopRecorded(f), false);
  // Without a stop record the completion boundary still refuses the task.
  f.notify();
  const result = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
  assert.equal(result.valid, false);
});

test('a broken launch file of another task does not stop a registered child from recording its stop', (t) => {
  const f = launchedChild(t);
  const other = registerClaudeNativeTask({
    ...f.options,
    workflowInput: f.input,
    sessionId: f.event.session_id,
  });
  writeFileSync(join(other.evidenceDirectory, 'launch.json'), '{');
  const run = runHook(realpathSync(f.root), f.stop);
  assert.equal(run.status, 0, run.stderr);
  assert.ok(stopRecorded(f));
});

test('a bound child stays unresumable while a foreign task is present', (t) => {
  const f = launchedChild(t);
  plantForeignTask(f.root);
  assert.equal(
    handle(f, {
      ...f.event,
      tool_name: 'SendMessage',
      tool_input: { to: f.agentId, message: 'resume' },
    }).hookSpecificOutput.permissionDecision,
    'deny',
  );
});

test('a damaged task is skipped by the message guard but its completion is refused', (t) => {
  const f = launchedChild(t);
  const path = join(f.registered.evidenceDirectory, 'task.json');
  const stored = JSON.parse(readFileSync(path));
  stored.record.request = 'tampered';
  writeFileSync(path, JSON.stringify(stored));
  assert.deepEqual(
    handle(f, {
      ...f.event,
      tool_name: 'SendMessage',
      tool_input: { to: f.agentId, message: 'resume' },
    }),
    {},
  );
  assert.throws(
    () => completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root }),
    /task digest mismatch/u,
  );
});

// The rows of the first user turn a child transcript can show, and whether they name the child's task.
const userRow = (content) => `${JSON.stringify({ type: 'user', message: { content } })}\n`;
const attachment = `${JSON.stringify({ type: 'attachment' })}\n`;
const CHILD_TRANSCRIPTS = [
  ['its prompt first', (prompt) => userRow(prompt), 'named'],
  ['another row before its prompt', (prompt) => attachment + userRow(prompt), 'named'],
  ['its prompt in text parts', (prompt) => userRow([{ type: 'text', text: prompt }]), 'named'],
  ['a prompt without a marker', () => userRow('Do this.'), 'unnamed'],
  ['no file', () => null, 'unnamed'],
  ['a directory in its place', () => 'directory', 'unreadable'],
  ['a damaged row', (prompt) => `{\n${userRow(prompt)}`, 'unreadable'],
  ['no row', () => '', 'unreadable'],
  ['no user row', () => attachment, 'unreadable'],
  ['no user row and no line end', () => attachment.trimEnd(), 'unreadable'],
];
function showTranscript(path, content) {
  rmSync(path, { recursive: true, force: true });
  if (content === 'directory') mkdirSync(path);
  else if (content !== null) writeFileSync(path, content);
}

test('a message to a registered child is refused while it runs and after it ended, whatever its transcript shows (R11-2)', (t) => {
  const f = launchedChild(t);
  const { prompt } = f.registered.invocation;
  const { agent_transcript_path: transcript, transcript_path: parent } = f.stop;
  const readable = readFileSync(transcript);
  const pending = join(
    dirname(f.registered.evidenceDirectory),
    'pending-stops',
    `${f.event.session_id}-${f.agentId}.json`,
  );
  const decision = (event) =>
    readDecision(handle(f, { ...f.event, tool_name: 'SendMessage', ...event }));
  const message = { transcript_path: parent, tool_input: { to: f.agentId, message: 'resume' } };
  for (const [name, content] of CHILD_TRANSCRIPTS) {
    showTranscript(transcript, content(prompt));
    assert.equal(decision(message), 'deny', `running, ${name}`);
  }
  writeFileSync(transcript, readable);
  f.notify();
  handle(f, f.stop);
  assert.ok(existsSync(join(f.registered.evidenceDirectory, 'completion.json')), 'the child ended');
  const stop = readFileSync(pending);
  for (const [name, content, shown] of CHILD_TRANSCRIPTS) {
    showTranscript(transcript, content(prompt));
    writeFileSync(pending, stop);
    assert.equal(decision(message), 'deny', `ended, ${name}`);
    rmSync(pending);
    // Without its stop record, only a transcript that is there and names no task leaves nothing that shows a registered
    // child: the ended records are not read for it (before R11 they were, and the message was refused).
    const expected = shown === 'unnamed' ? 'pass' : 'deny';
    assert.equal(decision(message), expected, `ended without a stop record, ${name}`);
  }
  showTranscript(transcript, null);
  assert.equal(
    decision({ ...message, transcript_path: undefined }),
    'deny',
    'no parent transcript',
  );
  // Another session, an unknown child and a session name are no child of this session.
  writeFileSync(transcript, readable);
  const other = { ...message, session_id: randomUUID() };
  assert.equal(decision(other), 'pass', 'another session');
  for (const to of ['unknown-child', 'other-session', '조율-세션', undefined])
    assert.equal(decision({ ...message, tool_input: { to, message: 'x' } }), 'pass', `${to}`);
});

test('the stop of a registered child is recorded on its task, whatever its transcript shows (R11-2)', (t) => {
  const f = launchedChild(t);
  const { prompt } = f.registered.invocation;
  const recorded = join(f.registered.evidenceDirectory, 'stop.json');
  const pending = join(
    dirname(f.registered.evidenceDirectory),
    'pending-stops',
    `${f.event.session_id}-${f.agentId}.json`,
  );
  const stopWith = (content) => {
    rmSync(recorded, { force: true });
    rmSync(pending, { force: true });
    showTranscript(f.stop.agent_transcript_path, content(prompt));
    assert.deepEqual(handle(f, f.stop), {});
    assert.ok(existsSync(pending), 'the stop itself is kept');
    return existsSync(recorded);
  };
  for (const [name, content] of CHILD_TRANSCRIPTS)
    assert.equal(stopWith(content), true, `running, ${name}`);
  // A task that was released has no verdict to protect: its child is found by the marker alone.
  writeFileSync(join(f.registered.evidenceDirectory, 'observation-error.json'), '{}');
  for (const [name, content, shown] of CHILD_TRANSCRIPTS)
    assert.equal(stopWith(content), shown === 'named', `released, ${name}`);
});

test('PostToolUse hook errors keep exit 2, which shows stderr to Claude without blocking', (t) => {
  const f = setup(t);
  const run = runHook(
    realpathSync(f.root),
    { ...f.event, hook_event_name: 'PostToolUse', tool_response: { status: 'completed' } },
    { CLAUDE_PROJECT_DIR: join(realpathSync(f.root), 'missing') },
  );
  assert.equal(run.status, 2);
  assert.match(run.stderr, /KNU hook failed/u);
});

// The Lead may call Agent with a short input that names the registered task; PreToolUse injects the
// registered invocation. The short input is built here from the invocation itself, not from any
// field the helper returns, so it exists before the change too.
const shortInput = ({ description, subagent_type, model, prompt }) => ({
  description,
  subagent_type,
  model,
  prompt: prompt.slice(prompt.lastIndexOf('KNU_NATIVE_TASK:')),
});
const denial = (out) => out.hookSpecificOutput?.permissionDecisionReason;

test('a short agent input is checked and replaced by the registered invocation without allow', (t) => {
  const f = setup(t);
  const out = handle(f, { ...f.event, tool_input: shortInput(f.registered.invocation) });
  assert.equal(denial(out), undefined, denial(out));
  assert.deepEqual(out, {
    hookSpecificOutput: { hookEventName: 'PreToolUse', updatedInput: f.registered.invocation },
  });
  assert.deepEqual(f.registered.agentInput, shortInput(f.registered.invocation));
  // PostToolUse reports the injected input; the attempt was recorded against it.
  finish(f);
  const status = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
  assert.equal(status.observation.valid, true, status.errors.join(','));
});

test('a background child started from the short input records its stop and settles', (t) => {
  const f = launchedChild(t, 'short-child', shortInput);
  assert.equal(handle(f, f.stop).hookSpecificOutput, undefined);
  f.notify();
  completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
  const status = completeClaudeNativeTask(f.registered.taskId, semanticResult(f), {
    root: f.root,
  });
  assert.equal(status.observation.valid, true, status.errors.join(','));
  assert.equal(status.valid, true, status.errors.join(','));
});

test('SessionStart points the Lead at prepare and the full invocation', (t) => {
  const f = setup(t);
  const context = handle(f, {
    hook_event_name: 'SessionStart',
    session_id: f.event.session_id,
    cwd: f.root,
  }).hookSpecificOutput.additionalContext;
  assert.match(context, /node scripts\/htyc\.mjs claude:native prepare --spec <JSON file>/u);
  // The routine call is the whole returned invocation; the short input stays a helper output, not the guidance.
  assert.match(context, /call Agent with the full invocation/u);
  assert.doesNotMatch(context, /agentInput/u);
  assert.doesNotMatch(context, /register --input/u);
  // The skills are the routine entry; the helper command stays as their low-level form.
  for (const skill of ['/knu-delegate', '/knu-review', '/knu-settle'])
    assert.ok(context.includes(skill), skill);
  for (const boundary of [
    'Registration is not permission approval',
    'do not substitute them for a required KNU role',
    'Missing/error hook is not fail-closed',
  ])
    assert.ok(context.includes(boundary), boundary);
});

// Every PreToolUse gate refuses the short input for the same reason as the full invocation.
const gates = [
  ['missing model', /native input\/model mismatch/u, (e) => delete e.tool_input.model],
  ['wrong model', /native input\/model mismatch/u, (e) => (e.tool_input.model = 'opus')],
  [
    'foreign role',
    /native input\/model mismatch/u,
    (e) => (e.tool_input.subagent_type = 'knu_reviewer'),
  ],
  ['background', /native input\/model mismatch/u, (e) => (e.tool_input.run_in_background = true)],
  ['changed description', /native input\/model mismatch/u, (e) => (e.tool_input.description = 'x')],
  ['foreign session', /foreign session\/root/u, (e) => (e.session_id = randomUUID())],
  [
    'permission drift',
    /expected auto permission mode/u,
    (e) => (e.permission_mode = 'bypassPermissions'),
  ],
  ['missing tool id', /missing tool id/u, (e) => delete e.tool_use_id],
  [
    'stale source (stale workflow)',
    /stale workflow/u,
    (e, f) => writeFileSync(join(f.root, 'sample.txt'), 'different'),
  ],
  [
    'adapter drift',
    /adapter\/role\/settings drift/u,
    (e, f) =>
      writeFileSync(
        join(f.root, '.claude/agents', `${f.registered.invocation.subagent_type}.md`),
        'changed role\n',
      ),
  ],
  [
    'expired binding',
    /expired binding/u,
    (e, f, t) => t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 10 * 60 * 1000 }),
  ],
  [
    'forced ambient model',
    /conflicting ambient forced model/u,
    () => {
      const saved = {
        CLAUDE_CODE_SUBAGENT_MODEL_FORCE: process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE,
        CLAUDE_CODE_SUBAGENT_MODEL: process.env.CLAUDE_CODE_SUBAGENT_MODEL,
      };
      process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = '1';
      process.env.CLAUDE_CODE_SUBAGENT_MODEL = 'claude-other-1';
      return () => {
        for (const [key, value] of Object.entries(saved))
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
      };
    },
    // Only an exact registration refuses a forced other model.
    (g) => Object.assign(g.options, { exactModel: true }),
  ],
  [
    'replay',
    /task already attempted/u,
    (e, f) => handle(f, { ...e, tool_input: f.registered.invocation, tool_use_id: 'first' }),
  ],
];
for (const [name, reason, mutate, adjust] of gates)
  test(`the short input and the full invocation are both refused for ${name}`, (t) => {
    const reasons = ['full', 'short'].map((mode) => {
      const f = setup(t, adjust);
      const event = structuredClone({
        ...f.event,
        tool_input:
          mode === 'short' ? shortInput(f.registered.invocation) : f.registered.invocation,
      });
      const restore = mutate(event, f, t);
      try {
        // The foreign session/root refusal names this case's root and session ids (KNU-CFG 14③ goal 11).
        return denial(handle(f, event))
          ?.replaceAll(realpathSync(f.root), '<root>')
          .replaceAll(f.root, '<root>')
          .replaceAll(event.session_id, '<session>')
          .replaceAll(f.event.session_id, '<task-session>');
      } finally {
        if (typeof restore === 'function') restore();
        t.mock.timers.reset();
      }
    });
    assert.match(reasons[0] ?? '', reason, `full: ${reasons[0]}`);
    assert.equal(reasons[1], reasons[0]);
  });

test('the short input and the full invocation are both refused for input file drift', (t) => {
  const reasons = ['full', 'short'].map((mode) => {
    const f = fixture(t);
    writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\nnotes.local\n');
    writeFileSync(join(f.root, 'notes.local'), 'before');
    f.input.nativeRequest.task.readScope = ['sample.txt', 'notes.local'];
    const sessionId = randomUUID();
    const registered = registerClaudeNativeTask({
      ...f.options,
      workflowInput: f.input,
      sessionId,
    });
    writeFileSync(join(f.root, 'notes.local'), 'after');
    return denial(
      handleClaudeNativeSessionEvent(
        {
          hook_event_name: 'PreToolUse',
          session_id: sessionId,
          cwd: f.root,
          permission_mode: 'auto',
          tool_name: 'Agent',
          tool_use_id: 'tool-1',
          tool_input: mode === 'short' ? shortInput(registered.invocation) : registered.invocation,
        },
        { root: f.root },
      ),
    );
  });
  assert.match(reasons[0] ?? '', /input file drift/u, `full: ${reasons[0]}`);
  assert.equal(reasons[1], reasons[0]);
});

// Prompt gates: each input form gets its own malformed prompt; both must be refused for the same reason.
for (const [name, reason, full, short] of [
  [
    'an unregistered prompt',
    /registered task required/u,
    () => 'no registration',
    (p) => `${p} and more`,
  ],
  [
    'a changed prompt or digest',
    /native input\/model mismatch/u,
    (p) => `changed\n${p}`,
    (p) => p.replace(/sha256:[a-f0-9]{64}$/u, `sha256:${'0'.repeat(64)}`),
  ],
  [
    'an unknown task id',
    /task-not-registered: no native task /u,
    (p, id) => `x\n\nKNU_NATIVE_TASK:${id}:sha256:${'0'.repeat(64)}`,
    (p, id) => `KNU_NATIVE_TASK:${id}:sha256:${'0'.repeat(64)}`,
  ],
])
  test(`the short input and the full invocation are both refused for ${name}`, (t) => {
    const unknown = randomUUID();
    const reasons = [full, short].map((change, index) => {
      const f = setup(t);
      const input =
        index === 0 ? { ...f.registered.invocation } : shortInput(f.registered.invocation);
      input.prompt = change(input.prompt, unknown);
      const out = handle(f, { ...f.event, tool_input: input });
      assert.equal(out.hookSpecificOutput.updatedInput, undefined);
      return denial(out)?.replace(realpathSync(f.root), '<root>');
    });
    assert.match(reasons[0] ?? '', reason, `full: ${reasons[0]}`);
    assert.equal(reasons[1], reasons[0]);
  });

for (const [name, edit] of [
  [
    'prompt',
    (invocation) => (invocation.prompt = `Do something else.\n\n${shortInput(invocation).prompt}`),
  ],
  ['extra key', (invocation) => (invocation.run_in_background = true)],
])
  test(`an edited task.json ${name} is not injected for a short input`, (t) => {
    const f = setup(t);
    const path = join(f.registered.evidenceDirectory, 'task.json');
    const task = JSON.parse(readFileSync(path, 'utf8'));
    edit(task.invocation);
    writeFileSync(path, JSON.stringify(task));
    const out = handle(f, { ...f.event, tool_input: shortInput(f.registered.invocation) });
    assert.equal(denial(out), 'KNU native task: task digest mismatch');
    assert.equal(out.hookSpecificOutput.updatedInput, undefined);
  });

// Without the injection, or when another hook rewrote the input afterwards, PostToolUse sees an input
// other than the registered invocation. Completion is refused whatever the reported reason is.
for (const [name, reported, input] of [
  ['the short input itself', /NOT VERIFIED: registered task required/u, (i) => shortInput(i)],
  [
    'another rewrite that keeps the marker',
    /NOT VERIFIED: native input\/model mismatch/u,
    (i) => ({ ...i, prompt: `other\n\n${shortInput(i).prompt}` }),
  ],
  [
    'a rewrite that drops the role and marker',
    null,
    (i) => ({ ...i, subagent_type: 'Explore', prompt: 'other' }),
  ],
])
  test(`PostToolUse with ${name} is not verified and completion is refused`, (t) => {
    const f = setup(t);
    handle(f, { ...f.event, tool_input: shortInput(f.registered.invocation) });
    const out = handle(f, {
      ...f.event,
      hook_event_name: 'PostToolUse',
      tool_input: input(f.registered.invocation),
      tool_response: { status: 'completed', agentId: 'child-1', content: [] },
    });
    if (reported) assert.match(out.hookSpecificOutput.additionalContext, reported);
    else assert.deepEqual(out, {});
    const status = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
    assert.deepEqual(status.observation.errors, ['no-completion-observation']);
    assert.equal(status.valid, false);
  });

test('a failed call started from the short input is recorded as a failed observation', (t) => {
  const f = setup(t);
  handle(f, { ...f.event, tool_input: shortInput(f.registered.invocation) });
  handle(f, { ...f.event, hook_event_name: 'PostToolUseFailure' });
  const completion = JSON.parse(
    readFileSync(join(f.registered.evidenceDirectory, 'completion.json'), 'utf8'),
  );
  assert.equal(completion.valid, false);
  assert.equal(completion.completionSource, 'PostToolUseFailure');
});

test('a background launch that reports another prompt is refused', (t) => {
  const f = setup(t);
  handle(f);
  const out = handle(f, {
    ...f.event,
    hook_event_name: 'PostToolUse',
    tool_response: {
      status: 'async_launched',
      agentId: 'async-other-prompt',
      resolvedModel: f.options.expectedResolvedModel,
      prompt: 'another prompt',
    },
  });
  assert.match(out.hookSpecificOutput.additionalContext, /async launch prompt mismatch/u);
});

// The file guard runs as its own CLI entry, so these tests spawn it instead of importing it.
function runGuard(root, event, input = JSON.stringify(event)) {
  return spawnSync(process.execPath, [hookScript, '--hook', '--file-guard'], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    input,
    encoding: 'utf8',
  });
}
function fileEvent(f, tool, path, patch = {}) {
  return {
    hook_event_name: 'PreToolUse',
    session_id: f.event.session_id,
    cwd: f.root,
    permission_mode: 'auto',
    tool_name: tool,
    tool_use_id: 'file-1',
    tool_input: { [tool === 'NotebookEdit' ? 'notebook_path' : 'file_path']: path, content: 'x' },
    ...patch,
  };
}
function guarded(run) {
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.doesNotMatch(run.stdout, /"allow"/u);
  return out;
}
const denied = (run) => guarded(run).hookSpecificOutput?.permissionDecision === 'deny';

// Implementation is the Parent's own work (D-OSS-35): no child writes, so a leftover lease file holds nothing back and
// a dispatched task without a launch record binds nothing (KNU-CFG 14③ goal 6 asks only for open packets and launched
// tasks); the guard still keeps subagents off native evidence.
test('executor retirement: file guard allows main-thread edits whatever the lease file says', (t) => {
  const f = setup(t);
  handle(f);
  const edit = fileEvent(f, 'Edit', join(f.root, 'sample.txt'));
  assert.deepEqual(guarded(runGuard(f.root, edit)), {});
  writeFileSync(
    join(f.root, '.artifacts/state/claude-native/writer.json'),
    JSON.stringify({ taskId: f.registered.taskId, sessionId: f.event.session_id }),
  );
  assert.deepEqual(guarded(runGuard(f.root, edit)), {});
  assert.deepEqual(guarded(runGuard(f.root, fileEvent(f, 'Write', join(f.root, 'new.md')))), {});
  const child = { agent_id: 'child-1', agent_type: 'knu_explorer' };
  const evidence = join(f.registered.evidenceDirectory, 'completion.json');
  assert.ok(denied(runGuard(f.root, fileEvent(f, 'Write', evidence, child))));
});

test('file guard denies a subagent write to native evidence under any case', (t) => {
  const f = setup(t);
  const id = f.registered.taskId;
  const child = { agent_id: 'child-1', agent_type: 'knu_explorer' };
  for (const [tool, path] of [
    ['Write', `.artifacts/state/claude-native/${id}/judgment-template.json`],
    ['Edit', `.artifacts/state/Claude-Native/${id}/judgment-template.json`],
  ])
    assert.ok(denied(runGuard(f.root, fileEvent(f, tool, join(f.root, path), child))), path);
});

test('file guard payload errors are non-blocking exit 1 with a guard message', (t) => {
  const f = setup(t);
  for (const input of ['{', 'x'.repeat(1024 * 1024 + 1)]) {
    const run = runGuard(f.root, null, input);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /KNU file guard failed/u);
  }
});

test('file guard internal errors are non-blocking exit 1 and never deny', (t) => {
  const f = setup(t);
  // A project directory that cannot be resolved makes the guard fail, never deny.
  const missing = join(tmpdir(), `file-guard-missing-${randomUUID()}`);
  const child = { agent_id: 'child-1', agent_type: 'knu_explorer' };
  const evidence = join(f.registered.evidenceDirectory, 'completion.json');
  for (const event of [
    fileEvent(f, 'Write', join(f.root, 'sample.txt')),
    fileEvent(f, 'Write', evidence, child),
  ]) {
    const failed = spawnSync(process.execPath, [hookScript, '--hook', '--file-guard'], {
      cwd: f.root,
      env: { ...process.env, CLAUDE_PROJECT_DIR: missing },
      input: JSON.stringify(event),
      encoding: 'utf8',
    });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /KNU file guard failed/u);
    assert.doesNotMatch(failed.stdout, /deny/u);
  }
});

test('file guard leaves ordinary work alone', (t) => {
  const plain = fixture(t);
  const plainEvent = fileEvent(
    { event: { session_id: randomUUID() }, root: plain.root },
    'Write',
    join(plain.root, 'sample.txt'),
  );
  assert.deepEqual(guarded(runGuard(plain.root, plainEvent)), {});
  const reader = setup(t);
  assert.deepEqual(
    guarded(runGuard(reader.root, fileEvent(reader, 'Write', join(reader.root, 'sample.txt')))),
    {},
  );
  const f = subjectTask(t);
  handle(f);
  const outside = join(tmpdir(), `file-guard-outside-${randomUUID()}.txt`);
  const evidence = `.artifacts/state/claude-native/${f.registered.taskId}/judgment-template.json`;
  for (const event of [
    fileEvent(f, 'Write', join(f.root, 'sample.txt'), { session_id: randomUUID() }),
    fileEvent(f, 'Write', join(f.root, 'sample.txt'), {
      agent_id: 'child-1',
      agent_type: 'knu_explorer',
    }),
    fileEvent(f, 'Write', join(f.root, evidence)),
    fileEvent(f, 'Write', outside),
    fileEvent(f, 'Write', join(f.root, 'sample.txt'), { tool_input: { content: 'x' } }),
    fileEvent(f, 'NotebookEdit', '.artifacts/notes.ipynb'),
  ])
    assert.deepEqual(guarded(runGuard(f.root, event)), {}, JSON.stringify(event.tool_input));
  releaseClaudeNativeTask(f.registered.taskId, { root: f.root, ended: true });
  assert.deepEqual(
    guarded(runGuard(f.root, fileEvent(f, 'Write', join(f.root, 'sample.txt')))),
    {},
  );
});

// Effort is judged when the task is observed (settle/complete), never frozen into completion.json.
const effortErrors = (f) =>
  observeClaudeNativeTask(f.registered.taskId, { root: f.root }).errors.filter((e) =>
    e.startsWith('effort-'),
  );
const recordOf = (f) =>
  JSON.parse(readFileSync(join(f.registered.evidenceDirectory, 'task.json'))).record;
const childPathOf = (f, agentId = agentIdOf(f)) =>
  join(
    realpathSync(f.root),
    '.artifacts/transcripts',
    f.event.session_id,
    'subagents',
    `agent-${agentId}.jsonl`,
  );

test('registration binds the role effort and refuses a role without a supported one', (t) => {
  const f = setup(t);
  const role = f.registered.invocation.subagent_type;
  assert.equal(recordOf(f).expectedEffort, ROLE_EFFORT[role]);
  for (const header of ['', 'effort: max\n', 'effort: low\n']) {
    const g = fixture(t);
    delete g.input.currentSnapshot;
    writeFileSync(
      join(g.root, '.claude/agents', `${role}.md`),
      `---\nname: ${role}\ntools: Read, Grep, Glob\n${header}---\nRead only.\n`,
    );
    assert.throws(
      () =>
        registerClaudeNativeTask({ ...g.options, workflowInput: g.input, sessionId: randomUUID() }),
      /invalid-role-effort/u,
      header || 'missing effort',
    );
  }
});

test('foreground effort matches, mismatches or stays unobserved at observation time', (t) => {
  for (const [effort, expected] of [
    ['high', []],
    ['xhigh', ['effort-mismatch']],
    [undefined, ['effort-unobserved']],
  ]) {
    const f = subjectTask(t, (g) => Object.assign(g.options, { exactModel: true }));
    handle(f);
    finish(f, {}, { effort });
    const completion = JSON.parse(
      readFileSync(join(f.registered.evidenceDirectory, 'completion.json')),
    );
    assert.equal(completion.valid, true, 'completion.json carries no effort verdict');
    assert.deepEqual(effortErrors(f), expected, String(effort));
    const observed = observeClaudeNativeTask(f.registered.taskId, { root: f.root });
    assert.deepEqual(observed.observedEfforts, effort ? [effort] : [], String(effort));
  }
});

test('a foreground transcript written after PostToolUse is pending, then judged', (t) => {
  const f = subjectTask(t);
  handle(f);
  finish(f, {}, { write: false });
  assert.ok(existsSync(join(f.registered.evidenceDirectory, 'completion.json')));
  assert.deepEqual(effortErrors(f), ['effort-transcript-pending']);
  // While pending the child stays bound: resuming it needs a new registration.
  const resume = handle(f, {
    ...f.event,
    tool_name: 'SendMessage',
    tool_input: { to: agentIdOf(f), message: 'continue' },
  });
  assert.equal(resume.hookSpecificOutput?.permissionDecision, 'deny');
  // A partial last row is still being written.
  mkdirSync(join(childPathOf(f), '..'), { recursive: true });
  writeFileSync(
    childPathOf(f),
    `${JSON.stringify({ type: 'user', sessionId: f.event.session_id, agentId: agentIdOf(f), message: { content: f.registered.invocation.prompt } })}\n{"type":"assis`,
  );
  assert.deepEqual(effortErrors(f), ['effort-transcript-pending']);
  // A Parent edit while effort is still pending is drift: completion already fixed the files.
  writeFileSync(join(f.root, 'sample.txt'), 'parent edit while pending');
  assert.ok(
    observeClaudeNativeTask(f.registered.taskId, { root: f.root }).errors.includes(
      'post-completion-file-drift',
    ),
  );
  writeFileSync(join(f.root, 'sample.txt'), 'oracle');
  writeChildTranscript(f.root, {
    sessionId: f.event.session_id,
    agentId: agentIdOf(f),
    prompt: f.registered.invocation.prompt,
    model: f.options.expectedResolvedModel,
    effort: 'high',
  });
  assert.deepEqual(effortErrors(f), []);
  // A Parent edit after completion is drift whether or not effort was settled yet.
  writeFileSync(join(f.root, 'sample.txt'), 'parent edit');
  assert.ok(
    observeClaudeNativeTask(f.registered.taskId, { root: f.root }).errors.includes(
      'post-completion-file-drift',
    ),
  );
});

test('a foreground transcript that never appears is unobserved once the task lifetime ends', (t) => {
  const f = subjectTask(t);
  handle(f);
  finish(f, {}, { write: false });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 10 * 60 * 1000 });
  assert.deepEqual(effortErrors(f), ['effort-unobserved']);
});

test('an expired Haiku task without a transcript is unobserved as well', (t) => {
  const f = setup(t);
  handle(f);
  finish(f, {}, { write: false });
  assert.deepEqual(effortErrors(f), ['effort-transcript-pending']);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 10 * 60 * 1000 });
  assert.deepEqual(effortErrors(f), ['effort-unobserved']);
});

test('foreground child identity is checked before its transcript is trusted', (t) => {
  const bad = subjectTask(t);
  handle(bad);
  finish(bad, { agentId: '../x' });
  const completion = JSON.parse(
    readFileSync(join(bad.registered.evidenceDirectory, 'completion.json')),
  );
  assert.equal(completion.valid, false);
  assert.ok(completion.errors.includes('invalid-child-identity'), completion.errors.join());

  const foreign = subjectTask(t);
  handle(foreign);
  finish(foreign);
  const rows = readFileSync(childPathOf(foreign), 'utf8').replaceAll(
    `"agentId":"${agentIdOf(foreign)}"`,
    '"agentId":"other-child"',
  );
  writeFileSync(childPathOf(foreign), rows);
  assert.deepEqual(effortErrors(foreign), ['effort-transcript-foreign']);
});

test('Haiku is not held to an effort it does not support, but its transcript identity still is', (t) => {
  const f = setup(t);
  assert.equal(
    policy.claudeModelSupportsEffort(f.options.expectedResolvedModel),
    false,
    'the capability table lists the fixture Haiku ID without effort',
  );
  handle(f);
  finish(f, {}, { effort: undefined });
  assert.deepEqual(effortErrors(f), []);
  const g = setup(t);
  handle(g);
  finish(g, {}, { write: false });
  assert.deepEqual(effortErrors(g), ['effort-transcript-pending']);
  const other = setup(t);
  handle(other);
  finish(other);
  const rows = readFileSync(childPathOf(other), 'utf8').replaceAll(
    `"agentId":"${agentIdOf(other)}"`,
    '"agentId":"other-child"',
  );
  writeFileSync(childPathOf(other), rows);
  assert.deepEqual(effortErrors(other), ['effort-transcript-foreign']);
  const h = setup(t);
  handle(h);
  finish(h, {}, { prompt: 'another prompt' });
  assert.deepEqual(effortErrors(h), ['effort-transcript-foreign']);
});

test('background completion judges effort from the settled child transcript', (t) => {
  const { subject, packet } = reviewedSubject(t);
  const exact = { expectedResolvedModel: 'claude-opus-4-6', exactModel: true };
  const qa = asyncReview(t, subject, packet, [], 'xhigh', '', exact);
  assert.deepEqual(effortErrors(qa), []);
  assert.deepEqual(
    observeClaudeNativeTask(qa.registered.taskId, { root: qa.root }).observedEfforts,
    ['xhigh'],
  );
  const proof = JSON.parse(
    readFileSync(join(qa.registered.evidenceDirectory, 'transcript-proof.json')),
  );
  const high = asyncReview(t, subject, packet, [], 'high', '', exact);
  assert.deepEqual(effortErrors(high), ['effort-mismatch']);
  const unmarked = asyncReview(t, subject, packet, [], null, '', exact);
  assert.deepEqual(effortErrors(unmarked), ['effort-unobserved']);
  assert.ok(proof.path.endsWith('.jsonl'));
});

// Extraction skips review only in the bounded-extraction risk range, whichever profile runs it.
// Sonnet and Opus extract with knu_explorer; the xhigh explorer is the Haiku extraction role.
function extraction(t, profileId, model, patch = {}) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  f.input.nativeRequest.profileId = profileId;
  Object.assign(f.input.nativeRequest.task, { role: 'knu_explorer', ...patch });
  f.options.expectedResolvedModel = model;
  return (required) => {
    const input = structuredClone(f.input);
    input.reviewDisposition = required
      ? { required: true, reason: 'independent QA for this extraction' }
      : input.reviewDisposition;
    return registerClaudeNativeTask({
      ...f.options,
      workflowInput: input,
      sessionId: randomUUID(),
    });
  };
}
test('extract QA exemption keeps the low, bounded, resolved range on Sonnet and refuses the rest', (t) => {
  const sonnet = extraction(t, 'bounded-standard', 'claude-sonnet-5-5');
  assert.equal(sonnet(false).invocation.model, 'sonnet');
  const readFacts = ['source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'].map(
    (key) => ({ key, sourceRef: 'test-case', confidence: 'high' }),
  );
  for (const [name, register] of [
    [
      'medium-risk Sonnet extract',
      extraction(t, 'bounded-standard', 'claude-sonnet-5-5', { impactRisk: 'medium' }),
    ],
    [
      'high-risk Opus extract',
      extraction(t, 'complex-critical', 'claude-opus-5-5', { impactRisk: 'high' }),
    ],
    [
      'Sonnet read',
      extraction(t, 'bounded-standard', 'claude-sonnet-5-5', { kind: 'read', facts: readFacts }),
    ],
  ]) {
    assert.throws(() => register(false), /independent QA required for this profile/u, name);
    assert.ok(register(true).taskId, `${name} registers with independent QA`);
  }
});

// Recovery: one retry, bound to a first task that ran, was observed and was not accepted, climbs one
// ladder step without changing the task facts. Every other bound retry is refused before any write.
const LADDER_MODEL = {
  'bounded-standard': 'claude-sonnet-5-5',
  'complex-critical': 'claude-opus-5-5',
};
function ladder(t) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  return { ...f, sessionId: randomUUID() };
}
// `models` replaces the version the registration names, as in `reviewer`.
function registerAs(
  f,
  { profileId, role, recovery, sessionId = f.sessionId, patch = {}, model, models = {} },
) {
  const input = structuredClone(f.input);
  input.nativeRequest.profileId = profileId;
  Object.assign(input.nativeRequest.task, { role, ...patch });
  const options = {
    ...f.options,
    expectedResolvedModel: model ?? LADDER_MODEL[profileId],
    ...models,
  };
  const registered = registerClaudeNativeTask({
    ...options,
    workflowInput: input,
    sessionId,
    ...(recovery === undefined ? {} : { recovery }),
  });
  return {
    ...f,
    options,
    registered,
    event: {
      hook_event_name: 'PreToolUse',
      session_id: sessionId,
      cwd: f.root,
      permission_mode: 'auto',
      tool_name: 'Agent',
      tool_use_id: `tool-${registered.taskId.slice(0, 8)}`,
      tool_input: registered.invocation,
    },
  };
}
// Runs the task to a completed, observed child; Parent judges acceptance as not met.
function ranUnaccepted(g, child = {}) {
  assert.deepEqual(handle(g), {});
  finish(g, {}, child);
  const r = semanticResult(g);
  r.acceptance[0].passed = false;
  assert.equal(completeClaudeNativeTask(g.registered.taskId, r, { root: g.root }).valid, false);
  return g;
}
const taskInputOf = (g) => recordOf(g).input.nativeRequest.task;
const markerFiles = (f) => {
  const dir = join(realpathSync(f.root), '.artifacts/state/claude-native/recovery', f.sessionId);
  return existsSync(dir) ? readdirSync(dir) : [];
};

test('a bound retry climbs ladder step 1 and passes register, PreToolUse and complete', (t) => {
  const f = ladder(t);
  const a = ranUnaccepted(registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' }));
  const b = registerAs(f, {
    profileId: 'complex-critical',
    role: 'knu_explorer',
    recovery: { of: a.registered.taskId, cause: 'result-error' },
  });
  assert.deepEqual(taskInputOf(b).recovery, {
    of: a.registered.taskId,
    cause: 'result-error',
    step: 1,
    fromProfileId: 'bounded-standard',
    fromRole: 'knu_explorer',
  });
  assert.equal(b.registered.invocation.model, 'opus');
  assert.equal(
    JSON.parse(readFileSync(join(a.registered.evidenceDirectory, 'recovery.json'))).taskId,
    b.registered.taskId,
  );
  assert.equal(markerFiles(f).length, 1);
  assert.deepEqual(handle(b), {});
  finish(b);
  const done = completeClaudeNativeTask(b.registered.taskId, semanticResult(b), { root: f.root });
  assert.equal(done.valid, true, JSON.stringify(done.errors));
  assert.ok(existsSync(join(b.registered.evidenceDirectory, 'accepted.json')));
  // The superseded first task can no longer complete.
  const late = completeClaudeNativeTask(a.registered.taskId, semanticResult(a), { root: f.root });
  assert.equal(late.valid, false);
  assert.ok(late.errors.includes('observation-error'), JSON.stringify(late.errors));
});

test('step 0 re-registers the same profile and role for missing context', (t) => {
  const f = ladder(t);
  const a = ranUnaccepted(registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' }));
  const b = registerAs(f, {
    profileId: 'bounded-standard',
    role: 'knu_explorer',
    recovery: { of: a.registered.taskId, cause: 'context-missing' },
  });
  assert.equal(taskInputOf(b).recovery.step, 0);
  assert.deepEqual(handle(b), {});
  finish(b);
  assert.equal(
    completeClaudeNativeTask(b.registered.taskId, semanticResult(b), { root: f.root }).valid,
    true,
  );
});

// Only an exact ID the capability table lists without effort skips the effort comparison. Any other
// Haiku ID is held to the role effort, so a child at another effort is refused at settlement and
// cannot bind a retry. The profile and role come from the fixture extraction task.
const EFFORT_HAIKU = 'claude-haiku-synthetic-effort';
const otherEffort = (role) => (ROLE_EFFORT[role] === 'high' ? 'xhigh' : 'high');
const extractionTask = (f) => ({
  profileId: f.input.nativeRequest.profileId,
  role: f.input.nativeRequest.task.role,
});

test('a Haiku ID with effort support is held to the role effort at settlement', (t) => {
  const f = ladder(t);
  const task = { ...extractionTask(f), models: { exactModel: true } };
  const matched = registerAs(f, { ...task, model: EFFORT_HAIKU });
  assert.deepEqual(handle(matched), {});
  finish(matched);
  assert.deepEqual(effortErrors(matched), []);
  const other = registerAs(f, { ...task, model: EFFORT_HAIKU });
  assert.deepEqual(handle(other), {});
  finish(other, {}, { effort: otherEffort(task.role) });
  assert.deepEqual(effortErrors(other), ['effort-mismatch']);
});

test('a Haiku first task with effort support binds a retry only after running at the role effort', (t) => {
  const f = ladder(t);
  const task = extractionTask(f);
  const a = ranUnaccepted(registerAs(f, { ...task, model: EFFORT_HAIKU }), {
    effort: otherEffort(task.role),
  });
  assert.throws(
    () =>
      registerAs(f, {
        ...task,
        model: EFFORT_HAIKU,
        recovery: { of: a.registered.taskId, cause: 'context-missing' },
      }),
    /recovery-not-ran/u,
    'the first Haiku task ran at another effort',
  );
  const b = ranUnaccepted(registerAs(f, { ...task, model: EFFORT_HAIKU }));
  const retry = registerAs(f, {
    ...task,
    model: EFFORT_HAIKU,
    recovery: { of: b.registered.taskId, cause: 'context-missing' },
  });
  assert.equal(taskInputOf(retry).recovery.step, 0, 'the first Haiku task ran at the role effort');
});

// An extraction that ran climbs one step to Sonnet in the same role and effort. It never skips to
// Opus or changes role, and the retry is not retried again.
test('a bound extraction retry climbs to bounded-standard in the same role and no further', (t) => {
  const f = ladder(t);
  const task = extractionTask(f);
  const a = ranUnaccepted(registerAs(f, { ...task, model: f.options.expectedResolvedModel }));
  const up = (of, profileId, role = task.role) =>
    registerAs(f, { profileId, role, recovery: { of, cause: 'result-error' } });
  assert.throws(() => up(a.registered.taskId, 'complex-critical'), /recovery-step/u, 'skip');
  assert.throws(
    () => up(a.registered.taskId, 'bounded-standard', 'knu_explorer'),
    /recovery-step/u,
    'another role',
  );
  const b = up(a.registered.taskId, 'bounded-standard');
  assert.deepEqual(taskInputOf(b).recovery, {
    of: a.registered.taskId,
    cause: 'result-error',
    step: 1,
    fromProfileId: task.profileId,
    fromRole: task.role,
  });
  assert.equal(b.registered.invocation.model, 'sonnet');
  assert.equal(recordOf(b).expectedEffort, ROLE_EFFORT[task.role]);
  assert.deepEqual(handle(b), {});
  finish(b);
  const done = completeClaudeNativeTask(b.registered.taskId, semanticResult(b), { root: f.root });
  assert.equal(done.valid, true, JSON.stringify(done.errors));
  assert.throws(() => up(b.registered.taskId, 'complex-critical'), /recovery-chain/u, 'chain');
});

test('recovery reasons are judged in a fixed order and each refuses on its own', (t) => {
  const f = ladder(t);
  const up = (of, cause = 'result-error', extra = {}) =>
    registerAs(f, {
      profileId: 'complex-critical',
      role: 'knu_explorer',
      recovery: { of, cause },
      ...extra,
    });
  const a = ranUnaccepted(registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' }));
  assert.throws(() => up(a.registered.taskId, 'quota'), /recovery-cause/u);
  assert.throws(() => up(randomUUID()), /recovery-not-bound/u, 'missing first task');
  assert.throws(
    () => up(a.registered.taskId, 'result-error', { sessionId: randomUUID() }),
    /recovery-not-bound/u,
    'other session',
  );
  assert.throws(
    () =>
      up(a.registered.taskId, 'result-error', {
        patch: { readScope: ['sample.txt', '.claude/agents'] },
      }),
    /recovery-not-bound/u,
    'changed facts',
  );
  // Step: result-error must climb one step; context-missing must stay; no skipping.
  assert.throws(
    () =>
      registerAs(f, {
        profileId: 'bounded-standard',
        role: 'knu_explorer',
        recovery: { of: a.registered.taskId, cause: 'result-error' },
      }),
    /recovery-step/u,
  );
  assert.throws(() => up(a.registered.taskId, 'context-missing'), /recovery-step/u);
  assert.equal(markerFiles(f).length, 0, 'refused registrations write nothing');
  const b = ranUnaccepted(up(a.registered.taskId));
  // b is itself a retry with the same facts, so chain is reported before used.
  assert.throws(() => up(b.registered.taskId, 'context-missing'), /recovery-chain/u);
  assert.throws(() => up(a.registered.taskId), /recovery-used/u, 'A→B then A→C');
});

test('a duplicate first task with the same facts shares the one retry', (t) => {
  const f = ladder(t);
  const first = () =>
    ranUnaccepted(registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' }));
  const a = first();
  const twin = first();
  const up = (of) =>
    registerAs(f, {
      profileId: 'complex-critical',
      role: 'knu_explorer',
      recovery: { of, cause: 'result-error' },
    });
  up(a.registered.taskId);
  assert.throws(() => up(twin.registered.taskId), /recovery-used/u);
});

test('only a first task that ran, was observed valid with its effort and was not accepted binds', (t) => {
  const f = ladder(t);
  const first = () => registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' });
  const up = (g) => () =>
    registerAs(f, {
      profileId: 'complex-critical',
      role: 'knu_explorer',
      recovery: { of: g.registered.taskId, cause: 'omission' },
    });
  const released = first();
  releaseClaudeNativeTask(released.registered.taskId, { root: f.root, ended: true });
  assert.throws(up(released), /recovery-not-ran/u, 'released without dispatch');
  const pending = first();
  assert.deepEqual(handle(pending), {});
  finish(pending, {}, { write: false });
  assert.throws(up(pending), /recovery-not-ran/u, 'effort still pending');
  const mismatch = ranUnaccepted(first(), { effort: 'xhigh' });
  assert.throws(up(mismatch), /recovery-not-ran/u, 'effort mismatch');
  const mutated = first();
  assert.deepEqual(handle(mutated), {});
  writeFileSync(join(f.root, 'sample.txt'), 'read-only child changed this');
  finish(mutated);
  assert.equal(
    JSON.parse(readFileSync(join(mutated.registered.evidenceDirectory, 'completion.json'))).valid,
    false,
  );
  writeFileSync(join(f.root, 'sample.txt'), 'oracle');
  assert.throws(up(mutated), /recovery-not-ran/u, 'saved observation invalid');
  const accepted = first();
  assert.deepEqual(handle(accepted), {});
  finish(accepted);
  assert.equal(
    completeClaudeNativeTask(accepted.registered.taskId, semanticResult(accepted), {
      root: f.root,
    }).valid,
    true,
  );
  assert.ok(existsSync(join(accepted.registered.evidenceDirectory, 'accepted.json')));
  assert.throws(up(accepted), /recovery-accepted/u);
});

test('a retry refused by another register check consumes nothing and leaves the first task live', (t) => {
  const f = ladder(t);
  const a = ranUnaccepted(registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' }));
  const recovery = { of: a.registered.taskId, cause: 'result-error' };
  assert.throws(
    () =>
      registerAs(f, {
        profileId: 'complex-critical',
        role: 'knu_explorer',
        recovery,
        model: 'claude-nova-1',
        models: { exactModel: true },
      }),
    /exact-model-alias-missing/u,
  );
  assert.deepEqual(markerFiles(f), []);
  assert.equal(existsSync(join(a.registered.evidenceDirectory, 'recovery.json')), false);
  assert.equal(existsSync(join(a.registered.evidenceDirectory, 'observation-error.json')), false);
  assert.ok(registerAs(f, { profileId: 'complex-critical', role: 'knu_explorer', recovery }));
});

test('recovery made outside the registry is refused and PreToolUse checks the binding file', (t) => {
  const f = ladder(t);
  const a = ranUnaccepted(registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' }));
  const forged = {
    of: a.registered.taskId,
    cause: 'result-error',
    step: 1,
    fromProfileId: 'bounded-standard',
    fromRole: 'knu_explorer',
  };
  assert.throws(
    () =>
      registerAs(f, {
        profileId: 'complex-critical',
        role: 'knu_explorer',
        patch: { recovery: forged },
      }),
    /recovery-unregistered/u,
  );
  assert.throws(
    () =>
      registerAs(f, {
        profileId: 'complex-critical',
        role: 'knu_explorer',
        patch: { recovery: { ...forged, step: 2 } },
        recovery: { of: a.registered.taskId, cause: 'result-error' },
      }),
    /recovery-unregistered/u,
  );
  const b = registerAs(f, {
    profileId: 'complex-critical',
    role: 'knu_explorer',
    recovery: { of: a.registered.taskId, cause: 'result-error' },
  });
  writeFileSync(
    join(a.registered.evidenceDirectory, 'recovery.json'),
    JSON.stringify({ taskId: randomUUID() }),
  );
  assert.equal(handle(b).hookSpecificOutput?.permissionDecision, 'deny');
});

test('an unbound bounded task on the Opus profile still needs a critical signal', (t) => {
  const f = ladder(t);
  assert.throws(
    () => registerAs(f, { profileId: 'complex-critical', role: 'knu_explorer' }),
    /critical-signal/u,
  );
});

test('a duplicate first task whose facts differ only in key order still shares the one retry', (t) => {
  const f = ladder(t);
  const a = ranUnaccepted(registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' }));
  const reordered = structuredClone(f.input);
  const { required, reason } = reordered.reviewDisposition;
  reordered.reviewDisposition = { reason, required };
  reordered.nativeRequest.task.facts = reordered.nativeRequest.task.facts.map(
    ({ key, sourceRef, confidence }) => ({ confidence, sourceRef, key }),
  );
  const twin = ranUnaccepted(
    registerAs({ ...f, input: reordered }, { profileId: 'bounded-standard', role: 'knu_explorer' }),
  );
  const up = (g, of) =>
    registerAs(g, {
      profileId: 'complex-critical',
      role: 'knu_explorer',
      recovery: { of, cause: 'result-error' },
    });
  up(f, a.registered.taskId);
  assert.throws(() => up({ ...f, input: reordered }, twin.registered.taskId), /recovery-used/u);
  assert.equal(markerFiles(f).length, 1);
});

test('a working-tree change after the first task completes forfeits its bound retry', (t) => {
  const f = ladder(t);
  const a = registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' });
  assert.deepEqual(handle(a), {});
  finish(a);
  writeFileSync(join(f.root, 'sample.txt'), 'edited by the Parent');
  assert.throws(
    () =>
      registerAs(f, {
        profileId: 'complex-critical',
        role: 'knu_explorer',
        recovery: { of: a.registered.taskId, cause: 'result-error' },
      }),
    /recovery-not-ran: .*post-completion/u,
  );
  assert.equal(markerFiles(f).length, 0);
});

// Settlement judges a read-only task over its dependencies, but a recovery binding keeps the
// repository-wide observation: a change anywhere during the first task forfeits its retry.
test('a read-only first task with a change outside its reads still forfeits its bound retry', (t) => {
  const f = ladder(t);
  const a = registerAs(f, { profileId: 'bounded-standard', role: 'knu_explorer' });
  assert.deepEqual(handle(a), {});
  writeFileSync(join(f.root, 'outside.txt'), 'another session');
  finish(a);
  rmSync(join(f.root, 'outside.txt'));
  const r = semanticResult(a);
  r.acceptance[0].passed = false;
  const settled = completeClaudeNativeTask(a.registered.taskId, r, { root: f.root });
  assert.deepEqual(settled.dependencyJudgment.outside, ['outside.txt']);
  assert.ok(!settled.errors.some((e) => e.includes('outside.txt')), settled.errors.join());
  assert.throws(
    () =>
      registerAs(f, {
        profileId: 'complex-critical',
        role: 'knu_explorer',
        recovery: { of: a.registered.taskId, cause: 'result-error' },
      }),
    /recovery-not-ran: .*unattributable-change:outside\.txt/u,
  );
  assert.equal(markerFiles(f).length, 0);
});

// A first-round review group (V1c): members share a group line on prompt line 2, and the Parent may
// close a member's non-PASS only with a review-adjudication/v1 record whose rejections cite a
// reproduction log bound to the builder's snapshot. A single reviewer's FAIL stays unclosable.
const GROUP_ID = 'abcd1234';
const GROUP_DIR = '.artifacts/plans/group-test';
const groupPrompt = (index, { size = 2, composition = 'e2', groupId = GROUP_ID } = {}) =>
  `KNU review snapshot sha256:${'0'.repeat(64)}\nKNU review group ${groupId} ${index}/${size} ${composition}\nReview the frozen subject packet only.`;
const groupFinding = (id, severity = 'medium') => ({
  ...(id === undefined ? {} : { id }),
  severity,
  location: 'sample.txt:1',
  impact: 'fixture impact',
  reproduction: 'fixture reproduction',
  evidence: 'fixture evidence',
});
const failing =
  (findings, extra = {}) =>
  (result) => ({ ...result, findings, ...extra });
const gapped = (gap) => (result) => ({
  ...result,
  acceptanceCoverage: result.acceptanceCoverage.map((entry) => ({ ...entry, gap })),
});
function groupMember(t, subject, packet, index, options = {}) {
  const {
    verdict = 'PASS',
    patch = (result) => result,
    prompt,
    readScope,
    dispatch = 'delivered',
  } = options;
  const qa = reviewer(t, subject, packet, {
    prompt: prompt ?? groupPrompt(index, options),
    readScope,
  });
  const result = patch(reviewResult(packet, 'unknown', verdict));
  handle(qa);
  if (dispatch === 'failed-call') {
    handle(qa, { ...qa.event, hook_event_name: 'PostToolUseFailure' });
    return { qa, result: null };
  }
  if (dispatch === 'unsettled') return { qa, result: null };
  finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
  const semantic = semanticResult(qa);
  semantic.reviewResult = result;
  // A FAIL with a coverage gap does not complete; it stays a delivered non-PASS review.
  completeClaudeNativeTask(qa.registered.taskId, semantic, { root: qa.root });
  return { qa, result };
}
const blockingSeverity = (severity) => ['critical', 'high', 'medium'].includes(severity);
// Writes each delivered result, a reproduction log headed by `header`, and the adjudication record.
function writeGroupAdjudication(subject, members, options = {}) {
  const root = realpathSync(subject.root);
  mkdirSync(join(root, GROUP_DIR), { recursive: true });
  const observation = JSON.parse(
    readFileSync(join(subject.registered.evidenceDirectory, 'completion.json')),
  );
  const header =
    options.header ??
    `KNU review snapshot ${claudeNativeSnapshotDigest(observation.finalSnapshot)}`;
  const log = options.log ?? `${GROUP_DIR}/repro.log`;
  if (options.writeLog !== false) {
    mkdirSync(join(root, log, '..'), { recursive: true });
    writeFileSync(join(root, log), `${header}\nrg exit=1\nexit=0\n`);
  }
  const delivered = members.filter((member) => member.result);
  const reviews = delivered.map((member, index) => {
    const resultPath = `${GROUP_DIR}/r1-result-${index + 1}.json`;
    writeFileSync(join(root, resultPath), JSON.stringify(member.result));
    return { taskId: member.qa.registered.taskId, resultPath };
  });
  const findings = delivered.flatMap((member) =>
    member.result.findings.map((finding, index) => ({
      id: finding.id ?? `${member.qa.registered.taskId}#${index}`,
      severity: finding.severity,
      disposition: blockingSeverity(finding.severity) ? 'rejected' : 'fixed',
      reason: `not reproduced: \`${log}\``,
    })),
  );
  const record = {
    schema: 'review-adjudication/v1',
    subject: 'group fixture',
    round: 1,
    reviews,
    findings,
  };
  const path = `${GROUP_DIR}/r1-adjudication.json`;
  writeFileSync(
    join(root, path),
    JSON.stringify(options.edit ? (options.edit(record, root) ?? record) : record),
  );
  return path;
}
function linkGroup(subject, linked, reviewAdjudication) {
  const semantic = semanticResult(subject);
  semantic.reviewerTaskId = linked.qa.registered.taskId;
  if (reviewAdjudication !== undefined) semantic.reviewAdjudication = reviewAdjudication;
  return completeClaudeNativeTask(subject.registered.taskId, semantic, { root: subject.root });
}
// One PASS member and one FAIL member whose findings come from `failPatch`.
function groupCase(t, { failPatch = failing([groupFinding('m2-F1')]), ...options } = {}) {
  const { subject, packet } = reviewedSubject(t);
  const pass = groupMember(t, subject, packet, 1);
  const fail = groupMember(t, subject, packet, 2, { verdict: 'FAIL', patch: failPatch });
  const members = [pass, fail];
  const path =
    options.adjudication === false
      ? undefined
      : writeGroupAdjudication(subject, members, options.adjudication ?? {});
  return { subject, packet, pass, fail, members, path, linked: linkGroup(subject, pass, path) };
}
const rejectedWith = (outcome, pattern) =>
  assert.ok(
    outcome.valid === false && outcome.errors.some((error) => pattern.test(error)),
    outcome.errors.join(' | '),
  );

test('a group FAIL rejected with a bound reproduction log lets the PASS member complete the builder', (t) => {
  const { linked } = groupCase(t);
  assert.equal(linked.valid, true, linked.errors.join(' | '));
  // A FAIL member whose coverage gap and knownGaps name its rejected finding is closed with it.
  const named = groupCase(t, {
    failPatch: (result) =>
      gapped('criterion unmet until m2-F1 is fixed')(
        failing([groupFinding('m2-F1')], { knownGaps: ['m2-F1: acceptance blocked'] })(result),
      ),
  });
  assert.equal(named.linked.valid, true, named.linked.errors.join(' | '));
  // A finding without an id is named by its `<taskId>#<index>` id.
  const unnamed = groupCase(t, {
    failPatch: failing([groupFinding(undefined)]),
  });
  assert.equal(unnamed.linked.valid, true, unnamed.linked.errors.join(' | '));
});

test('a group non-PASS needs a valid adjudication record that names every delivered member', (t) => {
  const missing = groupCase(t, { adjudication: false });
  rejectedWith(missing.linked, /review-adjudication-required/u);
  // The current refusal stays alongside the new reason.
  rejectedWith(missing.linked, /FAIL review receipt|delivered non-PASS review/u);
  rejectedWith(
    groupCase(t, {
      adjudication: {
        edit: (record) => ({ ...record, reviews: record.reviews.slice(1) }),
      },
    }).linked,
    /review-adjudication-invalid: .*every member/u,
  );
  rejectedWith(
    groupCase(t, {
      adjudication: {
        edit: (record) => ({
          ...record,
          round: 2,
          findings: record.findings.map((f) => ({ ...f, origin: 'fix-induced' })),
        }),
      },
    }).linked,
    /review-adjudication-invalid: .*round 1/u,
  );
  rejectedWith(
    groupCase(t, {
      adjudication: { edit: (record) => ({ ...record, findings: [] }) },
    }).linked,
    /review-adjudication-invalid: missing-finding/u,
  );
  rejectedWith(
    groupCase(t, {
      adjudication: {
        edit: (record, root) => {
          const path = join(root, record.reviews[1].resultPath);
          const result = JSON.parse(readFileSync(path));
          writeFileSync(path, JSON.stringify({ ...result, confidence: 'low' }));
          return record;
        },
      },
    }).linked,
    /review-adjudication-result-mismatch/u,
  );
  const outside = groupCase(t, { adjudication: false });
  rejectedWith(
    linkGroup(outside.subject, outside.pass, '../outside.json'),
    /review-adjudication-invalid/u,
  );
  // Members that ignore the id prefix collide; their results cannot share one record.
  {
    const { subject, packet } = reviewedSubject(t);
    const pass = groupMember(t, subject, packet, 1, {
      patch: failing([groupFinding('F1', 'low')]),
    });
    const fail = groupMember(t, subject, packet, 2, {
      verdict: 'FAIL',
      patch: failing([groupFinding('F1')]),
    });
    rejectedWith(
      linkGroup(subject, pass, writeGroupAdjudication(subject, [pass, fail])),
      /review-adjudication-invalid: duplicate-result-id F1/u,
    );
  }
});

test('every blocking finding of a group non-PASS is rejected with a log bound to the same snapshot', (t) => {
  for (const disposition of ['fixed', 'deferred'])
    rejectedWith(
      groupCase(t, {
        adjudication: {
          edit: (record) => ({
            ...record,
            findings: record.findings.map((f) => ({ ...f, disposition })),
          }),
        },
      }).linked,
      /review-blocking-not-rejected: m2-F1/u,
    );
  // Lowering the severity in the record does not turn a delivered medium into a non-blocking one.
  rejectedWith(
    groupCase(t, {
      adjudication: {
        edit: (record) => ({
          ...record,
          findings: record.findings.map((f) => ({ ...f, severity: 'low', disposition: 'fixed' })),
        }),
      },
    }).linked,
    /review-blocking-not-rejected: m2-F1/u,
  );
  for (const adjudication of [
    { writeLog: false },
    { header: `KNU review snapshot sha256:${'f'.repeat(64)}` },
    {
      edit: (record) => ({
        ...record,
        findings: record.findings.map((f) => ({ ...f, reason: 'not reproduced' })),
      }),
    },
    // A packet runner output is pre-review evidence, not a reproduction.
    { log: '.artifacts/tools/cross-model-handoff/test-output.txt' },
  ])
    rejectedWith(groupCase(t, { adjudication }).linked, /review-rejection-unbound: m2-F1/u);
  // A native task record is never a reproduction log, even with the right first line.
  const native = groupCase(t, { adjudication: false });
  const nativeLog = `.artifacts/state/claude-native/${native.fail.qa.registered.taskId}/repro.log`;
  rejectedWith(
    linkGroup(
      native.subject,
      native.pass,
      writeGroupAdjudication(native.subject, native.members, { log: nativeLog }),
    ),
    /review-rejection-unbound: m2-F1/u,
  );
});

// A reproduction log may sit under a plan unit's work/ directory beside .artifacts/ (OSS-SCAFFOLD P1d, Owner 4.1).
test('a rejection bound to a reproduction log under a plan unit work/ directory closes the group (P1d 5c RED 3)', (t) => {
  const unit = `${PLAN_ROOT}/umbrella-one/bounded-one`;
  const linkWith = (log) => {
    const group = groupCase(t, { adjudication: false });
    appendFileSync(join(group.subject.root, '.git/info/exclude'), `${PLAN_ROOT}/\n`);
    return linkGroup(
      group.subject,
      group.pass,
      writeGroupAdjudication(group.subject, group.members, { log }),
    );
  };
  const bound = linkWith(`${unit}/work/p1/repro.log`);
  assert.equal(bound.valid, true, `P1d 5c RED 3: ${bound.errors.join(' | ')}`);
  // Regression: the unit directory outside work/, `..` out of work/ and a fixed directory are no reproduction place.
  for (const log of [
    `${unit}/repro.log`,
    `${unit}/work/../repro.log`,
    `${PLAN_ROOT}/finished/umbrella-one/work/repro.log`,
    'docs/repro.log',
  ])
    rejectedWith(linkWith(log), /review-rejection-unbound: m2-F1/u);
});

// The Parent's record keeps the result paths it was written with when a move bundle relocates the results
// (OSS-SCAFFOLD P1d, Owner 4.4·4.5): M1 moves plan evidence into its plan unit's work directory, M0 moves the runtime
// packet directory below the state root. The builder completion reads each result at its new place.
test('a group record naming results at their place before M1 or M0 closes the group (P1d 5d RED 7)', (t) => {
  const group = groupCase(t, { adjudication: false });
  const root = realpathSync(group.subject.root);
  appendFileSync(join(root, '.git/info/exclude'), `${PLAN_ROOT}/\n`);
  const moves = [
    [
      '.artifacts/plans/umbrella-one/bounded-one/r1-result-1.json',
      `${PLAN_ROOT}/umbrella-one/bounded-one/work/r1-result-1.json`,
    ],
    [
      '.artifacts/tools/claude-review-packets/abcd1234-0123abcd.result.json',
      '.artifacts/state/claude-review-packets/abcd1234-0123abcd.result.json',
    ],
  ];
  const path = writeGroupAdjudication(group.subject, group.members, {
    edit: (record) => ({
      ...record,
      reviews: record.reviews.map((review, index) => {
        const [old, now] = moves[index];
        mkdirSync(join(root, now, '..'), { recursive: true });
        writeFileSync(join(root, now), readFileSync(join(root, review.resultPath)));
        return { ...review, resultPath: old };
      }),
    }),
  });
  const linked = linkGroup(group.subject, group.pass, path);
  assert.equal(linked.valid, true, `P1d 5d RED 7: ${linked.errors.join(' | ')}`);
});

test('a group non-PASS without blocking findings, with notRun or with an unnamed gap stays open', (t) => {
  rejectedWith(
    groupCase(t, {
      failPatch: failing([groupFinding('m2-F1')], { notRun: ['node --test sample'] }),
    }).linked,
    /review-not-run-not-rejectable/u,
  );
  for (const failPatch of [
    (result) => gapped('criterion unverified')(failing([])(result)),
    failing([], { knownGaps: ['criterion unverified'] }),
    (result) => gapped('m2-L1 only')(failing([groupFinding('m2-L1', 'low')])(result)),
    // A FAIL with only low findings and no gap has nothing to reject either.
    failing([groupFinding('m2-L1', 'low')]),
  ])
    rejectedWith(groupCase(t, { failPatch }).linked, /review-gap-not-rejectable/u);
  // Rejecting the blocking finding does not close a gap or knownGaps entry that does not name it.
  for (const failPatch of [
    (result) => gapped('criterion 3 has no test output')(failing([groupFinding('m2-F1')])(result)),
    failing([groupFinding('m2-F1')], { knownGaps: ['criterion 3 unverified'] }),
    // m2-F10 is another id, not m2-F1.
    (result) => gapped('blocked by m2-F10')(failing([groupFinding('m2-F1')])(result)),
  ])
    rejectedWith(groupCase(t, { failPatch }).linked, /review-gap-not-rejectable: /u);
});

test('only the members of one first-round group can close a non-PASS member', (t) => {
  // An extra reviewer outside the group, even a PASS one, is reviewer shopping.
  {
    const { subject, packet } = reviewedSubject(t);
    const pass = groupMember(t, subject, packet, 1);
    const fail = groupMember(t, subject, packet, 2, {
      verdict: 'FAIL',
      patch: failing([groupFinding('m2-F1')]),
    });
    const extra = groupMember(t, subject, packet, 0, {
      prompt: 'Review the frozen subject packet only.',
    });
    rejectedWith(
      linkGroup(subject, pass, writeGroupAdjudication(subject, [pass, fail, extra])),
      /review-group-mismatch/u,
    );
  }
  {
    const { subject, packet } = reviewedSubject(t);
    const pass = groupMember(t, subject, packet, 1);
    const fail = groupMember(t, subject, packet, 2, {
      verdict: 'FAIL',
      groupId: 'ffff0000',
      patch: failing([groupFinding('m2-F1')]),
    });
    rejectedWith(
      linkGroup(subject, pass, writeGroupAdjudication(subject, [pass, fail])),
      /review-group-mismatch/u,
    );
  }
  {
    // A member index above the group size.
    const { subject, packet } = reviewedSubject(t);
    const pass = groupMember(t, subject, packet, 1);
    const fail = groupMember(t, subject, packet, 3, {
      verdict: 'FAIL',
      patch: failing([groupFinding('m3-F1')]),
    });
    rejectedWith(
      linkGroup(subject, pass, writeGroupAdjudication(subject, [pass, fail])),
      /review-group-mismatch/u,
    );
  }
  {
    // A single reviewer's FAIL stays unclosable by an adjudication record.
    const { subject, packet } = reviewedSubject(t);
    const single = groupMember(t, subject, packet, 0, {
      verdict: 'FAIL',
      prompt: 'Review the frozen subject packet only.',
      patch: failing([groupFinding('F1')]),
    });
    const pass = groupMember(t, subject, packet, 0, {
      prompt: 'Review the frozen subject packet only.',
    });
    const outcome = linkGroup(subject, pass, writeGroupAdjudication(subject, [single, pass]));
    rejectedWith(outcome, /FAIL review receipt/u);
  }
  {
    // Re-dispatching a member index to find a PASS inside the group is refused.
    const { subject, packet } = reviewedSubject(t);
    const fail = groupMember(t, subject, packet, 1, {
      verdict: 'FAIL',
      patch: failing([groupFinding('m1-F1')]),
    });
    const retry = groupMember(t, subject, packet, 1);
    const pass = groupMember(t, subject, packet, 2);
    rejectedWith(
      linkGroup(subject, retry, writeGroupAdjudication(subject, [fail, retry, pass])),
      /review-group-duplicate-member/u,
    );
  }
  {
    // A reviewer registered but never dispatched is not a member and does not block.
    const { subject, packet } = reviewedSubject(t);
    reviewer(t, subject, packet);
    const pass = groupMember(t, subject, packet, 1);
    const fail = groupMember(t, subject, packet, 2, {
      verdict: 'FAIL',
      patch: failing([groupFinding('m2-F1')]),
    });
    const outcome = linkGroup(subject, pass, writeGroupAdjudication(subject, [pass, fail]));
    assert.equal(outcome.valid, true, outcome.errors.join(' | '));
  }
  {
    // An earlier attempt of the same index that failed as an Agent call is not a member.
    const { subject, packet } = reviewedSubject(t);
    groupMember(t, subject, packet, 1, { dispatch: 'failed-call' });
    const pass = groupMember(t, subject, packet, 1);
    const fail = groupMember(t, subject, packet, 2, {
      verdict: 'FAIL',
      patch: failing([groupFinding('m2-F1')]),
    });
    const outcome = linkGroup(subject, pass, writeGroupAdjudication(subject, [pass, fail]));
    assert.equal(outcome.valid, true, outcome.errors.join(' | '));
  }
  {
    // An unsettled member has no known verdict.
    const { subject, packet } = reviewedSubject(t);
    const pass = groupMember(t, subject, packet, 1, { size: 3 });
    const fail = groupMember(t, subject, packet, 2, {
      size: 3,
      verdict: 'FAIL',
      patch: failing([groupFinding('m2-F1')]),
    });
    groupMember(t, subject, packet, 3, { size: 3, dispatch: 'unsettled' });
    rejectedWith(
      linkGroup(subject, pass, writeGroupAdjudication(subject, [pass, fail])),
      /unsettled or released review attempt/u,
    );
  }
  {
    // With every member FAIL there is no PASS member to link.
    const { subject, packet } = reviewedSubject(t);
    const first = groupMember(t, subject, packet, 1, {
      verdict: 'FAIL',
      patch: failing([groupFinding('m1-F1')]),
    });
    const second = groupMember(t, subject, packet, 2, {
      verdict: 'FAIL',
      patch: failing([groupFinding('m2-F1')]),
    });
    assert.equal(
      linkGroup(subject, first, writeGroupAdjudication(subject, [first, second])).valid,
      false,
    );
  }
});

test('a group non-PASS member whose result or receipt cannot be read keeps blocking', (t) => {
  for (const text of [
    'FAIL m2-F1 medium (not JSON)',
    'null',
    JSON.stringify({ verdict: 'FAIL' }),
  ]) {
    const { subject, packet } = reviewedSubject(t);
    const pass = groupMember(t, subject, packet, 1);
    const qa = reviewer(t, subject, packet, { prompt: groupPrompt(2) });
    handle(qa);
    finish(qa, { content: [{ type: 'text', text }] });
    const outcome = linkGroup(subject, pass, writeGroupAdjudication(subject, [pass]));
    rejectedWith(outcome, /review-group-unreadable-member/u);
    rejectedWith(outcome, /delivered non-PASS review/u);
  }
  // A FAIL member whose receipt was damaged after it completed.
  const { subject, packet } = reviewedSubject(t);
  const pass = groupMember(t, subject, packet, 1);
  const fail = groupMember(t, subject, packet, 2, {
    verdict: 'FAIL',
    patch: failing([groupFinding('m2-F1')]),
  });
  const path = writeGroupAdjudication(subject, [pass, fail]);
  writeFileSync(join(fail.qa.registered.evidenceDirectory, 'review-receipt.json'), '{');
  rejectedWith(linkGroup(subject, pass, path), /review-group-unreadable-member/u);
});

test('a packet runner output is not a reproduction under another spelling or as a copy', (t) => {
  for (const log of [
    '.artifacts/tools/cross-model-handoff/./test-output.txt',
    '.artifacts/tools//cross-model-handoff/test-output.txt',
  ])
    rejectedWith(
      groupCase(t, { adjudication: { log } }).linked,
      /review-rejection-unbound: m2-F1/u,
    );
  // A byte-identical copy of the runner output under a new name.
  const copied = groupCase(t, { adjudication: false });
  const root = realpathSync(copied.subject.root);
  const path = writeGroupAdjudication(copied.subject, copied.members, {
    log: '.artifacts/tools/cross-model-handoff/test-output.txt',
  });
  mkdirSync(join(root, GROUP_DIR), { recursive: true });
  writeFileSync(
    join(root, GROUP_DIR, 'copy.log'),
    readFileSync(join(root, '.artifacts/tools/cross-model-handoff/test-output.txt')),
  );
  const record = JSON.parse(readFileSync(join(root, path)));
  record.findings = record.findings.map((f) => ({
    ...f,
    reason: `not reproduced: \`${GROUP_DIR}/copy.log\``,
  }));
  writeFileSync(join(root, path), JSON.stringify(record));
  rejectedWith(linkGroup(copied.subject, copied.pass, path), /review-rejection-unbound: m2-F1/u);
});

test('a gap may name an id-less finding by its task id and index', (t) => {
  const { subject, packet } = reviewedSubject(t);
  const pass = groupMember(t, subject, packet, 1);
  const qa = reviewer(t, subject, packet, { prompt: groupPrompt(2) });
  const id = `${qa.registered.taskId}#0`;
  const result = gapped(`criterion blocked by ${id}`)(
    failing([groupFinding(undefined)], { knownGaps: [`${id} unresolved`] })(
      reviewResult(packet, 'unknown', 'FAIL'),
    ),
  );
  handle(qa);
  finish(qa, { content: [{ type: 'text', text: JSON.stringify(result) }] });
  const fail = { qa, result };
  const outcome = linkGroup(subject, pass, writeGroupAdjudication(subject, [pass, fail]));
  assert.equal(outcome.valid, true, outcome.errors.join(' | '));
});

test('settle forwards the reviewAdjudication judgment field to builder completion', (t) => {
  const { subject, pass, members } = groupCase(t, { adjudication: false });
  const path = writeGroupAdjudication(subject, members);
  const semantic = semanticResult(subject);
  const judgment = {
    responseDigest: semantic.responseDigest,
    acceptance: semantic.acceptance,
    checks: ['group adjudication checked'],
    reviewerTaskId: pass.qa.registered.taskId,
  };
  const root = realpathSync(subject.root);
  assert.throws(
    () =>
      settleClaudeNativeTask(
        subject.registered.taskId,
        { ...judgment, reviewAdjudication: '' },
        { root },
      ),
    /review-adjudication-path-required/u,
  );
  rejectedWith(
    settleClaudeNativeTask(subject.registered.taskId, judgment, { root }),
    /review-adjudication-required/u,
  );
  const settled = settleClaudeNativeTask(
    subject.registered.taskId,
    { ...judgment, reviewAdjudication: path },
    { root },
  );
  assert.equal(settled.valid, true, settled.errors.join(' | '));
});

// The child transcript limit guards memory, not integrity: a 5 MiB transcript (a long researcher
// run reached 10.39 MiB) settles with every row still checked.
const FIVE_MIB = 5 * 1024 * 1024;
test('a 5 MiB child transcript keeps its foreground effort observation', (t) => {
  const f = setup(t);
  handle(f);
  finish(f, {}, { text: 'x'.repeat(FIVE_MIB) });
  assert.deepEqual(effortErrors(f), []);
});
test('a 5 MiB child transcript settles in the background', (t) => {
  const { subject, packet } = reviewedSubject(t);
  asyncReview(t, subject, packet, [], 'xhigh', 'x'.repeat(FIVE_MIB));
});
test('a child transcript over the limit is refused: background names its size, foreground its reason', (t) => {
  const f = setup(t);
  handle(f);
  finish(f);
  truncateSync(childPathOf(f), CHILD_TRANSCRIPT_BYTE_LIMIT + 1); // sparse
  assert.deepEqual(effortErrors(f), ['effort-transcript-too-large']);
  const { subject, packet } = reviewedSubject(t);
  assert.throws(
    () => asyncReview(t, subject, packet, [], 'xhigh', 'x'.repeat(CHILD_TRANSCRIPT_BYTE_LIMIT)),
    new RegExp(
      `stopped-task-settlement-failed: transcript byte limit: \\d+ > ${CHILD_TRANSCRIPT_BYTE_LIMIT}`,
      'u',
    ),
  );
});

// A group member that read ignored inputs carries its own manifest. Only the linked member passes
// through currentObservation, so builder completion judges every delivered member's manifest.
const MEMBER_INPUT = '.artifacts/plans/group-inputs/plan.md';
function groupWithInputs(t, change) {
  const { subject, packet } = reviewedSubject(t);
  const root = realpathSync(subject.root);
  mkdirSync(join(root, MEMBER_INPUT, '..'), { recursive: true });
  writeFileSync(join(root, MEMBER_INPUT), 'rev 1\n');
  const readScope = [...packet.boundaries.allowedReadPaths, MEMBER_INPUT];
  const files = claudeReviewInputs(root, readScope);
  assert.deepEqual(Object.keys(files), [MEMBER_INPUT]);
  const bytes = Buffer.from(`${JSON.stringify({ files })}\n`);
  const inputs = writeClaudeReviewPacket(root, 'abcd1234-0000aaaa', bytes, '.inputs.json');
  const pass = groupMember(t, subject, packet, 1);
  const fail = groupMember(t, subject, packet, 2, {
    verdict: 'FAIL',
    patch: failing([groupFinding('m2-F1')]),
    readScope,
    prompt: `${groupPrompt(2)}\n${REVIEW_INPUTS_LINE}${inputs.path} ${inputs.digest}`,
  });
  const path = writeGroupAdjudication(subject, [pass, fail]);
  change?.(root, inputs.path);
  return { fail, outcome: linkGroup(subject, pass, path) };
}
test('builder completion judges the manifest of every delivered group member', (t) => {
  const { outcome } = groupWithInputs(t);
  assert.equal(outcome.valid, true, outcome.errors.join(' | '));
  const changed = groupWithInputs(t, (root) => writeFileSync(join(root, MEMBER_INPUT), 'rev 2\n'));
  rejectedWith(
    changed.outcome,
    new RegExp(
      `^review-input-changed:${MEMBER_INPUT} \\(${changed.fail.qa.registered.taskId}\\)$`,
      'u',
    ),
  );
  const tampered = groupWithInputs(t, (root, manifest) =>
    writeFileSync(join(root, manifest), '{"files":{}}\n'),
  );
  rejectedWith(
    tampered.outcome,
    new RegExp(`^review-input-manifest-changed \\(${tampered.fail.qa.registered.taskId}\\)$`, 'u'),
  );
});

// OSS-RETIRE PR ② (D-RET-3·4·5): a researcher with no write scope takes read and extract on
// bounded-standard without a paired reviewer, and its settlement needs the Parent's quote-check output
// for the claims it moves into evidence. The URL the Lead fixed goes in the prompt; a fact's sourceRef
// names the plan that chose it.
const RESEARCH_PRICE_REQUEST = 'AWS 공식 가격 페이지의 Lightsail 월 요금 근거를 조사해줘.';
const RESEARCH_PRICE_URL = 'https://aws.amazon.com/lightsail/pricing/';
const RESEARCH_PROMPT = `Read ${RESEARCH_PRICE_URL} only. Answer as JSON {"claims":[{"url","quote","checkedAt"}]}.`;
const RESEARCH_TOOLS = ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'];
const RESEARCH_FACTS = {
  extract: [
    'source-bound',
    'fixed-input',
    'single-step',
    'output-schema',
    'acceptance',
    'independent-check',
  ],
  read: ['source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'],
};
function research(t, { kind = 'extract', role = 'knu_researcher', required = false } = {}) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  writeRole(f.root, 'knu_researcher', RESEARCH_TOOLS.join(', '), 'Official sources only.');
  execFileSync('git', ['add', '.'], { cwd: f.root });
  delete f.input.currentSnapshot;
  f.input.request = RESEARCH_PRICE_REQUEST;
  f.input.directAssignment.owner = 'researcher';
  f.input.reviewDisposition = required
    ? { required: true, reason: 'paired reviewer for this research' }
    : { required: false, reason: 'cited claims settled by the Parent quote check' };
  f.input.nativeRequest.profileId = 'bounded-standard';
  Object.assign(f.input.nativeRequest.task, {
    kind,
    role,
    allowedTools: role === 'knu_researcher' ? [...RESEARCH_TOOLS] : ['Read', 'Grep', 'Glob'],
    childValue: 'independent-research',
    facts: RESEARCH_FACTS[kind].map((key) => ({
      key,
      sourceRef: 'plan:executor-retirement/5.3',
      confidence: 'high',
    })),
  });
  f.options.prompt = RESEARCH_PROMPT;
  f.options.expectedResolvedModel = 'claude-sonnet-5-5';
  return f;
}
function registerResearch(f, { sessionId = randomUUID(), ...extra } = {}) {
  const registered = registerClaudeNativeTask({
    ...f.options,
    workflowInput: f.input,
    sessionId,
    ...extra,
  });
  return {
    ...f,
    registered,
    event: {
      hook_event_name: 'PreToolUse',
      session_id: sessionId,
      cwd: f.root,
      permission_mode: 'auto',
      tool_name: 'Agent',
      tool_use_id: `research-${registered.taskId.slice(0, 8)}`,
      tool_input: registered.invocation,
    },
  };
}
const RESEARCH_CLAIMS = [
  {
    url: RESEARCH_PRICE_URL,
    quote: 'Linux/Unix bundles start at $5 USD/month.',
    checkedAt: '2026-11-02',
  },
  {
    url: RESEARCH_PRICE_URL,
    quote: 'Windows bundles start at $9.50 USD/month.',
    checkedAt: '2026-11-02',
  },
  {
    url: 'https://aws.amazon.com/lightsail/faq/',
    quote: 'Data transfer is included.',
    checkedAt: '2026-11-02',
  },
  { url: RESEARCH_PRICE_URL, checkedAt: '2026-11-02' },
];
const RESEARCH_RAW =
  '<html><body><h1>Lightsail pricing</h1><p>Linux/Unix bundles start at <b>$5&nbsp;USD/month</b>.</p></body></html>';
// The researcher ran and delivered its claims in a fenced JSON block.
function researchRan(t, options) {
  const g = registerResearch(research(t, options));
  assert.deepEqual(handle(g), {});
  const text = `Findings:\n\n\`\`\`json\n${JSON.stringify({ claims: RESEARCH_CLAIMS })}\n\`\`\`\n`;
  finish(g, { content: [{ type: 'text', text }] });
  mkdirSync(join(g.root, '.artifacts/raw'), { recursive: true });
  writeFileSync(join(g.root, '.artifacts/raw/pricing.html'), RESEARCH_RAW);
  return g;
}
// The Parent's quote-check output for the selected claims, written where the judgment names it.
async function quoteCheckFile(g, selection, edit = (output) => output) {
  const { checkQuotes } = await import('../../../agents/common/quote-check.mjs');
  const response = JSON.parse(
    readFileSync(join(g.registered.evidenceDirectory, 'completion.json')),
  ).response;
  const output = edit(
    checkQuotes({ taskId: g.registered.taskId, response, selection: structuredClone(selection) }),
  );
  const path = `.artifacts/quote-check/${randomUUID()}.json`;
  mkdirSync(join(g.root, '.artifacts/quote-check'), { recursive: true });
  writeFileSync(join(g.root, path), JSON.stringify(output));
  return path;
}
const selected = (g, claim, raw = '.artifacts/raw/pricing.html') => ({
  url: claim.url,
  quote: claim.quote,
  raw: join(g.root, raw),
});
const completeResearch = (g, extra) =>
  completeClaudeNativeTask(
    g.registered.taskId,
    { ...semanticResult(g), ...extra },
    { root: g.root },
  );

test('a researcher registers read and extract on bounded-standard without a paired reviewer (D-RET-3)', (t) => {
  for (const kind of ['extract', 'read']) {
    const g = registerResearch(research(t, { kind }));
    assert.equal(g.registered.invocation.subagent_type, 'knu_researcher', kind);
    assert.equal(g.registered.invocation.model, 'sonnet', kind);
    // The registered prompt starts with the Lead's prompt line, which names the URL the Lead chose.
    assert.equal(g.registered.invocation.prompt.split('\n')[0], RESEARCH_PROMPT, kind);
  }
});

test('a researcher retry binds ladder step 1 to complex-critical for read and extract (D-RET-3)', (t) => {
  for (const kind of ['extract', 'read']) {
    const first = ranUnaccepted(registerResearch(research(t, { kind })));
    const input = structuredClone(first.input);
    input.nativeRequest.profileId = 'complex-critical';
    const retry = registerClaudeNativeTask({
      ...first.options,
      expectedResolvedModel: 'claude-opus-5-5',
      workflowInput: input,
      sessionId: first.event.session_id,
      recovery: { of: first.registered.taskId, cause: 'result-error' },
    });
    assert.equal(retry.invocation.model, 'opus', kind);
  }
});

test('the explorer read review rule and a reviewer-paired researcher stay as they were (D-RET-3)', (t) => {
  assert.throws(
    () => registerResearch(research(t, { kind: 'read', role: 'knu_explorer' })),
    /independent QA required for this profile/u,
  );
  const paired = registerResearch(research(t, { kind: 'read', required: true }));
  assert.deepEqual(handle(paired), {});
  finish(paired);
  // Its settlement still asks for the linked reviewer and no quote-check output.
  const checked = completeResearch(paired, {});
  assert.deepEqual(checked.errors, [
    'native required QA requires linked reviewerTaskId',
    'independent QA exchange required',
  ]);
});

test('a researcher without a reviewer settles only on a quote-check output for this task and response (D-RET-4)', async (t) => {
  const g = researchRan(t);
  const pick = [selected(g, RESEARCH_CLAIMS[0])];
  const refused = (extra) => completeResearch(g, extra).errors;
  assert.ok(
    refused({}).includes('researcher without a linked reviewer requires a quote-check output'),
  );
  assert.ok(
    refused({
      quoteCheck: await quoteCheckFile(g, pick, (o) => ({ ...o, taskId: randomUUID() })),
    }).includes('quote-check-task-mismatch'),
  );
  assert.ok(
    refused({
      quoteCheck: await quoteCheckFile(g, pick, (o) => ({
        ...o,
        responseDigest: `sha256:${'0'.repeat(64)}`,
      })),
    }).includes('quote-check-response-mismatch'),
  );
  for (const claim of [
    { ...RESEARCH_CLAIMS[0], url: 'https://aws.amazon.com/other/' },
    { ...RESEARCH_CLAIMS[0], quote: 'Linux/Unix bundles start at $3 USD/month.' },
  ]) {
    const errors = refused({ quoteCheck: await quoteCheckFile(g, [selected(g, claim)]) });
    assert.ok(errors.includes(`quote-check-claim-not-in-response:${claim.url}`), errors.join());
    // A hand-edited status cannot hide a claim the child never gave.
    const hidden = refused({
      quoteCheck: await quoteCheckFile(g, [selected(g, claim)], (o) => {
        o.results[0].status = 'found';
        return o;
      }),
    });
    assert.ok(hidden.includes(`quote-check-claim-not-in-response:${claim.url}`), hidden.join());
  }
  const settled = completeResearch(g, { quoteCheck: await quoteCheckFile(g, pick) });
  assert.equal(settled.valid, true, JSON.stringify(settled.errors));
  assert.equal(Object.hasOwn(settled, 'reviewerTaskId'), false);
});

test('a researcher settles with failed quotes kept out of the evidence candidates (D-RET-4)', async (t) => {
  const g = researchRan(t);
  const path = await quoteCheckFile(g, [
    selected(g, RESEARCH_CLAIMS[0]),
    selected(g, RESEARCH_CLAIMS[1]),
    selected(g, RESEARCH_CLAIMS[2], '.artifacts/raw/absent.html'),
    selected(g, RESEARCH_CLAIMS[3]),
  ]);
  const output = JSON.parse(readFileSync(join(g.root, path)));
  assert.equal(output.exit, 1);
  const settled = completeResearch(g, { quoteCheck: path });
  assert.equal(settled.valid, true, JSON.stringify(settled.errors));
  assert.deepEqual(
    settled.quoteCheck.candidates.map((item) => item.quote),
    [RESEARCH_CLAIMS[0].quote],
  );
  assert.deepEqual(
    settled.quoteCheck.excluded.map((item) => item.status),
    ['missing', 'raw-missing', 'no-quote'],
  );
  assert.ok(settled.quoteCheck.excluded.every((item) => item.reason));
  const accepted = JSON.parse(readFileSync(join(g.registered.evidenceDirectory, 'accepted.json')));
  assert.deepEqual(accepted.quoteCheck, settled.quoteCheck);
});

test('release cancels a registration never dispatched and refuses one with a dispatch record (D-RET-5)', (t) => {
  const f = setup(t);
  assert.deepEqual(
    releaseClaudeNativeTask(f.registered.taskId, { root: f.root, notDispatched: true }),
    { taskId: f.registered.taskId, released: true, dispatched: false, completed: false },
  );
  // A cancelled registration is no longer dispatched.
  assert.equal(handle(f).hookSpecificOutput.permissionDecision, 'deny');
  const g = setup(t);
  assert.deepEqual(handle(g), {});
  assert.throws(
    () => releaseClaudeNativeTask(g.registered.taskId, { root: g.root, notDispatched: true }),
    /dispatch record/u,
  );
  // The CLI names both paths when neither is chosen, and cancels from the command line.
  const usage = spawnSync(
    process.execPath,
    [hookScript, 'release', '--task', g.registered.taskId],
    {
      cwd: g.root,
      encoding: 'utf8',
    },
  );
  assert.equal(usage.status, 1);
  assert.match(usage.stderr, /--ended/u);
  assert.match(usage.stderr, /--not-dispatched/u);
  const h = setup(t);
  const cancelled = spawnSync(
    process.execPath,
    [hookScript, 'release', '--task', h.registered.taskId, '--not-dispatched'],
    { cwd: h.root, encoding: 'utf8' },
  );
  assert.equal(cancelled.status, 0, cancelled.stderr);
  assert.equal(JSON.parse(cancelled.stdout).dispatched, false);
});

test('a quote-check output outside the repository or inside native task evidence is refused', async (t) => {
  const g = researchRan(t);
  const inside = await quoteCheckFile(g, [selected(g, RESEARCH_CLAIMS[0])]);
  const evidence = join(g.registered.evidenceDirectory, 'quote-check.json');
  writeFileSync(evidence, readFileSync(join(g.root, inside)));
  for (const path of ['../quote-check.json', evidence]) {
    const errors = completeResearch(g, { quoteCheck: path }).errors;
    assert.ok(
      errors.some((error) => error.startsWith('quote-check-output-unreadable: ')),
      `${path}: ${errors.join()}`,
    );
  }
  assert.equal(completeResearch(g, { quoteCheck: inside }).valid, true);
});

test('a quote-check output is refused for a task that is not a researcher settled without a reviewer', async (t) => {
  const g = researchRan(t);
  const path = await quoteCheckFile(g, [selected(g, RESEARCH_CLAIMS[0])]);
  const f = setup(t);
  assert.deepEqual(handle(f), {});
  finish(f);
  const errors = completeClaudeNativeTask(
    f.registered.taskId,
    { ...semanticResult(f), quoteCheck: path },
    { root: f.root },
  ).errors;
  assert.ok(
    errors.includes(
      'quote-check output is only for a researcher settled without a linked reviewer',
    ),
    errors.join(),
  );
});

// ---- Adapter identity follows the modules the registry loads (OSS-RL P2 RED 4). ----
// The source digest covers the static import closure of the registry and the task helper, wherever
// those modules live, and the dispatcher the hooks run them through (13 R7). The file guard reads the open review
// packets, so review-packet-open is in it (KNU-CFG 14③ goal 6). A change to another
// script in the two agent directories is recorded at settlement and refused nowhere.
const SCRIPTS_ROOT = resolve(import.meta.dirname, '../../../..');
const IDENTITY_CLOSURE = [
  'scripts/agents/claude/model-policy.mjs',
  'scripts/agents/claude/native-session-evidence.mjs',
  'scripts/agents/claude/native-session.mjs',
  'scripts/agents/claude/native-task-helper.mjs',
  'scripts/agents/claude/review-packet-open.mjs',
  'scripts/agents/claude/session-preflight.mjs',
  'scripts/agents/claude/workflow-entry.mjs',
  'scripts/agents/common/adapter-contract.mjs',
  'scripts/agents/common/cross-model-handoff.mjs',
  'scripts/agents/common/discovery-questions.mjs',
  'scripts/agents/common/domain-guide-registry.mjs',
  'scripts/agents/common/edit-sensors.mjs',
  'scripts/agents/common/evidence-summary.mjs',
  'scripts/agents/common/index.mjs',
  'scripts/agents/common/intake-policy.mjs',
  'scripts/agents/common/markdown-links.mjs',
  'scripts/agents/common/plan-readiness-policy.mjs',
  'scripts/agents/common/plan-store.mjs',
  'scripts/agents/common/quote-check.mjs',
  'scripts/agents/common/read-git.mjs',
  'scripts/agents/common/review-adjudication.mjs',
  'scripts/agents/common/review-context-inputs.mjs',
  'scripts/agents/common/review-criteria-selection.mjs',
  'scripts/agents/common/review-prejudgment-phrases.mjs',
  'scripts/agents/common/workflow-entry.mjs',
  'scripts/artifacts/paths.mjs',
  'scripts/artifacts/workspace-layout.mjs',
  'scripts/ci/lifecycle/document-header.mjs',
  'scripts/ci/lifecycle/lifecycle-section.mjs',
  'scripts/ci/lifecycle/policy-first-check.mjs',
  'scripts/htyc.mjs',
];
// A private copy of the scripts the registry loads, so a case can change a module without touching
// this checkout. The copy computes its identity from its own files.
// The entry scripts at the top of scripts/: the dispatcher the hooks run is in the identity closure (13 R7).
function copyEntryScripts(target) {
  for (const name of readdirSync(join(SCRIPTS_ROOT, 'scripts')).filter((n) => n.endsWith('.mjs')))
    cpSync(join(SCRIPTS_ROOT, 'scripts', name), join(target, 'scripts', name));
}
async function scriptsCopy(t) {
  const copy = realpathSync(mkdtempSync(join(tmpdir(), 'native-scripts-')));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const dir of ['agents', 'artifacts', 'ci/lifecycle'])
    cpSync(join(SCRIPTS_ROOT, 'scripts', dir), join(copy, 'scripts', dir), { recursive: true });
  copyEntryScripts(copy);
  const module = await import(
    pathToFileURL(join(copy, 'scripts/agents/claude/native-session.mjs')).href
  );
  return { copy, module };
}
// Registers the fixture task with the copied registry; `call` dispatches and finishes it.
function copiedTask(t, module) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  const sessionId = randomUUID();
  const registered = module.registerClaudeNativeTask({
    ...f.options,
    workflowInput: f.input,
    sessionId,
  });
  const event = {
    hook_event_name: 'PreToolUse',
    session_id: sessionId,
    cwd: f.root,
    permission_mode: 'auto',
    tool_name: 'Agent',
    tool_use_id: 'tool-1',
    tool_input: registered.invocation,
  };
  const g = { ...f, registered, event };
  const call = () => {
    const before = module.handleClaudeNativeSessionEvent(event, { root: f.root });
    if (before.hookSpecificOutput) return before;
    module.handleClaudeNativeSessionEvent(
      {
        ...event,
        hook_event_name: 'PostToolUse',
        transcript_path: writeChildTranscript(f.root, {
          sessionId,
          agentId: 'child-1',
          prompt: registered.invocation.prompt,
          model: f.options.expectedResolvedModel,
          effort: ROLE_EFFORT[registered.invocation.subagent_type],
        }),
        tool_response: {
          status: 'completed',
          agentId: 'child-1',
          resolvedModel: f.options.expectedResolvedModel,
          content: [{ type: 'text', text: 'oracle' }],
        },
      },
      { root: f.root },
    );
    return before;
  };
  const complete = () =>
    module.completeClaudeNativeTask(registered.taskId, semanticResult(g), { root: f.root });
  return { ...g, call, complete };
}

test('the identity closure is the static imports of the registry and the task helper and the dispatcher (RL-P2 RED 4, 13 R7)', () => {
  assert.equal(
    typeof sessionModule.claudeIdentityClosure,
    'function',
    'claudeIdentityClosure is not exported',
  );
  assert.deepEqual(sessionModule.claudeIdentityClosure(), IDENTITY_CLOSURE);
});

test('a script outside the identity closure changes without refusing the call or the settlement (RL-P2 RED 4)', async (t) => {
  const { copy, module } = await scriptsCopy(t);
  const task = copiedTask(t, module);
  // Before the call: a new module in an agent directory and an edit to one outside the closure.
  writeFileSync(join(copy, 'scripts/agents/common/new-outside.mjs'), 'export const x = 1;\n');
  assert.deepEqual(task.call(), {}, 'a change outside the closure does not refuse the call');
  // After the child stopped: another outside edit.
  appendFileSync(join(copy, 'scripts/agents/common/runner-log-check.mjs'), '\n// edited\n');
  const checked = task.complete();
  assert.ok(!checked.errors.includes('adapter/role/settings drift'), checked.errors.join());
  assert.equal(checked.valid, true, checked.errors.join());
  assert.deepEqual(checked.identityOutsideChanges, [
    'scripts/agents/common/new-outside.mjs',
    'scripts/agents/common/runner-log-check.mjs',
  ]);
});

// A live session runs the registry from the checkout it reviews, so the scripts are files of the
// reviewed tree. A script outside the identity closure that changes there passes the identity check;
// the dependency judgment then decides the settlement as it does for any other path.
const OUTSIDE_SCRIPT = 'scripts/agents/common/runner-log-check.mjs';
async function taskInScriptsCheckout(t) {
  const f = fixture(t);
  const root = realpathSync(f.root);
  writeFileSync(join(root, '.git/info/exclude'), '.artifacts/\n');
  for (const dir of ['agents', 'artifacts', 'ci/lifecycle'])
    cpSync(join(SCRIPTS_ROOT, 'scripts', dir), join(root, 'scripts', dir), { recursive: true });
  copyEntryScripts(root);
  execFileSync('git', ['add', 'scripts'], { cwd: root });
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'scripts'],
    { cwd: root },
  );
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  Object.assign(f.input.currentSnapshot, { baseSHA: head, headSHA: head });
  const module = await import(
    pathToFileURL(join(root, 'scripts/agents/claude/native-session.mjs')).href
  );
  const sessionId = randomUUID();
  const registered = module.registerClaudeNativeTask({
    ...f.options,
    workflowInput: f.input,
    sessionId,
  });
  const event = {
    hook_event_name: 'PreToolUse',
    session_id: sessionId,
    cwd: f.root,
    permission_mode: 'auto',
    tool_name: 'Agent',
    tool_use_id: 'tool-1',
    tool_input: registered.invocation,
  };
  return { ...f, module, registered, event };
}
for (const [kind, tools, expected] of [
  ['outside the dependency set is recorded only', () => [], { valid: true, basis: 'dependency' }],
  [
    'under a searched directory is unattributable',
    (root) => [{ name: 'Grep', input: { pattern: 'a', path: join(root, 'scripts/agents') } }],
    { valid: false, basis: 'dependency' },
  ],
  [
    'under a whole-repository judgment is unattributable',
    (root) => [{ name: 'Grep', input: { pattern: 'a', path: root } }],
    { valid: false, basis: 'repository' },
  ],
])
  test(`a closure-outside script changed in the reviewed checkout ${kind}`, async (t) => {
    const g = await taskInScriptsCheckout(t);
    const handleIn = (event) => g.module.handleClaudeNativeSessionEvent(event, { root: g.root });
    assert.deepEqual(handleIn(g.event), {}, 'the call is not refused');
    // While the child runs: another session edits a tool the registry does not import.
    appendFileSync(join(g.root, OUTSIDE_SCRIPT), '\n// edited\n');
    handleIn({
      ...g.event,
      hook_event_name: 'PostToolUse',
      transcript_path: writeChildTranscript(g.root, {
        sessionId: g.event.session_id,
        agentId: 'child-1',
        prompt: g.registered.invocation.prompt,
        model: g.options.expectedResolvedModel,
        effort: ROLE_EFFORT[g.registered.invocation.subagent_type],
        tools: tools(realpathSync(g.root)),
      }),
      tool_response: {
        status: 'completed',
        agentId: 'child-1',
        resolvedModel: g.options.expectedResolvedModel,
        content: [{ type: 'text', text: 'oracle' }],
      },
    });
    const checked = g.module.completeClaudeNativeTask(g.registered.taskId, semanticResult(g), {
      root: g.root,
    });
    // The identity check leaves the script alone in every case and records it.
    assert.ok(!checked.errors.includes('adapter/role/settings drift'), checked.errors.join());
    assert.deepEqual(checked.identityOutsideChanges, [OUTSIDE_SCRIPT]);
    assert.equal(checked.dependencyJudgment.basis, expected.basis);
    assert.equal(checked.valid, expected.valid, checked.errors.join());
    if (expected.valid) assert.deepEqual(checked.dependencyJudgment.outside, [OUTSIDE_SCRIPT]);
    else
      assert.ok(
        checked.errors.includes(`unattributable-change:${OUTSIDE_SCRIPT}`),
        checked.errors.join(),
      );
  });

for (const [kind, change] of [
  [
    'the task helper',
    (copy) =>
      appendFileSync(join(copy, 'scripts/agents/claude/native-task-helper.mjs'), '\n// edited\n'),
  ],
  [
    'a closure module outside the agent directories',
    (copy) => appendFileSync(join(copy, 'scripts/artifacts/paths.mjs'), '\n// edited\n'),
  ],
  [
    // 13 R7: the dispatcher the hooks run is in the identity closure.
    'the dispatcher the hooks run',
    (copy) => appendFileSync(join(copy, 'scripts/htyc.mjs'), '\n// edited\n'),
  ],
  [
    'the role file',
    (copy, f) =>
      writeRole(f.root, f.registered.invocation.subagent_type, 'Read, Grep, Glob', 'Changed.'),
  ],
])
  test(`a change to ${kind} is identity drift at the call and at settlement (RL-P2 RED 4)`, async (t) => {
    const first = await scriptsCopy(t);
    const stopped = copiedTask(t, first.module);
    assert.deepEqual(stopped.call(), {});
    change(first.copy, stopped);
    const checked = stopped.complete();
    assert.equal(checked.valid, false, `a change to ${kind} refuses the settlement`);
    assert.ok(checked.errors.includes('adapter/role/settings drift'), checked.errors.join());
    // The hook compares the same identity before the call.
    const second = await scriptsCopy(t);
    const waiting = copiedTask(t, second.module);
    change(second.copy, waiting);
    assert.match(
      waiting.call().hookSpecificOutput?.permissionDecisionReason ?? '',
      /adapter\/role\/settings drift/u,
    );
  });

// OSS-REVIEW P5 PR ②: the edit-time sensors run through a separate `--hook --sensor` entry that always exits 0,
// and the SessionStart branch records the Parent baseline after its own check without changing its result.
async function sensorModule() {
  try {
    return await import('../../../agents/common/edit-sensors.mjs');
  } catch {
    assert.fail('edit-sensors module is not implemented');
  }
}
function sensorHook(root, input, { env = {}, script = hookScript } = {}) {
  return spawnSync(process.execPath, [script, '--hook', '--sensor'], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, ...env },
    input,
    encoding: 'utf8',
  });
}
const sensorEvent = (root, event, file) =>
  JSON.stringify({
    session_id: SENSOR_SESSION,
    hook_event_name: event,
    cwd: root,
    ...(event === 'Stop'
      ? { stop_hook_active: false }
      : { tool_name: 'Write', tool_input: { file_path: join(root, file) } }),
  });

test('the --sensor entry returns PostToolUse and Stop feedback as hook JSON and exits 0 (P5 RED 1·3)', async (t) => {
  const { EDIT_SENSOR_WORKSPACES } = await sensorModule();
  const r = sensorRepo(t, { workspaces: EDIT_SENSOR_WORKSPACES });
  r.write(r.files.doc, `# notes ${UNFORMATTED}\n`);
  const edited = sensorHook(r.root, sensorEvent(r.root, 'PostToolUse', r.files.doc));
  assert.equal(edited.status, 0, edited.stderr);
  const after = JSON.parse(edited.stdout).hookSpecificOutput;
  assert.equal(after.hookEventName, 'PostToolUse');
  assert.match(after.additionalContext, /sensor\.format/u);
  r.write(r.files.source, `export const value: number = 'x'; // ${TYPE_ERROR}\n`);
  assert.equal(sensorHook(r.root, sensorEvent(r.root, 'PostToolUse', r.files.source)).status, 0);
  const stopped = sensorHook(r.root, sensorEvent(r.root, 'Stop'));
  assert.equal(stopped.status, 0, stopped.stderr);
  const end = JSON.parse(stopped.stdout).hookSpecificOutput;
  assert.equal(end.hookEventName, 'Stop');
  assert.match(end.additionalContext, /sensor\.typecheck/u);
});

test('the --sensor entry fails open: a broken or oversized payload and a throwing module exit 0 with no output (P5 RED 4)', async (t) => {
  await sensorModule();
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'sensor-hook-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const input of ['{', 'x'.repeat(1024 * 1024 + 1)]) {
    const run = sensorHook(root, input);
    assert.equal(run.status, 0, `${input.length}: ${run.stderr}`);
    assert.equal(run.stdout, '');
    assert.match(run.stderr, /^KNU edit sensor failed: [^\n]+\n$/u);
  }
  // A module that throws inside the event records the error through the module and still exits 0.
  const { copy } = await scriptsCopy(t);
  const script = join(copy, 'scripts/agents/claude/native-session.mjs');
  writeFileSync(
    join(copy, 'scripts/agents/common/edit-sensors.mjs'),
    [
      "import { writeFileSync } from 'node:fs';",
      "import { join } from 'node:path';",
      "export function claudeSensorHook() { throw new Error('sensor boom'); }",
      'export function recordSensorFailure({ root, error }) {',
      "  writeFileSync(join(root, 'failure.txt'), error.message);",
      '}',
      '',
    ].join('\n'),
  );
  for (const event of ['PostToolUse', 'Stop']) {
    const run = sensorHook(copy, sensorEvent(copy, event, 'notes.md'), { script });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, '');
    assert.equal(readFileSync(join(copy, 'failure.txt'), 'utf8'), 'sensor boom');
    rmSync(join(copy, 'failure.txt'));
  }
  // A module that cannot load leaves one stderr line.
  writeFileSync(
    join(copy, 'scripts/agents/common/edit-sensors.mjs'),
    "throw new Error('sensor module broken');\n",
  );
  const broken = sensorHook(copy, sensorEvent(copy, 'Stop'), { script });
  assert.equal(broken.status, 0);
  assert.equal(broken.stdout, '');
  assert.match(broken.stderr, /^KNU edit sensor failed: sensor module broken\n$/u);
});

test('the SessionStart baseline runs after the session check and keeps its output, exit and hook timeout (P5 RED 4)', async (t) => {
  const { EDIT_SENSOR_WORKSPACES } = await sensorModule();
  const r = sensorRepo(t, { workspaces: EDIT_SENSOR_WORKSPACES });
  const event = { session_id: SENSOR_SESSION, hook_event_name: 'SessionStart', cwd: r.root };
  const expected = JSON.stringify(handleClaudeNativeSessionEvent(event, { root: r.root }));
  const baselineFile = join(
    r.root,
    '.artifacts/state/edit-sensors',
    `${SENSOR_SESSION}.baseline.json`,
  );
  const started = runHook(r.root, event);
  assert.equal(started.status, 0, started.stderr);
  assert.equal(started.stdout, expected);
  assert.ok(existsSync(baselineFile), 'the Parent baseline is recorded');
  // A baseline over its five seconds: the same output and exit, inside the ten second registration.
  rmSync(baselineFile);
  const slow = stubCommand(t, 'git', { sleepSeconds: 7 });
  const begin = Date.now();
  const timed = runHook(r.root, event, { PATH: slow.path });
  assert.ok(Date.now() - begin < 10000, 'the SessionStart hook ends inside its timeout');
  assert.equal(timed.status, 0, timed.stderr);
  assert.equal(timed.stdout, expected);
  assert.equal(slow.calls().length, 1, 'the baseline ran');
  assert.ok(r.records().some(({ result }) => result === 'timeout'));
  // A failing session check never reaches the baseline. Without a baseline file the module would run git, so a
  // baseline call before the check shows up as a stub call.
  rmSync(baselineFile);
  const watched = stubCommand(t, 'git');
  const refused = runHook(r.root, { ...event, cwd: tmpdir() }, { PATH: watched.path });
  assert.equal(refused.status, 1);
  assert.deepEqual(watched.calls(), [], 'no baseline after a refused SessionStart');
  assert.equal(existsSync(baselineFile), false);
  // A baseline module that throws changes nothing either.
  const { copy } = await scriptsCopy(t);
  writeFileSync(
    join(copy, 'scripts/agents/common/edit-sensors.mjs'),
    "export function recordParentBaseline() { throw new Error('baseline boom'); }\n",
  );
  const copied = { ...event, cwd: copy };
  const copiedExpected = JSON.stringify(handleClaudeNativeSessionEvent(copied, { root: copy }));
  const thrown = spawnSync(
    process.execPath,
    [join(copy, 'scripts/agents/claude/native-session.mjs'), '--hook'],
    {
      cwd: copy,
      env: { ...process.env, CLAUDE_PROJECT_DIR: copy },
      input: JSON.stringify(copied),
      encoding: 'utf8',
    },
  );
  assert.equal(thrown.status, 0, thrown.stderr);
  assert.equal(thrown.stdout, copiedExpected);
});

// KNU-CFG 14③ goal 4 (S141 K2): PermissionDenied (the auto classifier denied a call PreToolUse recorded) leaves a
// denial record on the task whose latest attempt is that tool_use_id, and PreToolUse then takes the same input once
// more under a new tool_use_id. Any other call of an attempted task stays `task already attempted`.
const NO_VERDICT = 'Auto mode could not evaluate this action and is blocking it for safety';
const deniedEvent = (f, patch = {}) => ({
  hook_event_name: 'PermissionDenied',
  session_id: f.event.session_id,
  cwd: f.root,
  permission_mode: 'auto',
  tool_name: 'Agent',
  tool_input: f.registered.invocation,
  tool_use_id: 'tool-1',
  reason: NO_VERDICT,
  ...patch,
});
const attemptOf = (f) =>
  JSON.parse(readFileSync(join(f.registered.evidenceDirectory, 'attempt.json'), 'utf8'));

test('a call the auto classifier denied is taken once more with the same input (KNU-CFG 14③ goal 4)', (t) => {
  const f = setup(t);
  assert.deepEqual(handle(f), {});
  // The hook never asks for a retry: Claude Code ignores it for a no-verdict denial.
  assert.deepEqual(handle(f, deniedEvent(f)), {});
  const retried = handle(f, { ...f.event, tool_use_id: 'tool-2' });
  assert.equal(denial(retried), undefined, denial(retried));
  assert.equal(attemptOf(f).toolUseId, 'tool-2');
  // The retry is the latest attempt now and has no denial record.
  assert.match(
    denial(handle(f, { ...f.event, tool_use_id: 'tool-3' })) ?? '',
    /task already attempted/u,
  );
  finish(f, {}, {});
  const status = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
  assert.equal(
    status.observation.valid,
    false,
    'PostToolUse of the first call id is not the attempt',
  );
});

test('a retried call the auto classifier denies again is taken once more again (KNU-CFG 14③ goal 4)', (t) => {
  const f = setup(t);
  handle(f);
  handle(f, deniedEvent(f));
  assert.equal(denial(handle(f, { ...f.event, tool_use_id: 'tool-2' })), undefined);
  handle(f, deniedEvent(f, { tool_use_id: 'tool-2' }));
  const third = handle(f, { ...f.event, tool_use_id: 'tool-3' });
  assert.equal(denial(third), undefined, denial(third));
  assert.equal(attemptOf(f).toolUseId, 'tool-3');
  assert.match(
    denial(handle(f, { ...f.event, tool_use_id: 'tool-4' })) ?? '',
    /task already attempted/u,
  );
});

test('a retried call that completes under its new tool_use_id settles (KNU-CFG 14③ goal 4)', (t) => {
  const f = setup(t);
  handle(f);
  handle(f, deniedEvent(f));
  const retry = { ...f.event, tool_use_id: 'tool-2' };
  assert.equal(denial(handle(f, retry)), undefined);
  f.event = retry;
  finish(f);
  const status = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
  assert.equal(status.observation.valid, true, status.errors.join(','));
});

test('an attempted task without a denial record of its latest attempt stays task already attempted (KNU-CFG 14③ goal 4 control)', (t) => {
  for (const [label, act] of [
    ['no denial', () => {}],
    ['a denial of another tool_use_id', (f) => handle(f, deniedEvent(f, { tool_use_id: 'other' }))],
    [
      'a denial from another session',
      (f) => handle(f, deniedEvent(f, { session_id: randomUUID() })),
    ],
    ['a denial of another tool', (f) => handle(f, deniedEvent(f, { tool_name: 'Bash' }))],
  ]) {
    const f = setup(t);
    handle(f);
    act(f);
    assert.match(
      denial(handle(f, { ...f.event, tool_use_id: 'tool-2' })) ?? '',
      /task already attempted/u,
      label,
    );
    assert.equal(attemptOf(f).toolUseId, 'tool-1', label);
  }
});

test('a denied attempt retried with the other input form stays task already attempted (KNU-CFG 14③ goal 4 control)', (t) => {
  for (const [first, second] of [
    [(f) => f.registered.invocation, (f) => shortInput(f.registered.invocation)],
    [(f) => shortInput(f.registered.invocation), (f) => f.registered.invocation],
  ]) {
    const f = setup(t);
    handle(f, { ...f.event, tool_input: first(f) });
    handle(f, deniedEvent(f, { tool_input: first(f) }));
    assert.match(
      denial(handle(f, { ...f.event, tool_use_id: 'tool-2', tool_input: second(f) })) ?? '',
      /task already attempted/u,
    );
  }
});

// A refused Agent call may leave no denial record: a hook or a rule refused it, or PermissionDenied did not run (OSS-RL
// 3.11 goal 2). The call is then taken again only when the parent transcript shows an error result for that tool_use_id
// and no child began with it: every child transcript has its meta file, every child a successful Agent result names is
// there, and the meta files no result names all carry another toolUseId.
const agentCall = (id, prompt = 'another prompt') => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id, name: 'Agent', input: { prompt } }] },
});
const agentResult = (id, { error = false, child, text = 'done' } = {}) => ({
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: error, content: text }] },
  ...(child === undefined ? {} : { toolUseResult: { status: 'completed', agentId: child } }),
});
const refusedRows = (f) => [
  agentCall('tool-1', f.registered.invocation.prompt),
  agentResult('tool-1', { error: true, text: 'Permission denied for Agent' }),
];
// Attempts the task, writes the parent transcript and the children's files, and returns the retry event.
function refusedCall(t, { rows = refusedRows, children = {}, tail = '' } = {}) {
  const f = setup(t);
  const base = join(realpathSync(f.root), '.artifacts/transcripts');
  mkdirSync(base, { recursive: true });
  const transcript = join(base, `${f.event.session_id}.jsonl`);
  f.event.transcript_path = transcript;
  assert.deepEqual(handle(f), {});
  writeFileSync(
    transcript,
    rows(f)
      .map((row) => `${JSON.stringify(row)}\n`)
      .join('') + tail,
  );
  const directory = join(base, f.event.session_id, 'subagents');
  for (const [name, content] of Object.entries(children)) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, name),
      typeof content === 'string' ? content : JSON.stringify(content),
    );
  }
  return { ...f, transcript, directory, retry: { ...f.event, tool_use_id: 'tool-2' } };
}
const childFiles = (id, toolUseId) => ({
  [`agent-${id}.jsonl`]: '{}\n',
  [`agent-${id}.meta.json`]: { agentType: 'knu_explorer', toolUseId },
});
const withOther = (result) => (f) => [
  agentCall('tool-0'),
  agentResult('tool-0', result),
  ...refusedRows(f),
];

for (const [name, options] of [
  ['no other call and no child directory', {}],
  [
    'a finished child of another call',
    { rows: withOther({ child: 'other' }), children: childFiles('other', 'tool-0') },
  ],
  [
    'a finished child its result names only in text',
    {
      rows: withOther({ text: 'agentId: other (use SendMessage to continue)' }),
      children: childFiles('other', 'tool-0'),
    },
  ],
  [
    'a finished child its result names only in a text part',
    {
      rows: withOther({ text: [{ type: 'image' }, { type: 'text', text: 'agentId: other' }] }),
      children: childFiles('other', 'tool-0'),
    },
  ],
  ['a child no result names, begun by another call', { children: childFiles('other', 'tool-9') }],
  [
    'another call whose child still runs',
    {
      rows: (f) => [agentCall('tool-0'), ...refusedRows(f)],
      children: childFiles('other', 'tool-0'),
    },
  ],
  [
    'a finished call of another tool',
    {
      rows: (f) => {
        const other = agentCall('tool-0');
        other.message.content[0].name = 'Bash';
        return [other, agentResult('tool-0'), ...refusedRows(f)];
      },
    },
  ],
])
  for (const [form, inputOf] of [
    ['full', (f) => f.registered.invocation],
    ['short', (f) => shortInput(f.registered.invocation)],
  ])
    test(`a call the transcript shows refused is taken again with the ${form} input: ${name} (R10-2)`, (t) => {
      const f = refusedCall(t, options);
      const out = handle(f, { ...f.retry, tool_input: inputOf(f) });
      assert.equal(denial(out), undefined, denial(out));
      assert.equal(attemptOf(f).toolUseId, 'tool-2');
      assert.deepEqual(attemptOf(f).callDigest === undefined, false);
      // The retry is the latest attempt, and nothing shows it refused.
      assert.match(
        denial(handle(f, { ...f.event, tool_use_id: 'tool-3' })) ?? '',
        /task already attempted/u,
      );
    });

test('a call retried after the transcript showed it refused settles under its new tool_use_id (R10-2)', (t) => {
  const f = refusedCall(t);
  assert.equal(denial(handle(f, f.retry)), undefined);
  f.event = f.retry;
  finish(f);
  const status = completeClaudeNativeTask(f.registered.taskId, {}, { root: f.root });
  assert.equal(status.observation.valid, true, status.errors.join(','));
});

for (const [name, options, act] of [
  ['its result has not arrived', { rows: (f) => refusedRows(f).slice(0, 1) }],
  [
    'its result is a success',
    {
      rows: (f) => [refusedRows(f)[0], agentResult('tool-1', { child: 'own' })],
      children: childFiles('own', 'tool-1'),
    },
  ],
  [
    'its error result stands beside a success',
    {
      rows: (f) => [...refusedRows(f), agentResult('tool-1', { child: 'own' })],
      children: childFiles('own', 'tool-0'),
    },
  ],
  [
    'a success stands before its error result',
    {
      rows: (f) => {
        const [call, refusal] = refusedRows(f);
        return [call, agentResult('tool-1', { child: 'own' }), refusal];
      },
      children: childFiles('own', 'tool-0'),
    },
  ],
  [
    'its error result is no user row',
    {
      rows: (f) => {
        const [call, refusal] = refusedRows(f);
        return [call, { ...refusal, type: 'assistant' }];
      },
    },
  ],
  ['a child began with its id', { children: childFiles('own', 'tool-1') }],
  [
    'only the meta file of its child is left',
    { children: { 'agent-own.meta.json': { toolUseId: 'tool-1' } } },
  ],
  [
    'only another call was refused',
    { rows: () => [agentCall('tool-0'), agentResult('tool-0', { error: true })] },
  ],
  ['the parent transcript is of another session', {}, (f) => ({ transcript_path: f.foreign })],
  ['the parent transcript is missing', {}, (f) => rmSync(f.transcript)],
  ['no parent transcript is named', {}, () => ({ transcript_path: undefined })],
  ['the parent transcript has a broken line', { tail: '{"type":"assistant"\n' }],
  ['a child transcript has no meta file', { children: { 'agent-other.jsonl': '{}\n' } }],
  [
    'an unnamed child has a broken meta file',
    { children: { 'agent-other.jsonl': '{}\n', 'agent-other.meta.json': '{' } },
  ],
  [
    'an unnamed child has a meta file without toolUseId',
    { children: { 'agent-other.jsonl': '{}\n', 'agent-other.meta.json': { agentType: 'x' } } },
  ],
  [
    'an unnamed child has a meta file with an empty toolUseId',
    { children: childFiles('other', '') },
  ],
  ['a successful result names no child', { rows: withOther({}) }],
  [
    'the child of a successful result is gone',
    { rows: withOther({ child: 'other' }), children: childFiles('third', 'tool-9') },
  ],
  ['a successful result has no child directory', { rows: withOther({ child: 'other' }) }],
  [
    'its child was launched',
    {},
    (f) => writeFileSync(join(f.registered.evidenceDirectory, 'launch.json'), '{}'),
  ],
  [
    'its child stopped',
    {},
    (f) => writeFileSync(join(f.registered.evidenceDirectory, 'stop.json'), '{}'),
  ],
  [
    'it completed',
    {},
    (f) => writeFileSync(join(f.registered.evidenceDirectory, 'completion.json'), '{}'),
  ],
])
  test(`an attempted call stays task already attempted when ${name} (R10-2)`, (t) => {
    const f = refusedCall(t, options);
    f.foreign = join(dirname(f.transcript), `${randomUUID()}.jsonl`);
    cpSync(f.transcript, f.foreign);
    const patch = act?.(f) ?? {};
    assert.match(denial(handle(f, { ...f.retry, ...patch })) ?? '', /task already attempted/u);
    assert.equal(attemptOf(f).toolUseId, 'tool-1');
  });

test('an attempt record that cannot be read still counts as an attempt (R10-2)', (t) => {
  for (const text of ['null', '{']) {
    const f = refusedCall(t);
    const attempt = join(f.registered.evidenceDirectory, 'attempt.json');
    writeFileSync(attempt, text);
    assert.match(denial(handle(f, f.retry)) ?? '', /task already attempted/u, text);
    assert.equal(readFileSync(attempt, 'utf8'), text);
  }
});
// The transcript is read a mebibyte at a time.
test('a refused call is found in a transcript whose last byte is alone in its read (R10-2, R10-5)', (t) => {
  const f = refusedCall(t);
  const rows = readFileSync(f.transcript, 'utf8').trimEnd();
  const padding = (size) => `${JSON.stringify({ type: 'system', content: 'x'.repeat(size) })}\n`;
  const size = 1024 * 1024 + 1 - Buffer.byteLength(padding(0) + rows);
  writeFileSync(f.transcript, padding(size) + rows);
  assert.equal(statSync(f.transcript).size, 1024 * 1024 + 1);
  assert.equal(denial(handle(f, f.retry)), undefined);
});

// Registry S216 F-1: two retries of one refused call may read its attempt before either writes. The first to claim the
// refused tool_use_id replaces the attempt; the other is refused although the attempt it read still stands.
for (const [record, refuse] of [
  ['the denial record', (f) => handle(f, deniedEvent(f))],
  ['the parent transcript', () => {}],
])
  test(`one retry of a call refused by ${record} is taken when two overlap (S216 F-1)`, (t) => {
    const f = refusedCall(t);
    refuse(f);
    const attempt = join(f.registered.evidenceDirectory, 'attempt.json');
    const read = readFileSync(attempt);
    assert.equal(statSync(attempt).mode & 0o777, 0o600, 'the first attempt');
    assert.equal(JSON.parse(read).transcriptPath, f.event.transcript_path);
    assert.equal(denial(handle(f, f.retry)), undefined);
    const taken = readFileSync(attempt);
    writeFileSync(attempt, read);
    assert.match(
      denial(handle(f, { ...f.event, tool_use_id: 'tool-3' })) ?? '',
      /task already attempted/u,
    );
    writeFileSync(attempt, taken);
    assert.equal(attemptOf(f).toolUseId, 'tool-2');
    const written = readdirSync(f.registered.evidenceDirectory).filter((name) =>
      /^attempt(?:-retry-.*)?\.json$/u.test(name),
    );
    assert.equal(written.length, 2, written.join());
    for (const name of written)
      assert.equal(statSync(join(f.registered.evidenceDirectory, name)).mode & 0o777, 0o600, name);
    assert.deepEqual(
      readdirSync(f.registered.evidenceDirectory).filter((name) => name.includes('.tmp')),
      [],
    );
  });
test('one of eight retries at the same time is taken (S216 F-1)', async (t) => {
  const f = refusedCall(t);
  const outputs = await Promise.all(
    Array.from(
      { length: 8 },
      (_, index) =>
        new Promise((done, fail) => {
          const child = spawn(process.execPath, [hookScript, '--hook'], {
            cwd: f.root,
            env: { ...process.env, CLAUDE_PROJECT_DIR: f.root },
          });
          let out = '';
          child.stdout.on('data', (chunk) => (out += chunk));
          child.on('error', fail);
          child.on('close', () => done(JSON.parse(out || '{}')));
          child.stdin.end(JSON.stringify({ ...f.retry, tool_use_id: `tool-${index + 2}` }));
        }),
    ),
  );
  const taken = outputs.flatMap((out, index) => (denial(out) === undefined ? [index] : []));
  assert.equal(taken.length, 1, JSON.stringify(outputs.map(denial)));
  assert.equal(attemptOf(f).toolUseId, `tool-${taken[0] + 2}`);
});

// KNU-CFG 14③ goal 6 (S141 K4, D-KC-18): the file guard asks (`ask`, never allow) before a main-thread Edit, Write or
// NotebookEdit of a path an open review packet of this checkout binds, or a path a launched, uncompleted native task of
// this checkout compares at settlement (`unattributable-change`). Every other write is left alone.
const PACKET_DIR = '.artifacts/state/claude-review-packets';
function plantPacket(
  root,
  { reviewId = 'a0000001-00000001', files, settled = false, launched = true, expiresAt } = {},
) {
  root = realpathSync(root);
  mkdirSync(join(root, PACKET_DIR), { recursive: true });
  writeFileSync(
    join(root, PACKET_DIR, `${reviewId}.inputs.json`),
    JSON.stringify({
      schema: 'claude-review-inputs/v1',
      reviewId,
      files: files ?? { 'sample.txt': `sha256:${'1'.repeat(64)}` },
    }),
  );
  writeFileSync(join(root, PACKET_DIR, `${reviewId}.open.json`), JSON.stringify({ reviewId }));
  const taskId = randomUUID();
  const dir = join(root, '.artifacts/state/claude-native', taskId);
  mkdirSync(dir, { recursive: true });
  const prompt = `Review.\nKNU_REVIEW_PACKET_FILE:${PACKET_DIR}/${reviewId}.json sha256:${'0'.repeat(64)}\nRead it first.`;
  writeFileSync(
    join(dir, 'task.json'),
    JSON.stringify({
      record: {
        version: 1,
        taskId,
        root,
        sessionId: randomUUID(),
        prompt,
        input: {
          nativeRequest: {
            issuedAt: new Date(Date.now() - 60_000).toISOString(),
            expiresAt: expiresAt ?? new Date(Date.now() + 15 * 60_000).toISOString(),
            task: { role: 'knu_reviewer' },
          },
        },
      },
      invocation: { subagent_type: 'knu_reviewer', prompt },
    }),
  );
  if (launched) writeFileSync(join(dir, 'launch.json'), '{}');
  if (settled)
    writeFileSync(join(root, PACKET_DIR, `${reviewId}.settled.json`), JSON.stringify({ taskId }));
  return { reviewId, taskId };
}
const asked = (run) => {
  const out = guarded(run).hookSpecificOutput;
  return out?.permissionDecision === 'ask' ? out.permissionDecisionReason : null;
};

test('file guard asks before a main-thread write to a path an open review packet binds (KNU-CFG 14③ goal 6)', (t) => {
  const f = setup(t);
  const { reviewId, taskId } = plantPacket(f.root);
  for (const tool of ['Edit', 'Write', 'NotebookEdit']) {
    const reason = asked(runGuard(f.root, fileEvent(f, tool, join(f.root, 'sample.txt'))));
    assert.ok(reason, `${tool}: ask`);
    for (const part of [reviewId, taskId, 'sample.txt', 'open review packet', 'settle', 'discard'])
      assert.ok(reason.includes(part), `${tool}: ${part} in ${reason}`);
  }
  assert.deepEqual(guarded(runGuard(f.root, fileEvent(f, 'Write', join(f.root, 'other.txt')))), {});
});

test('file guard asks before a main-thread write a launched, uncompleted native task compares at settlement (KNU-CFG 14③ goal 6)', (t) => {
  const f = launchedChild(t);
  for (const path of ['sample.txt', 'new.md']) {
    const reason = asked(runGuard(f.root, fileEvent(f, 'Write', join(f.root, path))));
    assert.ok(reason, `${path}: ask`);
    for (const part of [f.registered.taskId, path, 'unattributable-change', 'settle', 'discard'])
      assert.ok(reason.includes(part), `${path}: ${part} in ${reason}`);
  }
  // An ignored path is outside the settlement inventory.
  assert.deepEqual(
    guarded(runGuard(f.root, fileEvent(f, 'Write', join(f.root, '.artifacts/notes.md')))),
    {},
  );
});

test('file guard asks before any main-thread write while an open review packet has an unreadable inputs manifest (KNU-CFG 14③ goal 6)', (t) => {
  const f = setup(t);
  const { reviewId, taskId } = plantPacket(f.root);
  writeFileSync(join(realpathSync(f.root), PACKET_DIR, `${reviewId}.inputs.json`), '{');
  for (const path of ['sample.txt', 'other.txt']) {
    const reason = asked(runGuard(f.root, fileEvent(f, 'Write', join(f.root, path))));
    assert.ok(reason, `${path}: ask`);
    for (const part of [reviewId, taskId, 'inputs manifest unreadable'])
      assert.ok(reason.includes(part), `${path}: ${part} in ${reason}`);
  }
});

test('file guard asks before a main-thread write to an ignored file a launched task reads (KNU-CFG 14③ goal 6)', (t) => {
  const f = setup(t, (g) => {
    writeFileSync(join(g.root, '.git/info/exclude'), '.artifacts/\nnotes.local\n');
    writeFileSync(join(g.root, 'notes.local'), 'before');
    g.input.nativeRequest.task.readScope = ['sample.txt', 'notes.local'];
  });
  handle(f);
  handle(f, {
    ...f.event,
    hook_event_name: 'PostToolUse',
    tool_response: {
      status: 'async_launched',
      agentId: 'scope-child',
      resolvedModel: f.options.expectedResolvedModel,
      prompt: f.registered.invocation.prompt,
    },
  });
  assert.ok(existsSync(join(f.registered.evidenceDirectory, 'launch.json')));
  const reason = asked(runGuard(f.root, fileEvent(f, 'Write', join(f.root, 'notes.local'))));
  assert.ok(reason, 'notes.local: ask');
  for (const part of [f.registered.taskId, 'notes.local', 'unattributable-change'])
    assert.ok(reason.includes(part), `${part} in ${reason}`);
  // An ignored path the read scope does not name stays outside the settlement inventory.
  assert.deepEqual(
    guarded(runGuard(f.root, fileEvent(f, 'Write', join(f.root, '.artifacts/notes.md')))),
    {},
  );
});

test('file guard leaves writes alone once the task completed or was released (KNU-CFG 14③ goal 6 control)', (t) => {
  const done = launchedChild(t, 'done-child');
  handle(done, done.stop);
  done.notify();
  completeClaudeNativeTask(done.registered.taskId, {}, { root: done.root });
  assert.ok(existsSync(join(done.registered.evidenceDirectory, 'completion.json')));
  assert.deepEqual(
    guarded(runGuard(done.root, fileEvent(done, 'Write', join(done.root, 'sample.txt')))),
    {},
  );
  const released = launchedChild(t, 'released-child');
  releaseClaudeNativeTask(released.registered.taskId, { root: released.root, ended: true });
  assert.deepEqual(
    guarded(
      runGuard(released.root, fileEvent(released, 'Write', join(released.root, 'sample.txt'))),
    ),
    {},
  );
});

test('file guard leaves writes alone for a closed or expired unlaunched packet and keeps the subagent deny (KNU-CFG 14③ goal 6 control)', (t) => {
  const f = setup(t);
  plantPacket(f.root, { reviewId: 'a0000002-00000002', settled: true });
  plantPacket(f.root, {
    reviewId: 'a0000003-00000003',
    launched: false,
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  });
  assert.deepEqual(
    guarded(runGuard(f.root, fileEvent(f, 'Write', join(f.root, 'sample.txt')))),
    {},
  );
  const child = { agent_id: 'child-1', agent_type: 'knu_explorer' };
  const evidence = join(f.registered.evidenceDirectory, 'completion.json');
  assert.ok(denied(runGuard(f.root, fileEvent(f, 'Write', evidence, child))));
});

// ---- The models a task ran on (OSS-RL P10 goals 8 and 9, umbrella D-OSS-20 ④): rows M1-M17, M19 and M20 of the model
// decision table. A registration names no version (any), names one (named) or takes the result of that one only (exact).
// Without exact, another model never refuses the result: every record of the run names the models and their marks. ----
const OPUS = 'claude-opus-5-6'; // the role table's knu_reviewer model
const SONNET = 'claude-sonnet-5-6'; // the role table's knu_explorer model
const NOVA = 'claude-nova-1'; // no capability row, and no family in its name
const MODES = {
  any: () => ({ expectedResolvedModel: undefined }),
  named: (model) => ({ expectedResolvedModel: model }),
  exact: (model) => ({ expectedResolvedModel: model, exactModel: true }),
};
// Registers an explorer extraction, or a reviewer of a settled subject; `pin` is the model its role file names.
function modelTask(t, options = {}) {
  const { role, mode, version, pin } = {
    role: 'knu_reviewer',
    mode: 'any',
    version: OPUS,
    ...options,
  };
  const models = MODES[mode](version);
  const pinned = (f) => pin && writeRole(f.root, role, 'Read, Grep, Glob', 'Bounded.', pin);
  if (role === 'knu_reviewer') {
    const { subject, packet, builderLinkedTo } = reviewedSubject(t, pinned);
    return { ...reviewer(t, subject, packet, { models }), packet, builderLinkedTo };
  }
  return setup(t, (f) => {
    if (pin) {
      pinned(f);
      delete f.input.currentSnapshot;
    }
    f.input.nativeRequest.profileId = 'bounded-standard';
    f.input.nativeRequest.task.role = role;
    Object.assign(f.options, models);
  });
}
const evidenceOf = (f, name) => {
  const path = join(f.registered.evidenceDirectory, name);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
};
const reviewText = (f) =>
  reviewResult(f.packet, f.selfNamed === undefined ? 'unknown' : f.selfNamed);
// Runs the registered call to its end. The host resolves `launched`, and the child writes a row on each model of
// `rows` (an ID, or {model, effort}), the last one its answer. `modelsUsed: null` is a foreground response that does not
// list the models. Returns what the hooks told the Parent.
function runOn(f, { launched, rows = [launched], background = false, modelsUsed, input } = {}) {
  const event = { ...f.event, ...(input ? { tool_input: input } : {}) };
  const written = rows.map((row) => (typeof row === 'object' ? row : { model: row }));
  const agentId = agentIdOf(f);
  const { invocation } = f.registered;
  const text = f.packet ? JSON.stringify(reviewText(f)) : 'oracle';
  assert.deepEqual(handle(f, event), {}, 'the call is admitted');
  const last = { effort: ROLE_EFFORT[invocation.subagent_type], ...written.at(-1) };
  const parentPath = writeChildTranscript(f.root, {
    sessionId: f.event.session_id,
    agentId,
    prompt: invocation.prompt,
    model: last.model,
    effort: last.effort ?? undefined,
    text,
    tools: written.slice(0, -1).map((row) => ({
      name: 'Read',
      input: { file_path: join(realpathSync(f.root), 'sample.txt') },
      effort: ROLE_EFFORT[invocation.subagent_type],
      ...row,
    })),
  });
  const post = (response) =>
    handle(f, {
      ...event,
      hook_event_name: 'PostToolUse',
      transcript_path: parentPath,
      tool_response: { agentId, resolvedModel: launched, ...response },
    }).hookSpecificOutput?.additionalContext ?? '';
  if (!background) {
    const used = modelsUsed === undefined ? written.map(({ model }) => model) : modelsUsed;
    return {
      end: post({
        status: 'completed',
        content: [{ type: 'text', text }],
        ...(used === null ? {} : { modelsUsed: used }),
      }),
    };
  }
  const start = post({ status: 'async_launched', prompt: invocation.prompt });
  const notice = `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${f.event.tool_use_id}</tool-use-id>\n<status>completed</status>\n</task-notification>`;
  appendFileSync(
    parentPath,
    `${JSON.stringify(attachmentRow()({ sessionId: f.event.session_id, prompt: notice }))}\n`,
  );
  handle(f, {
    hook_event_name: 'SubagentStop',
    session_id: f.event.session_id,
    cwd: f.root,
    agent_id: agentId,
    agent_type: invocation.subagent_type,
    agent_transcript_path: childPathOf(f),
    transcript_path: parentPath,
  });
  return { start };
}
const observe = (f) => observeClaudeNativeTask(f.registered.taskId, { root: f.root });
function judge(f) {
  const semantic = semanticResult(f);
  if (f.packet) semantic.reviewResult = reviewText(f);
  return completeClaudeNativeTask(f.registered.taskId, semantic, { root: f.root });
}
const MARKS = ['notUpgraded', 'differsFromRequested', 'unknownModel'];
const assertNotice = (notice, use, what) => {
  for (const model of use.modelsUsed)
    assert.ok(notice.includes(model), `${what}: ${model} in ${notice}`);
  for (const mark of MARKS)
    assert.equal(notice.includes(mark), Object.hasOwn(use, mark), `${what}: ${mark} in ${notice}`);
};
// The accepted run: each record says what was known when it was written (section 6 of the table).
function assertRecorded(f, run, { launch, completed, settled }) {
  if (launch) {
    assert.ok(evidenceOf(f, 'launch.json'), `launch.json is written: ${run.start}`);
    assert.deepEqual(evidenceOf(f, 'launch.json').modelUse, launch, 'launch.json');
    assertNotice(run.start, launch, 'the launch notice');
  }
  const completion = evidenceOf(f, 'completion.json');
  assert.ok(completion, `completion.json is written: ${observe(f).errors.join()}`);
  assert.deepEqual(completion.errors, [], 'the completion takes any model');
  assert.deepEqual(completion.modelUse, completed ?? settled, 'completion.json');
  assert.equal(
    completion.resolvedModel,
    settled.resolvedModel,
    'the observed model, not the registered one',
  );
  if (run.end) {
    assertNotice(run.end, completed ?? settled, 'the completion notice');
    assert.match(run.end, /: child completed; effort, semantic acceptance and QA are judged/u);
  }
  const observed = observe(f);
  assert.deepEqual(observed.errors, [], 'the settlement takes any model');
  assert.deepEqual(observed.modelUse, settled, 'the settlement observation');
  const done = judge(f);
  assert.deepEqual(done.errors, []);
  assert.deepEqual(done.modelUse, settled, 'the settlement output');
  assert.deepEqual(evidenceOf(f, 'accepted.json').modelUse, settled, 'accepted.json');
  return done;
}
// What a named registration of OPUS adds to a run that used another model.
const DIFFERS = { any: {}, named: { requestedModel: OPUS, differsFromRequested: true } };

const refusedRegistration = (t, options, reason) =>
  assert.throws(() => modelTask(t, options), reason, JSON.stringify(options));
const inputKeys = (f) =>
  [f.registered.invocation, f.registered.agentInput].map((input) => input.model);

test('a registration names a version only when it wants one (R10-8 M1·M2)', (t) => {
  for (const role of ['knu_explorer', 'knu_reviewer']) {
    const any = modelTask(t, { role });
    assert.equal(recordOf(any).expectedResolvedModel, null, `M1: ${role} without a version`);
    const nova = modelTask(t, { role, mode: 'named', version: NOVA });
    assert.equal(
      recordOf(nova).expectedResolvedModel,
      NOVA,
      `M2: ${role} on a family not seen before`,
    );
    refusedRegistration(
      t,
      { role, mode: 'exact', version: undefined },
      /exact-model-version-required/u,
    );
    refusedRegistration(t, { role, mode: 'exact', version: NOVA }, /exact-model-alias-missing/u);
    assert.equal(
      recordOf(modelTask(t, { role, mode: 'exact', version: NOVA, pin: NOVA })).exactModel,
      true,
      `M2: the ${role} role file names the version`,
    );
  }
  for (const version of [
    'opus',
    'gpt-6',
    '',
    null,
    'claude-',
    'claude-a b',
    `claude-${'a'.repeat(130)}`,
  ])
    refusedRegistration(t, { mode: 'named', version }, /exact expected model required/u);
  assert.throws(
    () => setup(t, (f) => Object.assign(f.options, { exactModel: 'yes' })),
    /exact-model-format/u,
  );
});

test('the registered call names a model only when the role file does not say it (R10-8 M3-M5b)', (t) => {
  const explorer = { role: 'knu_explorer' };
  const pinned = { pin: OPUS };
  for (const [row, options, model] of [
    ['M3 another family than the profile', { ...explorer, mode: 'named', version: OPUS }, 'opus'],
    ['M3 the same, exact', { ...explorer, mode: 'exact', version: OPUS }, 'opus'],
    ['M4 no version', pinned, undefined],
    ['M4 the version of the role file', { ...pinned, mode: 'named' }, undefined],
    ['M4 the same, exact', { ...pinned, mode: 'exact' }, undefined],
    ['M4 a role file without a model', {}, 'opus'],
    ['M4 another role', explorer, 'sonnet'],
    ['M5 another version', { ...pinned, mode: 'named', version: 'claude-opus-5-5' }, 'opus'],
    ['M5 another family', { ...pinned, mode: 'named', version: SONNET }, 'sonnet'],
    ['M5 the same, exact', { ...pinned, mode: 'exact', version: SONNET }, 'sonnet'],
    ['M5b a family without an alias', { ...pinned, mode: 'named', version: NOVA }, undefined],
    ['M5b another role', { ...explorer, mode: 'named', version: NOVA }, undefined],
  ]) {
    const f = modelTask(t, options);
    assert.deepEqual(inputKeys(f), [model, model], row);
    assert.equal(Object.hasOwn(f.registered.invocation, 'model'), model !== undefined, row);
    const short = { ...f.event, tool_input: f.registered.agentInput };
    assert.deepEqual(
      handle(f, short).hookSpecificOutput?.updatedInput,
      f.registered.invocation,
      row,
    );
  }
  refusedRegistration(t, { ...pinned, mode: 'exact', version: NOVA }, /exact-model-alias-missing/u);
});

const withoutModel = ({ model: _model, ...input }) => input;
// Runs with the subagent model forced by the environment, as Claude Code reads it.
function forcedTo(model, run, force = '1') {
  const saved = ['CLAUDE_CODE_SUBAGENT_MODEL_FORCE', 'CLAUDE_CODE_SUBAGENT_MODEL'].map((key) => [
    key,
    process.env[key],
  ]);
  process.env.CLAUDE_CODE_SUBAGENT_MODEL_FORCE = force;
  process.env.CLAUDE_CODE_SUBAGENT_MODEL = model;
  try {
    return run();
  } finally {
    for (const [key, value] of saved)
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  }
}
for (const mode of ['any', 'named'])
  test(`a forced subagent model runs and is recorded: ${mode} (R10-8 M6)`, (t) => {
    const HAIKU = 'claude-haiku-5-5';
    const settled = {
      resolvedModel: HAIKU,
      modelsUsed: [HAIKU],
      notUpgraded: true,
      ...DIFFERS[mode],
    };
    for (const background of [true, false]) {
      const f = modelTask(t, { mode });
      assert.equal(f.registered.invocation.model, 'opus');
      const input = withoutModel(f.registered.invocation);
      const run = forcedTo('haiku', () => runOn(f, { launched: HAIKU, background, input }));
      assertRecorded(f, run, { launch: background && settled, settled });
    }
    const g = modelTask(t, { mode });
    const short = withoutModel(g.registered.agentInput);
    const injected = forcedTo('haiku', () => handle(g, { ...g.event, tool_input: short }));
    assert.deepEqual(
      injected.hookSpecificOutput?.updatedInput,
      withoutModel(g.registered.invocation),
      'the short input is completed without the argument the tool does not have',
    );
    // Nothing but the missing argument is taken there.
    for (const patch of [{ description: 'x' }, { model: 'sonnet' }]) {
      const h = modelTask(t, { mode });
      const tool_input = { ...withoutModel(h.registered.invocation), ...patch };
      assert.match(
        denial(forcedTo('haiku', () => handle(h, { ...h.event, tool_input }))) ?? '',
        /native input\/model mismatch/u,
        JSON.stringify(patch),
      );
    }
  });
test('an exact registration runs only when the forced model can be its version (R10-8 M6)', (t) => {
  const pre = (model) => {
    const f = modelTask(t, { mode: 'exact' });
    const tool_input = withoutModel(f.registered.invocation);
    return denial(forcedTo(model, () => handle(f, { ...f.event, tool_input })));
  };
  assert.match(pre('haiku') ?? '', /conflicting ambient forced model/u);
  assert.match(pre('claude-opus-5-5') ?? '', /conflicting ambient forced model/u);
  for (const model of ['opus', OPUS]) assert.equal(pre(model), undefined, model);
});
for (const mode of ['any', 'named', 'exact'])
  test(`without a forced model the call names the registered model: ${mode} (R10-8 M6b)`, (t) => {
    const mismatch = /native input\/model mismatch/u;
    for (const change of [withoutModel, (input) => ({ ...input, model: 'sonnet' })])
      for (const form of ['invocation', 'agentInput']) {
        const f = modelTask(t, { mode });
        const event = { ...f.event, tool_input: change(f.registered[form]) };
        assert.match(denial(handle(f, event)) ?? '', mismatch, form);
        assert.match(denial(forcedTo('opus', () => handle(f, event), '0')) ?? 'admitted', mismatch);
      }
    const f = modelTask(t, { mode });
    assert.deepEqual(handle(f), {});
    const after = handle(f, {
      ...f.event,
      hook_event_name: 'PostToolUse',
      tool_input: withoutModel(f.event.tool_input),
      tool_response: { status: 'completed', agentId: 'child', resolvedModel: OPUS, content: [] },
    });
    assert.match(after.hookSpecificOutput.additionalContext, mismatch);
    assert.equal(evidenceOf(f, 'completion.json'), null);
  });

for (const mode of ['any', 'named', 'exact'])
  test(`a response without a model name is refused: ${mode} (R10-8 M8)`, (t) => {
    for (const launched of [undefined, 42, '', '<synthetic>']) {
      const f = modelTask(t, { role: 'knu_explorer', mode, version: SONNET });
      const { start } = runOn(f, { launched, rows: [SONNET], background: true });
      const expected = mode === 'exact' ? SONNET : 'a model name';
      assert.ok(
        start.includes(`NOT VERIFIED: async launch model mismatch: expected ${expected}, observed`),
        `${launched}: ${start}`,
      );
      assert.equal(evidenceOf(f, 'launch.json'), null, String(launched));
      const g = modelTask(t, { role: 'knu_explorer', mode, version: SONNET });
      runOn(g, { launched, rows: [SONNET] });
      const completion = evidenceOf(g, 'completion.json');
      assert.deepEqual(completion.errors, ['effective-model-mismatch'], String(launched));
      assert.equal(completion.modelUse, null, 'nothing to record');
      assert.equal(judge(g).valid, false, String(launched));
    }
  });

// [row, launched, rows, every model used, the exact reason in the background, the exact reason in the foreground]
const MODEL_RUNS = [
  [
    'M7·M9 another model from the start',
    { launched: SONNET, rows: [SONNET] },
    [SONNET],
    /async launch model mismatch: expected claude-opus-5-6, observed claude-sonnet-5-6/u,
    'effective-model-mismatch',
  ],
  [
    'M10 a model change on the way',
    { launched: OPUS, rows: [OPUS, SONNET] },
    [OPUS, SONNET],
    /stopped-task-settlement-failed: transcript model mismatch: expected claude-opus-5-6; model rows 2, unexpected claude-sonnet-5-6×1/u,
    'model-changed',
  ],
  [
    'M11 a transcript on another model than the launched one',
    { launched: OPUS, rows: [SONNET], modelsUsed: null },
    [OPUS, SONNET],
    /stopped-task-settlement-failed: transcript model mismatch: expected claude-opus-5-6; model rows 1, unexpected claude-sonnet-5-6×1/u,
    'effort-transcript-foreign',
  ],
];
for (const [row, how, used, backgroundReason, foregroundReason] of MODEL_RUNS)
  for (const background of [true, false]) {
    const where = background ? 'background' : 'foreground';
    for (const mode of ['any', 'named'])
      test(`${row} is taken and recorded: ${mode}, ${where} (R10-8)`, (t) => {
        const f = modelTask(t, { mode });
        const run = runOn(f, { ...how, background });
        const [launched] = used;
        const requested = mode === 'named' ? { requestedModel: OPUS } : {};
        const alone =
          launched === OPUS
            ? { resolvedModel: OPUS, modelsUsed: [OPUS], ...requested }
            : {
                resolvedModel: launched,
                modelsUsed: [launched],
                notUpgraded: true,
                ...DIFFERS[mode],
              };
        const done = assertRecorded(f, run, {
          launch: background && alone,
          completed: !background && how.modelsUsed === null ? alone : undefined,
          settled: {
            resolvedModel: launched,
            modelsUsed: used,
            notUpgraded: true,
            ...DIFFERS[mode],
          },
        });
        assert.deepEqual(
          done.modelWarnings,
          [
            'role-model-differs: knu_reviewer complex-critical ran on claude-sonnet-5-6, the role table lists claude-opus-5-6 (Claude Code 2.1.354); check whether the role table needs the new model',
          ],
          'M20',
        );
        // M16: the receipt keeps the observed model, and the subject finishes on this review.
        assert.equal(evidenceOf(f, 'review-receipt.json').reviewerResolvedModel, launched);
        assert.deepEqual(f.builderLinkedTo(f).errors, []);
      });
    test(`${row} refuses an exact registration: ${where} (R10-8)`, (t) => {
      const f = modelTask(t, { mode: 'exact' });
      const run = runOn(f, { ...how, background });
      const { errors, observedEfforts } = observe(f);
      if (background) {
        assert.match([run.start, ...errors].join('\n'), backgroundReason);
        assert.equal(evidenceOf(f, 'launch.json') === null, how.launched !== OPUS);
        assert.equal(evidenceOf(f, 'completion.json'), null);
      } else {
        assert.ok(errors.includes(foregroundReason), errors.join());
        // An exact registration reads no effort from a transcript it does not take.
        if (foregroundReason === 'effort-transcript-foreign') assert.deepEqual(observedEfforts, []);
        else assert.match(run.end, new RegExp(`: NOT COMPLETE: .*${foregroundReason}`, 'u'));
        assert.equal(judge(f).valid, false);
      }
      assert.equal(evidenceOf(f, 'accepted.json'), null);
    });
  }

// Section 3 of the table (which reviews are not upgraded), M19 and M20.
for (const [model, marks, warned] of [
  [OPUS, {}, []],
  ['claude-opus-5-5', {}, ['role-model-differs']],
  [
    'claude-opus-9-1',
    { unknownModel: ['claude-opus-9-1'] },
    ['model-unlisted', 'role-model-differs'],
  ],
  [NOVA, { notUpgraded: true, unknownModel: [NOVA] }, ['model-unlisted', 'role-model-differs']],
])
  test(`a review on ${model} carries its marks and warnings (R10-8 M19·M20)`, (t) => {
    const settled = { resolvedModel: model, modelsUsed: [model], ...marks };
    const reasons = ({ modelWarnings = [] }) => modelWarnings.map((line) => line.split(':')[0]);
    for (const background of [true, false]) {
      const f = modelTask(t, {});
      const run = runOn(f, { launched: model, background });
      const done = assertRecorded(f, run, { launch: background && settled, settled });
      assert.deepEqual(reasons(done), warned);
      assert.deepEqual(reasons(observe(f)), warned);
    }
    if (model === NOVA) return; // no call can ask for that version (M2)
    const exact = modelTask(t, { mode: 'exact', version: model });
    const run = runOn(exact, { launched: model });
    const done = assertRecorded(exact, run, { settled: { ...settled, requestedModel: model } });
    assert.deepEqual(reasons(done), warned, 'exact warns alike');
  });
test('only a reviewer can be a review that is not upgraded (R10-8 section 3)', (t) => {
  const f = modelTask(t, { role: 'knu_explorer' });
  const run = runOn(f, { launched: OPUS, rows: [OPUS], background: true });
  const settled = { resolvedModel: OPUS, modelsUsed: [OPUS] };
  // OPUS is another role's model, so its rows are held to the explorer's effort.
  assertRecorded(f, run, { launch: settled, settled });
});

const EFFORT_REFUSED = { xhigh: 'effort-mismatch', null: 'effort-unobserved' };
const EFFORT_SEEN = { xhigh: ['xhigh'], null: ['not recorded'] };
for (const effort of ['xhigh', null])
  for (const [row, model, listed] of [
    ['M13 the listed model', SONNET, true],
    ['M13 a model listed for another role', OPUS, true],
    ['M14 a model outside the role table', 'claude-sonnet-5-5', false],
  ])
    test(`${row} at ${effort ?? 'no recorded'} effort (R10-8)`, (t) => {
      for (const mode of ['any', 'named', 'exact']) {
        const f = modelTask(t, { role: 'knu_explorer', mode, version: model });
        const run = runOn(f, { launched: model, rows: [{ model, effort }] });
        if (listed || mode === 'exact') {
          const { errors, observedEfforts } = observe(f);
          assert.deepEqual(errors, [EFFORT_REFUSED[effort]], mode);
          assert.deepEqual(observedEfforts, effort ? [effort] : [], mode);
          assert.equal(judge(f).valid, false, mode);
          assert.equal(evidenceOf(f, 'accepted.json'), null, mode);
          continue;
        }
        const requested = mode === 'named' ? { requestedModel: model } : {};
        const completed = { resolvedModel: model, modelsUsed: [model], ...requested };
        const effortDiffers = [{ model, efforts: EFFORT_SEEN[effort] }];
        assertRecorded(f, run, { completed, settled: { ...completed, effortDiffers } });
      }
    });
test('each model is held to the effort of its own rows (R10-8 M13·M14)', (t) => {
  const run = (rows) => {
    const f = modelTask(t, { role: 'knu_explorer' });
    runOn(f, { launched: rows[0].model, rows });
    return observe(f);
  };
  const other = { model: 'claude-sonnet-5-5', effort: 'xhigh' };
  const taken = run([{ model: SONNET, effort: 'high' }, other]);
  assert.deepEqual(taken.errors, []);
  assert.deepEqual(taken.modelUse.effortDiffers, [{ model: other.model, efforts: ['xhigh'] }]);
  assert.deepEqual(taken.observedEfforts, ['high', 'xhigh']);
  assert.deepEqual(
    run([
      { model: SONNET, effort: 'xhigh' },
      { ...other, effort: 'high' },
    ]).errors,
    ['effort-mismatch'],
  );
  // A model the capability table lists without effort has none to compare.
  const effortless = run([{ model: 'claude-haiku-4-5-20251001', effort: null }]);
  assert.deepEqual(effortless.errors, []);
  assert.equal(Object.hasOwn(effortless.modelUse, 'effortDiffers'), false);
});
for (const mode of ['any', 'named', 'exact'])
  test(`no model excuses a transcript that is not the child's: ${mode} (R10-8 M14b)`, (t) => {
    const model = 'claude-sonnet-5-5';
    const rewritten = (from, to) => (path) =>
      writeFileSync(path, readFileSync(path, 'utf8').replaceAll(from, to));
    for (const [change, reason] of [
      [(path) => rmSync(path), 'effort-transcript-pending'],
      [rewritten('"agentId":"child-', '"agentId":"other-'), 'effort-transcript-foreign'],
      [rewritten('KNU_NATIVE_TASK', 'KNU_OTHER_TASK'), 'effort-transcript-foreign'],
      [
        (path) => truncateSync(path, CHILD_TRANSCRIPT_BYTE_LIMIT + 1),
        'effort-transcript-too-large',
      ],
    ]) {
      const f = modelTask(t, { role: 'knu_explorer', mode, version: model });
      runOn(f, { launched: model });
      change(childPathOf(f));
      assert.ok(observe(f).errors.includes(reason), `${reason}: ${observe(f).errors.join()}`);
      if (reason !== 'effort-transcript-pending') continue;
      t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 10 * 60 * 1000 });
      assert.ok(observe(f).errors.includes('effort-unobserved'), 'a transcript that never came');
      t.mock.timers.reset();
    }
  });

test('the observed model replaces the one a reviewer names of itself (R10-8 M15)', (t) => {
  const contradiction = 'review result model contradicts native observation';
  for (const mode of ['any', 'named']) {
    const f = { ...modelTask(t, { mode }), selfNamed: SONNET };
    runOn(f, { launched: OPUS });
    const done = judge(f);
    assert.deepEqual(done.errors, [], mode);
    assert.deepEqual(
      done.modelWarnings,
      [
        'review-result-model: the result names claude-sonnet-5-6; the observed claude-opus-5-6 is recorded',
      ],
      mode,
    );
    assert.equal(done.modelUse.resolvedModel, OPUS, mode);
    assert.deepEqual(f.builderLinkedTo(f).errors, [], mode);
  }
  for (const [mode, selfNamed] of [
    ['exact', SONNET],
    ['any', null],
  ]) {
    const f = { ...modelTask(t, { mode }), selfNamed };
    runOn(f, { launched: OPUS });
    assert.ok(judge(f).errors.includes(contradiction), `${mode} ${selfNamed}`);
  }
  const own = { ...modelTask(t, { mode: 'exact' }), selfNamed: OPUS };
  runOn(own, { launched: OPUS });
  assert.deepEqual(judge(own).errors, [], 'its own model');
});

test('a retry binds to a first task by the models it ran on (R10-8 M17)', (t) => {
  const EFFORTLESS = 'claude-haiku-4-5-20251001';
  // The first task asked for `version` and ran on `model` at `effort`; the retry is the same work again.
  const retry = (version, model, effort) => {
    const f = ladder(t);
    const task = extractionTask(f);
    const models = { expectedResolvedModel: version };
    const first = registerAs(f, { ...task, models });
    runOn(first, { launched: model, rows: [{ model, effort }] });
    const recovery = { of: first.registered.taskId, cause: 'context-missing' };
    return () => registerAs(f, { ...task, models, recovery });
  };
  const own = ROLE_EFFORT.knu_explorer_xhigh;
  const other = otherEffort('knu_explorer_xhigh');
  for (const version of [undefined, EFFORTLESS]) {
    assert.throws(retry(version, EFFORT_HAIKU, other), /recovery-not-ran/u, 'at another effort');
    assert.throws(retry(version, EFFORT_HAIKU, null), /recovery-not-ran/u, 'without an effort');
    assert.equal(
      taskInputOf(retry(version, EFFORT_HAIKU, own)()).recovery.step,
      0,
      'at its effort',
    );
    assert.equal(taskInputOf(retry(version, EFFORTLESS, null)()).recovery.step, 0, 'no effort');
  }
});

// ---- The review index (OSS-RL P11, umbrella D-OSS-42): registration names the tasks it wrote and found. ----
const registryNames = (root) => {
  const base = join(realpathSync(root), '.artifacts/state/claude-native/review-tasks');
  return existsSync(base)
    ? readdirSync(base)
        .flatMap((folder) => readdirSync(join(base, folder)))
        .sort()
    : [];
};

test('a registration names its own task and the older reviewer tasks without a name (R11-3)', (t) => {
  let planted;
  const f = setup(t, (g) => {
    planted = plantPacket(g.root, { settled: true });
  });
  // A subject name is left only for a record the registry can read, which the planted one is not.
  const names = registryNames(f.root);
  assert.equal(names.length, 4, names.join());
  assert.ok(
    names.some((name) => name.startsWith(`${f.registered.taskId}.subject.none.`)),
    'the subject of the task just registered',
  );
  // The names are written after the task record: a name written before it could not say what the record says.
  assert.ok(names.includes(`${f.registered.taskId}.none`), 'the task just registered');
  assert.ok(
    names.some((name) => name.startsWith(`${planted.taskId}.${planted.reviewId}.`)),
    'the older reviewer task',
  );
  assert.ok(
    names.some((name) => name.startsWith(`${planted.taskId}.${planted.reviewId}.closed.`)),
    'its closed packet',
  );
});

test('a registration ends the same when its names cannot be written (R11-3)', (t) => {
  // Root writes into a directory without the write permission, so the case cannot be made there.
  if (process.getuid?.() === 0) return t.skip('needs a user the directory mode holds back');
  let index;
  const f = setup(t, (g) => {
    index = join(realpathSync(g.root), '.artifacts/state/claude-native/review-tasks');
    mkdirSync(index, { recursive: true });
    chmodSync(index, 0o500);
  });
  chmodSync(index, 0o700);
  assert.deepEqual(registryNames(f.root), [], 'no name could be written');
  assert.ok(existsSync(join(f.registered.evidenceDirectory, 'task.json')));
  assert.deepEqual(handle(f), {});
  const { reviewId } = plantPacket(f.root);
  assert.ok(
    asked(runGuard(f.root, fileEvent(f, 'Edit', join(f.root, 'sample.txt')))).includes(reviewId),
    'the guard reads the records',
  );
});
