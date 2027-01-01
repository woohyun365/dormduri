// Helpers that claude-native-session.test.mjs and claude-native-session-groups-and-models.test.mjs both use.

import assert from 'node:assert/strict';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  rmSync,
  realpathSync,
  existsSync,
} from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  ROLE_EFFORT,
  fixture,
  writeChildTranscript,
  writeRole,
} from './claude-native-session-fixture.mjs';
import {
  registerClaudeNativeTask,
  handleClaudeNativeSessionEvent,
  completeClaudeNativeTask,
  observeClaudeNativeTask,
  writeClaudeNativeSubjectResponse,
} from '../../../../agents/claude/native-session.mjs';

// `adjust(f)` changes the fixture before registration.
export function setup(t, adjust) {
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
export function handle(f, event = f.event) {
  return handleClaudeNativeSessionEvent(event, { root: f.root });
}
// A foreground completion: the finished child's transcript sits beside the parent transcript the
// PostToolUse event names, with the role's effort on each assistant row unless a case overrides it.
// Each registered task gets its own child id, so two children never share a transcript path.
export const agentIdOf = (f) => `child-${f.registered.taskId.slice(0, 8)}`;
export function finish(f, patch = {}, child = {}) {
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

export function semanticResult(f) {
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

// A read-only repository read that requires independent review; its owner is the builder a review names.
// `adjust(f)` changes the fixture before its files are added and the task is registered.
export function subjectTask(t, adjust) {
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
export const REVIEW_PACKET_ID = 'review-natrev00-0000beef';
// A settled read-only subject's response is review input: review writes it once beside the task record.
export function subjectResponse(subject) {
  return existsSync(join(subject.registered.evidenceDirectory, 'completion.json'))
    ? [writeClaudeNativeSubjectResponse(subject.registered.taskId, { root: subject.root })]
    : [];
}
export function reviewPacket(subject, snapshot) {
  const { basePacket } = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../common/fixtures/cross-model-handoff-cases.json')),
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

export function reviewResult(packet, model, verdict = 'PASS') {
  const { baseResult } = JSON.parse(
    readFileSync(join(import.meta.dirname, '../../common/fixtures/cross-model-handoff-cases.json')),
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

export const PROMPT_RECORD_DIR = '.artifacts/state/claude-review-packets';
export const sha256 = (value) => `sha256:${createHash('sha256').update(value).digest('hex')}`;
export function writePromptRecord(root, packet, prompt) {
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
export function reviewer(t, subject, packet, options = {}) {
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

export function reviewedSubject(t, adjust) {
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

// Settles a reviewer through SubagentStop + parent notification, as ordinary auto does.
export function asyncReview(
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

export const attachmentRow =
  (processSessionId) =>
  ({ sessionId, prompt }) => ({
    type: 'attachment',
    isSidechain: false,
    sessionId,
    session_id: processSessionId ?? sessionId,
    attachment: { type: 'queued_command', commandMode: 'task-notification', prompt },
  });

// A task directory copied from another checkout, a damaged record or a broken launch file must not
// stop unmanaged messaging or another child's stop from being recorded. Completion still refuses it.
export const hookScript = new URL('../../../../agents/claude/native-session.mjs', import.meta.url)
  .pathname;
export function runHook(root, event, env = {}) {
  return spawnSync(process.execPath, [hookScript, '--hook'], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, ...env },
    input: JSON.stringify(event),
    encoding: 'utf8',
  });
}

// Registers a launched background child whose stop has not been seen yet.
export function launchedChild(t, agentId = 'async-child', preInput) {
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

// The Lead may call Agent with a short input that names the registered task; PreToolUse injects the
// registered invocation. The short input is built here from the invocation itself, not from any
// field the helper returns, so it exists before the change too.
export const shortInput = ({ description, subagent_type, model, prompt }) => ({
  description,
  subagent_type,
  model,
  prompt: prompt.slice(prompt.lastIndexOf('KNU_NATIVE_TASK:')),
});
export const denial = (out) => out.hookSpecificOutput?.permissionDecisionReason;

// The file guard runs as its own CLI entry, so these tests spawn it instead of importing it.
export function runGuard(root, event, input = JSON.stringify(event)) {
  return spawnSync(process.execPath, [hookScript, '--hook', '--file-guard'], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    input,
    encoding: 'utf8',
  });
}
export function fileEvent(f, tool, path, patch = {}) {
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
export function guarded(run) {
  assert.equal(run.status, 0, run.stderr);
  const out = JSON.parse(run.stdout);
  assert.doesNotMatch(run.stdout, /"allow"/u);
  return out;
}
export const denied = (run) => guarded(run).hookSpecificOutput?.permissionDecision === 'deny';

// Effort is judged when the task is observed (settle/complete), never frozen into completion.json.
export const effortErrors = (f) =>
  observeClaudeNativeTask(f.registered.taskId, { root: f.root }).errors.filter((e) =>
    e.startsWith('effort-'),
  );
export const recordOf = (f) =>
  JSON.parse(readFileSync(join(f.registered.evidenceDirectory, 'task.json'))).record;
export const childPathOf = (f, agentId = agentIdOf(f)) =>
  join(
    realpathSync(f.root),
    '.artifacts/transcripts',
    f.event.session_id,
    'subagents',
    `agent-${agentId}.jsonl`,
  );

// Recovery: one retry, bound to a first task that ran, was observed and was not accepted, climbs one
// ladder step without changing the task facts. Every other bound retry is refused before any write.
export const LADDER_MODEL = {
  'bounded-standard': 'claude-sonnet-5-5',
  'complex-critical': 'claude-opus-5-5',
};
export function ladder(t) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  return { ...f, sessionId: randomUUID() };
}
// `models` replaces the version the registration names, as in `reviewer`.
export function registerAs(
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
export function ranUnaccepted(g, child = {}) {
  assert.deepEqual(handle(g), {});
  finish(g, {}, child);
  const r = semanticResult(g);
  r.acceptance[0].passed = false;
  assert.equal(completeClaudeNativeTask(g.registered.taskId, r, { root: g.root }).valid, false);
  return g;
}
export const taskInputOf = (g) => recordOf(g).input.nativeRequest.task;

// Only an exact ID the capability table lists without effort skips the effort comparison. Any other
// Haiku ID is held to the role effort, so a child at another effort is refused at settlement and
// cannot bind a retry. The profile and role come from the fixture extraction task.
export const EFFORT_HAIKU = 'claude-haiku-synthetic-effort';
export const otherEffort = (role) => (ROLE_EFFORT[role] === 'high' ? 'xhigh' : 'high');
export const extractionTask = (f) => ({
  profileId: f.input.nativeRequest.profileId,
  role: f.input.nativeRequest.task.role,
});

// ---- The review index (OSS-RL P11, umbrella D-OSS-42): registration names the tasks it wrote and found. ----
export const registryNames = (root) => {
  const base = join(realpathSync(root), '.artifacts/state/claude-native/review-tasks');
  return existsSync(base)
    ? readdirSync(base)
        .flatMap((folder) => readdirSync(join(base, folder)))
        .sort()
    : [];
};
