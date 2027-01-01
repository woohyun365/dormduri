// Helpers that claude-native-task-helper.test.mjs and claude-native-task-helper-review-rounds.test.mjs both use.

import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  ROLE_EFFORT,
  fixture,
  writeChildTranscript,
  writeRole,
} from './claude-native-session-fixture.mjs';
import { handleClaudeNativeSessionEvent } from '../../../../agents/claude/native-session.mjs';
import {
  prepareClaudeNativeTask,
  buildClaudeNativeReview,
  settleClaudeNativeTask,
} from '../../../../agents/claude/native-task-helper.mjs';
import { PLAN_ROOT } from '../../../../agents/common/plan-store.mjs';

export const cliPath = resolve(import.meta.dirname, '../../../../agents/claude/native-session.mjs');

export const SENTINEL = 'BUILDER-REASONING-SENTINEL';

export function repo(t) {
  const f = fixture(t);
  writeFileSync(join(f.root, '.git/info/exclude'), '.artifacts/\n');
  writeRole(f.root, 'knu_reviewer', 'Read, Grep, Glob', 'Review only.');
  execFileSync('git', ['add', '.'], { cwd: f.root });
  return { root: realpathSync(f.root), sessionId: randomUUID() };
}
export const facts = (keys) =>
  keys.map((key) => ({ key, sourceRef: 'plan:helper-test', confidence: 'high' }));
export function explorerSpec(r, patch = {}) {
  return {
    sessionId: r.sessionId,
    request: 'sample.txt 내용을 분석해줘.',
    role: 'knu_explorer_xhigh',
    profileId: 'bounded-extraction',
    selectionBasisRef: 'plan:helper-test/extract',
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
    facts: facts([
      'source-bound',
      'fixed-input',
      'single-step',
      'output-schema',
      'acceptance',
      'independent-check',
    ]),
    prompt: 'Read sample.txt only.',
    ...patch,
  };
}
// A read-only repository read whose response is reviewed; its owner is the builder a review names.
export function subjectSpec(r) {
  return {
    sessionId: r.sessionId,
    request: 'sample.txt 내용을 분석해줘.',
    role: 'knu_explorer',
    profileId: 'bounded-standard',
    selectionBasisRef: 'plan:helper-test/read',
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
    facts: facts(['source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa']),
    prompt: 'Analyze sample.txt only.',
  };
}
export function dispatch(r, prepared, toolUseId, response, effort) {
  const event = {
    hook_event_name: 'PreToolUse',
    session_id: r.sessionId,
    cwd: r.root,
    permission_mode: 'auto',
    tool_name: 'Agent',
    tool_use_id: toolUseId,
    tool_input: prepared.invocation,
  };
  assert.deepEqual(handleClaudeNativeSessionEvent(event, { root: r.root }), {});
  if (response === undefined) return;
  const agentId = `${toolUseId}-agent`;
  handleClaudeNativeSessionEvent(
    {
      ...event,
      hook_event_name: 'PostToolUse',
      transcript_path: writeChildTranscript(r.root, {
        sessionId: r.sessionId,
        agentId,
        prompt: prepared.invocation.prompt,
        model: prepared.registerInput.expectedResolvedModel,
        effort: effort ?? ROLE_EFFORT[prepared.invocation.subagent_type],
      }),
      tool_response: {
        status: 'completed',
        agentId,
        resolvedModel: prepared.registerInput.expectedResolvedModel,
        content: [{ type: 'text', text: response }],
      },
    },
    { root: r.root },
  );
}
export function settledSubject(t, before = () => {}) {
  const r = repo(t);
  before(r);
  const subject = prepareClaudeNativeTask(subjectSpec(r), { root: r.root });
  dispatch(r, subject, 'read-1', `${SENTINEL}: I chose this approach because...`);
  return { ...r, subject };
}
export function runnerEvidence(snapshotDigest, patch = {}) {
  return {
    runner: 'parent',
    records: [
      {
        command: 'node --test scripts/ci/sample.test.mjs',
        exit: 0,
        environment: 'repository root, Node.js test runner',
        observedResult: '3/3 pass',
        outputPaths: ['.artifacts/plans/helper-test/runner.log'],
        sourceDigest: snapshotDigest,
        ...patch,
      },
    ],
  };
}

export function settledExplorer(t, text) {
  const r = repo(t);
  const subject = prepareClaudeNativeTask(explorerSpec(r), { root: r.root });
  dispatch(r, subject, 'explore-1', text);
  return { ...r, subject };
}
export function reviewOf(r, records) {
  const { snapshotDigest } = buildClaudeNativeReview(
    { subjectTaskId: r.subject.taskId },
    { root: r.root },
  );
  return buildClaudeNativeReview(
    {
      subjectTaskId: r.subject.taskId,
      runnerEvidence: records
        ? {
            runner: 'parent',
            records: records.map((record) => ({ ...record, sourceDigest: snapshotDigest })),
          }
        : runnerEvidence(snapshotDigest),
      selectionBasisRef: 'plan:helper-test/review',
      reviewerModel: 'claude-opus-4-6',
      reviewRound: 1,
    },
    { root: r.root },
  );
}
export function passing(review) {
  const delivered = structuredClone(review.resultTemplate);
  delivered.acceptanceCoverage = delivered.acceptanceCoverage.map((c) => ({
    ...c,
    sourceRefs: ['sample.txt'],
    evidenceRefs: ['runner:node --test'],
    gap: null,
  }));
  delivered.verdict = 'PASS';
  delivered.confidence = 'high';
  return JSON.stringify(delivered);
}
export const responsePathOf = (taskId) =>
  `.artifacts/state/claude-native/${taskId}/subject-response.txt`;

export const ignorePlans = (r) =>
  writeFileSync(join(r.root, '.git/info/exclude'), `.artifacts/\n${PLAN_ROOT}/\n`);

// The acceptance criteria and the result template are files (the packet and template files), and the runner records
// part no longer grows with the records (OSS-RL P7: they are in the evidence summary file), so the requirement source
// line, which names every source, makes the prompt too long here.
export const LONG_SOURCE_DIR = '.artifacts/plans/helper-test/request';
export function longSources(r, count = 80) {
  mkdirSync(join(r.root, LONG_SOURCE_DIR), { recursive: true });
  return Array.from({ length: count }, (_, i) => {
    const path = `${LONG_SOURCE_DIR}/${'a-long-requirement-source-name-'.repeat(3)}${i}.md`;
    writeFileSync(join(r.root, path), `# source ${i}\n`);
    return path;
  });
}

export function judgment(prepared, criterion, extra = {}) {
  const completion = JSON.parse(readFileSync(join(prepared.evidenceDirectory, 'completion.json')));
  return {
    responseDigest: completion.responseDigest,
    acceptance: [{ criterion, passed: true, evidenceRef: 'fixture:lead-check' }],
    checks: ['Lead compared the delivered response with the source'],
    ...extra,
  };
}

// A Parent-authored review hands its packet over as a digest-bound file, so the prompt keeps room
// for the result template; the native subject prompt is left exactly as it was. `models` holds the model version the
// review registers and whether only that version counts ({}: none, as a routine review).
export function parentReview(
  r,
  parentSubject,
  records,
  models = { reviewerModel: 'claude-opus-4-6' },
) {
  const { snapshotDigest } = buildClaudeNativeReview({ parentSubject }, { root: r.root });
  return buildClaudeNativeReview(
    {
      parentSubject,
      runnerEvidence: records
        ? {
            runner: 'lead-runner',
            records: records.map((record) => ({ ...record, sourceDigest: snapshotDigest })),
          }
        : { ...runnerEvidence(snapshotDigest), runner: 'lead-runner' },
      selectionBasisRef: 'plan:helper-test/parent-review',
      ...models,
      reviewRound: 1,
      sessionId: r.sessionId,
    },
    { root: r.root },
  );
}
export const SMALL_PARENT_SUBJECT = {
  request: 'sample.txt 변경을 구현해줘.',
  owner: 'parent',
  acceptance: ['sample.txt updated'],
  paths: ['sample.txt'],
};
export const PACKET_DIR = '.artifacts/state/claude-review-packets';
// Every file the helper wrote for reviews, and the packet files among them (<reviewId>.json).
export const reviewFiles = (r) =>
  existsSync(join(r.root, PACKET_DIR)) ? readdirSync(join(r.root, PACKET_DIR)) : [];

export const sha256 = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

// P9: the findings slot of the template file says how to write a finding; a result replaces it with an array.
export const FINDINGS_SLOT = /^Replace this text with an array, \[\] when there is no finding\. /u;

// P6 PR ④ (start answer 1.3): low findings too go into findings, and coverage evidence points at them by id.
export const FINDINGS_LINE =
  '- Put every finding in findings, low ones included; coverage evidence names a finding by its id instead of describing it.';

// The runner records part of every prompt (OSS-RL P7): the read instruction, the evidence summary file line and the
// count line; a carried record keeps its own line.
export const SUMMARY_READ_LINE =
  "- Read the runner evidence summary file (KNU_REVIEW_EVIDENCE_SUMMARY_FILE) first: each record's command, exit and result fragments, the evidence gaps and the changed-line coverage. Open a record's raw output only for the detail of a record whose exit is not 0, that has failed tests or whose output format is unknown, a suspicion that the summary differs from it, reproducing a finding, or a judgment that relies on an uncovered changed line.";
export const SUMMARY_FILE_LINE = 'KNU_REVIEW_EVIDENCE_SUMMARY_FILE:';

export function readRows(
  r,
  agentId,
  packetPath,
  { error = false, root = r.root, model = 'claude-opus-4-6' } = {},
) {
  const child = join(
    r.root,
    '.artifacts/transcripts',
    r.sessionId,
    'subagents',
    `agent-${agentId}.jsonl`,
  );
  const row = (type, message, extra = {}) =>
    JSON.stringify({ type, sessionId: r.sessionId, agentId, ...extra, message });
  writeFileSync(
    child,
    readFileSync(child, 'utf8') +
      `${row(
        'assistant',
        {
          model,
          content: [
            {
              type: 'tool_use',
              id: 'toolu_packet',
              name: 'Read',
              input: { file_path: join(root, packetPath) },
            },
          ],
        },
        { effort: ROLE_EFFORT.knu_reviewer },
      )}\n${row('user', {
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_packet',
            ...(error ? { is_error: true } : {}),
            content: error ? 'File does not exist.' : '{}',
          },
        ],
      })}\n`,
  );
}

// G11: review records the sha256 of every reviewer prompt it builds next to the packet, and the
// registry refuses a knu_reviewer whose prompt is not that recorded prompt, through prepare and
// register --input alike, on a native and a Parent subject.
export const reviewIdOf = (review) => review.packet.packetId.slice('review-'.length);
// Where a review keeps the copies of its ignored inputs.
export const copyDirOf = (review) => `${PACKET_DIR}/${reviewIdOf(review)}.inputs`;

export function subjectReview(t, kind) {
  if (kind === 'native') {
    const r = settledSubject(t);
    return { r, review: reviewOf(r) };
  }
  const r = repo(t);
  writeFileSync(join(r.root, 'sample.txt'), 'parent edit');
  return { r, review: parentReview(r, SMALL_PARENT_SUBJECT) };
}

// A review round is a review input: round 1 reports broadly, later rounds report blocking findings and defects lowered
// to `low` against the previous result, and the selected criteria documents become packet owners.
export const CRITERIA_DIR = 'docs/development/agent-workflows/review-criteria';
export function writeCriteria(r, ...ids) {
  mkdirSync(join(r.root, CRITERIA_DIR), { recursive: true });
  for (const id of ['README', ...ids])
    writeFileSync(join(r.root, CRITERIA_DIR, `${id}.md`), `# ${id}\n`);
  execFileSync('git', ['add', '.'], { cwd: r.root });
}

export function roundReview(r, options) {
  const { snapshotDigest } = buildClaudeNativeReview(
    { parentSubject: SMALL_PARENT_SUBJECT },
    { root: r.root },
  );
  return buildClaudeNativeReview(
    {
      parentSubject: SMALL_PARENT_SUBJECT,
      runnerEvidence: { ...runnerEvidence(snapshotDigest), runner: 'lead-runner' },
      selectionBasisRef: 'plan:helper-test/round-review',
      reviewerModel: 'claude-opus-4-6',
      sessionId: r.sessionId,
      // review-run gives a later Parent round its scope; these tests give the full one directly.
      ...(options.reviewRound > 1 ? { deltaScope: FULL_SCOPE } : {}),
      ...options,
    },
    { root: r.root },
  );
}
export const FULL_SCOPE = { mode: 'full', reason: 'scope given by the test' };

export const commitFile = (root, path) => {
  writeFileSync(join(root, path), 'committed by another session');
  execFileSync('git', ['add', '--', path], { cwd: root });
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'c', '--', path],
    { cwd: root },
  );
};

// A first-round composition (V1c) builds one frozen review per member. The members share the
// snapshot, acceptance and a group line on prompt line 2; only the Parent packet file differs.
export function writeCriteriaItems(r, id, letter, count) {
  mkdirSync(join(r.root, CRITERIA_DIR), { recursive: true });
  writeFileSync(join(r.root, CRITERIA_DIR, 'README.md'), '# README\n');
  const items = Array.from({ length: count }, (_, i) => `### ${letter}${i + 1}. item\n\nbody\n`);
  writeFileSync(join(r.root, CRITERIA_DIR, `${id}.md`), `# ${id}\n\n${items.join('\n')}`);
  execFileSync('git', ['add', '.'], { cwd: r.root });
}

// Round 2 after a group reads the Parent's adjudication record and every result it names.
export function writeGroupRecord(r, { results, record = {} } = {}) {
  const dir = '.artifacts/plans/helper-test/group';
  mkdirSync(join(r.root, dir), { recursive: true });
  const reviews = (
    results ?? [
      { verdict: 'PASS', findings: [] },
      { verdict: 'FAIL', findings: [{ id: 'm2-F1', severity: 'medium' }] },
    ]
  ).map((result, index) => {
    const resultPath = `${dir}/r1-result-${index + 1}.json`;
    if (typeof result === 'string') return { taskId: `task-${index + 1}`, resultPath: result };
    writeFileSync(join(r.root, resultPath), JSON.stringify(result));
    return { taskId: `task-${index + 1}`, resultPath };
  });
  const path = `${dir}/r1-adjudication.json`;
  writeFileSync(
    join(r.root, path),
    JSON.stringify({
      schema: 'review-adjudication/v1',
      subject: 'group',
      round: 1,
      reviews,
      findings: [{ id: 'm2-F1', severity: 'medium', disposition: 'fixed' }],
      ...record,
    }),
  );
  return { path, reviews };
}

// Ignored review inputs (plans, evidence) are outside the review snapshot, so the helper binds their
// contents in a manifest; registration and every settlement compute it again.
export const INPUT_DIR = '.artifacts/plans/helper-test/inputs';
export const INPUT_FILE = `${INPUT_DIR}/plan.md`;

// Adds tool calls ([name, input]) to a child transcript as the reviewer's own.
export function useRows(r, agentId, uses) {
  const child = join(
    r.root,
    '.artifacts/transcripts',
    r.sessionId,
    'subagents',
    `agent-${agentId}.jsonl`,
  );
  const row = (type, message, extra = {}) =>
    JSON.stringify({ type, sessionId: r.sessionId, agentId, ...extra, message });
  writeFileSync(
    child,
    readFileSync(child, 'utf8') +
      uses
        .map(
          ([name, input], index) =>
            `${row(
              'assistant',
              {
                model: 'claude-opus-4-6',
                content: [{ type: 'tool_use', id: `toolu_use_${index}`, name, input }],
              },
              { effort: ROLE_EFFORT.knu_reviewer },
            )}\n${row('user', {
              content: [{ type: 'tool_result', tool_use_id: `toolu_use_${index}`, content: '' }],
            })}\n`,
        )
        .join(''),
  );
}
// Dispatches a prepared reviewer, runs `during` while it works, then records its PASS result. `reads`
// are files the reviewer is seen reading and `uses` any other tool calls of its transcript. `tools` are entries of the
// transcript writer, for the rows a REPL script leaves.
export function reviewedWhile(r, review, during = () => {}, reads = [], uses = [], tools = []) {
  const reviewer = prepareClaudeNativeTask(review.reviewerSpec, { root: r.root });
  const event = {
    hook_event_name: 'PreToolUse',
    session_id: r.sessionId,
    cwd: r.root,
    permission_mode: 'auto',
    tool_name: 'Agent',
    tool_use_id: 'review-1',
    tool_input: reviewer.invocation,
  };
  assert.deepEqual(handleClaudeNativeSessionEvent(event, { root: r.root }), {});
  during();
  const result = structuredClone(review.resultTemplate);
  result.verdict = 'PASS';
  handleClaudeNativeSessionEvent(
    {
      ...event,
      hook_event_name: 'PostToolUse',
      transcript_path: writeChildTranscript(r.root, {
        sessionId: r.sessionId,
        agentId: 'review-1-agent',
        prompt: reviewer.invocation.prompt,
        model: reviewer.registerInput.expectedResolvedModel,
        effort: ROLE_EFFORT.knu_reviewer,
        tools,
      }),
      tool_response: {
        status: 'completed',
        agentId: 'review-1-agent',
        resolvedModel: reviewer.registerInput.expectedResolvedModel,
        content: [{ type: 'text', text: JSON.stringify(result) }],
      },
    },
    { root: r.root },
  );
  readRows(r, 'review-1-agent', review.packetFile.path);
  for (const path of reads) readRows(r, 'review-1-agent', path);
  if (uses.length) useRows(r, 'review-1-agent', uses);
  return settleClaudeNativeTask(reviewer.taskId, undefined, { root: r.root });
}

// A record location that is not ignored itself (only its contents are), like the repository's plan root.
export const PLANS = '.plans';

export const taskRecordOf = (prepared) =>
  JSON.parse(readFileSync(join(prepared.evidenceDirectory, 'task.json'), 'utf8')).record;

// OSS-RL P8 8c, registry S230: the forms the drafts of earlier reviews left in the verification section.
export const PLACEHOLDER_DRAFT = [
  '## Lifecycle',
  '',
  '- 변경 등급: `feature`',
  '- 등급 근거: <!-- 한 줄 -->',
  '',
  '## Verification',
  '',
  '- Targeted: (runner 1회차 기록 뒤 채움)',
  '- Repository policy: <!-- 수치 -->',
  '- Scope check: `<!-- marker -->` 검사 통과',
  '  - runner 뒤 채운다',
  '- Review evidence: (리뷰 뒤 채움)',
  '  - <!-- 2회차 -->',
  '- Finding disposition: 리뷰 뒤 채움',
  '- Not tested: 해당 없음',
  '',
  '## UI Evidence',
  '',
  '<!-- 해당 없음 가능 -->',
  '',
].join('\n');

// OSS-RL P13 R13-5: a subject path that is nowhere looked like a file without a change, so a misspelled one was left out of
// the review in silence.
export const absentPaths = (warnings) =>
  (warnings ?? []).filter((warning) => warning.startsWith('subject-path-absent: '));

// review-run: the deterministic checks, review, role selection and registration in one command.
export const RUN_DIR = '.artifacts/plans/helper-test/run';
export function runFixture(
  t,
  {
    exitLine = 'exit=0',
    prepare = () => {},
    models = ['--reviewer-model', 'claude-opus-4-6'],
  } = {},
) {
  const r = repo(t);
  writeFileSync(join(r.root, 'other.txt'), 'outside the subject paths\n');
  execFileSync('git', ['add', 'other.txt'], { cwd: r.root });
  execFileSync(
    'git',
    ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'base'],
    { cwd: r.root },
  );
  writeFileSync(join(r.root, 'sample.txt'), 'parent edit');
  prepare(r);
  mkdirSync(join(r.root, RUN_DIR), { recursive: true });
  const write = (name, value) => {
    writeFileSync(join(r.root, RUN_DIR, name), JSON.stringify(value));
    return `${RUN_DIR}/${name}`;
  };
  // Runner evidence for the current snapshot whose log follows the runner log rules.
  const evidence = (round, subject = SMALL_PARENT_SUBJECT) => {
    const { snapshotDigest, logHeader } = buildClaudeNativeReview(
      { parentSubject: subject },
      { root: r.root },
    );
    const log = `${RUN_DIR}/r${round}-runner.log`;
    writeFileSync(join(r.root, log), `${logHeader}\nℹ pass 3\n${exitLine}\n`);
    return write(`r${round}-evidence.json`, {
      runner: 'lead-runner',
      records: [
        {
          command: `node --test scripts/ci/sample.test.mjs # round ${round}`,
          exit: 0,
          environment: 'repository root',
          observedResult: 'all pass `ℹ pass 3`',
          outputPaths: [log],
          sourceDigest: snapshotDigest,
        },
      ],
    });
  };
  const run = (
    round,
    args = [],
    subject = SMALL_PARENT_SUBJECT,
    out = `${RUN_DIR}/r${round}-out`,
  ) => {
    const result = spawnSync(
      process.execPath,
      [
        cliPath,
        'review-run',
        '--parent-subject',
        write(`r${round}-subject.json`, subject),
        '--runner-evidence',
        evidence(round, subject),
        '--basis',
        'plan:helper-test/review-run',
        ...models,
        '--session',
        r.sessionId,
        '--round',
        String(round),
        '--out',
        out,
        ...args,
      ],
      { cwd: r.root, encoding: 'utf8' },
    );
    const file = join(r.root, out, 'review-run.json');
    return {
      result,
      out,
      record: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null,
    };
  };
  return { r, run, write };
}
export const oneLine = (result) => result.stdout.split('\n').filter(Boolean);

// A plan subject: the original under the plan root, a staged revision beside its manifest, and the
// promote view and its baseline, both with a violation the plan already has.
export const PLAN_STAGE = '.artifacts/plans/helper-test/stage';
export const PLAN_A = [
  '# Plan A',
  '',
  '- Plan ID: plan-a',
  '- Status: active',
  '',
  '## 1. Scope',
  '',
  'See [b](./b.md#missing-anchor).',
  '',
  '## 2. Unchanged',
  '',
  'This sentence stays as it is.',
  '',
  '## 개정 이력',
  '',
  '- 2026-11-01 초안.',
  '',
].join('\n');
export function planFixture(t, added) {
  return runFixture(t, {
    prepare: (r) => {
      writeFileSync(join(r.root, '.git/info/exclude'), `.artifacts/\n${PLANS}/\n`);
      const staged = PLAN_A.replace(
        'See [b](./b.md#missing-anchor).',
        `See [b](./b.md#missing-anchor).\n${added}`,
      );
      for (const [path, text] of [
        [`${PLANS}/a.md`, PLAN_A],
        [`${PLANS}/b.md`, '# Plan B\n\n- Plan ID: plan-b\n\n## 1. Body\n\ntext\n'],
        [`${PLAN_STAGE}/plan-drafts/${PLANS}/a.md`, staged],
        [`${PLAN_STAGE}/review/baseline/${PLANS}/a.md`, PLAN_A],
        [
          `${PLAN_STAGE}/review/baseline/${PLANS}/b.md`,
          '# Plan B\n\n- Plan ID: plan-b\n\n## 1. Body\n\ntext\n',
        ],
        [`${PLAN_STAGE}/review/promote-view/${PLANS}/a.md`, staged],
        [
          `${PLAN_STAGE}/review/promote-view/${PLANS}/b.md`,
          '# Plan B\n\n- Plan ID: plan-b\n\n## 1. Body\n\ntext\n',
        ],
      ]) {
        mkdirSync(join(r.root, path, '..'), { recursive: true });
        writeFileSync(join(r.root, path), text);
      }
      const digest = createHash('sha256').update(PLAN_A).digest('hex');
      writeFileSync(
        join(r.root, PLAN_STAGE, 'plan-drafts/SOURCE-MANIFEST.tsv'),
        `sha256\tsource\tdestination\n${digest}\t${PLANS}/a.md\t${PLANS}/a.md\n`,
      );
    },
  });
}
export const PLAN_ARGS = [
  '--plan-grade',
  'P2',
  '--plan-drafts',
  `${PLAN_STAGE}/plan-drafts`,
  '--plan-view',
  `${PLAN_STAGE}/review/promote-view`,
  '--plan-baseline',
  `${PLAN_STAGE}/review/baseline`,
];

// A later round: review-run compares the tree with the previous round's record and names the scope.
export function roundTwo(t, change, args = []) {
  const { r, run, write } = runFixture(t);
  const first = run(1);
  assert.equal(first.result.status, 0, first.result.stderr);
  const reviewId = /([a-z0-9]{8}-[a-f0-9]{8})\.json$/u.exec(
    first.record.reviewers[0].packetFile.path,
  )[1];
  const previous = write('r1-result.json', {
    packetId: `review-${reviewId}`,
    verdict: 'FAIL',
    findings: [{ id: 'F1', severity: 'medium', location: 'sample.txt:1' }],
  });
  change(r);
  const second = run(2, ['--previous-result', previous, ...args]);
  return { r, first, second };
}

// P6 ② RED 4: a finished reviewer settlement closes its packet: settle --task of a Parent reviewer and the judgment
// settle of a native subject reviewer write <reviewId>.settled.json (task id, settle time, valid, observation errors)
// once. Before the settlement, including a settle refused for a missing completion, there is no such file.
// The models a closing record keeps for a reviewer registered and run on claude-opus-4-6, a version no table names.
export const OLD_OPUS_USE = {
  resolvedModel: 'claude-opus-4-6',
  modelsUsed: ['claude-opus-4-6'],
  requestedModel: 'claude-opus-4-6',
  unknownModel: ['claude-opus-4-6'],
};

export const promptLines = (prompt) => prompt.split('\n');
