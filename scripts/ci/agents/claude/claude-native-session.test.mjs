import assert from 'node:assert/strict';
import {
  appendFileSync,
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
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import test from 'node:test';
import {
  ROLE_EFFORT,
  fixture,
  writeChildTranscript,
  writeRole,
} from './fixtures/claude-native-session-fixture.mjs';
import {
  EFFORT_HAIKU,
  REVIEW_PACKET_ID,
  agentIdOf,
  asyncReview,
  attachmentRow,
  childPathOf,
  denial,
  denied,
  effortErrors,
  extractionTask,
  fileEvent,
  finish,
  guarded,
  handle,
  hookScript,
  ladder,
  launchedChild,
  otherEffort,
  ranUnaccepted,
  recordOf,
  registerAs,
  registryNames,
  reviewPacket,
  reviewResult,
  reviewedSubject,
  reviewer,
  runGuard,
  runHook,
  semanticResult,
  setup,
  sha256,
  shortInput,
  subjectTask,
  taskInputOf,
} from './fixtures/claude-native-session-shared.mjs';
import {
  registerClaudeNativeTask,
  handleClaudeNativeSessionEvent,
  completeClaudeNativeTask,
  observeClaudeNativeTask,
  releaseClaudeNativeTask,
} from '../../../agents/claude/native-session.mjs';
import {
  prepareClaudeNativeTask,
  settleClaudeNativeTask,
} from '../../../agents/claude/native-task-helper.mjs';
import * as policy from '../../../agents/claude/model-policy.mjs';
import { buildTaskEnvelope } from '../../../agents/common/intake-policy.mjs';
// New exports are read through the namespace, so a missing one fails its own test and not the file.
import * as sessionModule from '../../../agents/claude/native-session.mjs';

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
