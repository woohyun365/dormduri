// The second half of the session registry tests, in a file of its own so that both halves run at the same time: review
// groups, researcher settlement, identity closure, sensors, calls taken again, the file guard and model versions.
// Registration, hooks, settlement and recovery are in claude-native-session.test.mjs.

import assert from 'node:assert/strict';
import {
  appendFileSync,
  chmodSync,
  cpSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  realpathSync,
  truncateSync,
  existsSync,
  statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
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
  EFFORT_HAIKU,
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
  reviewResult,
  reviewedSubject,
  reviewer,
  runGuard,
  runHook,
  semanticResult,
  setup,
  shortInput,
  taskInputOf,
} from './fixtures/claude-native-session-shared.mjs';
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
  claudeNativeSnapshotDigest,
  claudeReviewInputs,
  REVIEW_INPUTS_LINE,
} from '../../../agents/claude/native-session.mjs';
import { CHILD_TRANSCRIPT_BYTE_LIMIT } from '../../../agents/claude/native-session-evidence.mjs';
import {
  settleClaudeNativeTask,
  writeClaudeReviewPacket,
} from '../../../agents/claude/native-task-helper.mjs';
import { PLAN_ROOT } from '../../../agents/common/plan-store.mjs';
// New exports are read through the namespace, so a missing one fails its own test and not the file.
import * as sessionModule from '../../../agents/claude/native-session.mjs';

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
const OPUS = 'claude-opus-5-6';
// the role table's knu_reviewer model
const SONNET = 'claude-sonnet-5-6';
// the role table's knu_explorer model
const NOVA = 'claude-nova-1';
// no capability row, and no family in its name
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
