import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { buildTaskEnvelope, validateCrossModelExchange } from '../../../agents/common/index.mjs';
import {
  CLAUDE_ADAPTER_READINESS,
  assessClaudeStaticExchange,
  assessClaudeModelObservation,
  assessClaudeSubagentAdmission,
  createClaudeSubagentBinding,
  evaluateClaudeProfileEligibility,
  listClaudeSubagentProfiles,
} from '../../../agents/claude/index.mjs';
import * as policy from '../../../agents/claude/model-policy.mjs';

const root = resolve(import.meta.dirname, '../../../..');
const snapshotDigest = `sha256:${'1'.repeat(64)}`;
const configDigest = `sha256:${'2'.repeat(64)}`;
const now = '2026-09-26T12:00:00.000Z';
const roles = {
  knu_explorer: ['Read', 'Grep', 'Glob'],
  knu_explorer_xhigh: ['Read', 'Grep', 'Glob'],
  knu_researcher: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
  knu_reviewer: ['Read', 'Grep', 'Glob'],
};

function facts(...keys) {
  return keys.map((key) => ({
    key,
    sourceRef: 'docs/development/agent-workflows/qa.md',
    confidence: 'high',
  }));
}

function digestObject(value) {
  const canonical = (item) =>
    Array.isArray(item)
      ? item.map(canonical)
      : item && typeof item === 'object'
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((key) => [key, canonical(item[key])]),
          )
        : item;
  return `sha256:${createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex')}`;
}

// A retired build task keeps its old shape so the policy can name the retirement.
function inputFor(profileId = 'bounded-standard', kind = 'read') {
  const envelope = buildTaskEnvelope({
    request: 'scripts/agents/claude 계약을 구현해줘.',
  });
  const role = kind === 'review' ? 'knu_reviewer' : 'knu_explorer';
  const task = {
    taskId: 'task-h3m-001',
    kind,
    impactRisk: 'medium',
    complexity: 'bounded',
    uncertainty: 'resolved',
    role,
    allowedTools: [...roles[role]],
    readScope: ['scripts/agents/claude'],
    writeScope: kind === 'build' ? ['scripts/agents/claude'] : [],
    writeOwner: kind === 'build' ? 'builder-h3m' : null,
    childValue: 'independent-verification',
    independent: true,
    knownGaps: [],
    facts: facts('source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'),
  };
  if (profileId === 'bounded-extraction') {
    task.kind = 'extract';
    task.impactRisk = 'low';
    task.role = 'knu_explorer_xhigh';
    task.allowedTools = [...roles.knu_explorer_xhigh];
    task.writeScope = [];
    task.writeOwner = null;
    task.facts = facts(
      'source-bound',
      'fixed-input',
      'single-step',
      'output-schema',
      'acceptance',
      'independent-check',
    );
  }
  if (profileId === 'complex-critical') {
    task.kind = 'review';
    task.impactRisk = 'high';
    task.complexity = 'complex';
    task.role = 'knu_reviewer';
    task.allowedTools = [...roles.knu_reviewer];
    task.writeScope = [];
    task.writeOwner = null;
    task.facts = facts(
      'source-bound',
      'bounded-scope',
      'acceptance',
      'oracle',
      'independent-qa',
      'fresh-context',
    );
  }
  return {
    envelope,
    profileId,
    selectedBy: 'lead',
    selectionBasisRef: 'docs/development/agent-workflows/qa.md',
    task,
    sourceDigest: snapshotDigest,
    configDigest,
    issuedAt: '2026-09-26T11:55:00.000Z',
    expiresAt: '2026-09-26T12:25:00.000Z',
  };
}

function admitted(binding) {
  return {
    bindingDigest: binding.bindingDigest,
    taskId: binding.taskId,
    sourceDigest: binding.sourceDigest,
    configDigest: binding.configDigest,
    scopeDigest: binding.scopeDigest,
    envelopeDigest: binding.envelopeDigest,
    approvedBy: 'lead',
    authorityRef: 'current-owner-request',
    permission: 'allowed',
    qaOwner: 'independent-reviewer',
    issuedAt: '2026-09-26T11:56:00.000Z',
    expiresAt: '2026-09-26T12:20:00.000Z',
  };
}

function reportedRuntime(binding) {
  return {
    support: 'supported',
    permission: 'allowed',
    quota: 'available',
    freshness: 'current-turn',
    role: binding.role,
    roleTools: roles[binding.role],
    requestedAlias: binding.requestedModelAlias,
    expectedResolvedModel: `claude-${binding.requestedModelAlias}-synthetic`,
    evidenceRef: 'fixture:reported-current-turn',
  };
}

function candidate(input = inputFor()) {
  const binding = createClaudeSubagentBinding(input);
  const admission = admitted(binding);
  const runtime = reportedRuntime(binding);
  const result = assessClaudeSubagentAdmission({
    binding,
    admission,
    runtime,
    current: {
      requestId: input.envelope.requestId,
      taskId: input.task.taskId,
      sourceDigest: input.sourceDigest,
      configDigest: input.configDigest,
      scopeDigest: binding.scopeDigest,
      envelopeDigest: binding.envelopeDigest,
      writerInventory: { status: 'current-turn', evidenceRef: 'fixture:writer-state', active: [] },
      now,
    },
  });
  return { binding, admission, runtime, result };
}

test('finite Claude profiles are lead-selected task candidates, never role pins or live admission', () => {
  const profiles = listClaudeSubagentProfiles();
  assert.deepEqual(
    profiles.map(({ id, modelAlias }) => [id, modelAlias]),
    [
      ['bounded-extraction', 'haiku'],
      ['bounded-standard', 'sonnet'],
      ['complex-critical', 'opus'],
    ],
  );
  assert.equal(Object.isFrozen(profiles), true);
  assert.deepEqual(CLAUDE_ADAPTER_READINESS, {
    host: 'claude-code',
    admission: 'mode-specific',
    mode: 'interactive-auto',
    enforcement: 'healthy-hook-request-check',
    runtimeSupport: 'per-run-observation-required',
    applied: false,
  });
  for (const profile of profiles) assert.equal(Object.isFrozen(profile), true);
});

test('eligibility rejects low-model downgrade, role/tool mismatch and child-free work', () => {
  const valid = inputFor('bounded-standard', 'read');
  assert.equal(evaluateClaudeProfileEligibility(valid).eligible, true);
  for (const mutate of [
    (x) => {
      x.task.impactRisk = 'high';
    },
    (x) => {
      x.task.complexity = 'complex';
    },
    (x) => {
      x.task.uncertainty = 'uncertain';
    },
    (x) => {
      x.task.role = 'knu_reviewer';
    },
    (x) => {
      x.task.writeOwner = 'builder-h3m';
    },
    (x) => {
      x.task.childValue = 'none';
    },
    (x) => {
      x.task.independent = false;
    },
    (x) => {
      x.task.knownGaps = ['missing oracle'];
    },
    (x) => {
      x.task.facts = x.task.facts.filter(({ key }) => key !== 'oracle');
    },
    (x) => {
      x.task.facts[0].confidence = 'low';
    },
  ]) {
    const input = structuredClone(valid);
    mutate(input);
    assert.equal(
      evaluateClaudeProfileEligibility(input).eligible,
      false,
      JSON.stringify(input.task),
    );
  }
  const read = inputFor('bounded-standard', 'read');
  read.task.writeScope = [];
  read.task.writeOwner = null;
  read.task.allowedTools = ['Read', 'Bash'];
  assert.equal(evaluateClaudeProfileEligibility(read).eligible, false);
  const malformed = inputFor();
  malformed.task.facts = [null];
  assert.doesNotThrow(() => evaluateClaudeProfileEligibility(malformed));
  assert.equal(evaluateClaudeProfileEligibility(malformed).eligible, false);
  const understated = inputFor();
  understated.task.allowedTools = understated.task.allowedTools.filter((tool) => tool !== 'Glob');
  assert.equal(evaluateClaudeProfileEligibility(understated).eligible, false);
});

test('neutral intake authority and risk cannot be expanded or downgraded', () => {
  const analysis = inputFor('complex-critical');
  analysis.envelope = buildTaskEnvelope({ request: '현재 코드를 분석해줘.' });
  assert.equal(analysis.envelope.authorizedAction, 'produce-analysis');
  assert.deepEqual(evaluateClaudeProfileEligibility(analysis).reasons, ['review-not-authorized']);
  // A reviewer and a read delegation are registered on their declared risk (DA-025, DA-027).
  const risky = inputFor('complex-critical');
  risky.envelope = buildTaskEnvelope({ request: '보안 설정 변경을 리뷰해줘.' });
  risky.task.impactRisk = 'medium';
  assert.equal(risky.envelope.intent, 'review');
  assert.equal(risky.envelope.risk, 'high');
  assert.deepEqual(evaluateClaudeProfileEligibility(risky), { eligible: true, reasons: [] });
  const riskyExtraction = inputFor('bounded-extraction');
  riskyExtraction.envelope = buildTaskEnvelope({ request: '보안 로그를 분석해줘.' });
  assert.equal(riskyExtraction.envelope.risk, 'high');
  assert.equal(evaluateClaudeProfileEligibility(riskyExtraction).eligible, true);
  const safeExtraction = inputFor('bounded-extraction');
  safeExtraction.envelope = buildTaskEnvelope({ request: '현재 코드를 분석해줘.' });
  assert.equal(evaluateClaudeProfileEligibility(safeExtraction).eligible, true);
});

test('Opus baseline covers bounded complex/high-risk/uncertain tasks, not only review', () => {
  const highRiskRead = inputFor('bounded-standard', 'read');
  highRiskRead.profileId = 'complex-critical';
  highRiskRead.task.impactRisk = 'high';
  highRiskRead.task.complexity = 'complex';
  assert.equal(evaluateClaudeProfileEligibility(highRiskRead).eligible, true);
  assert.equal(createClaudeSubagentBinding(highRiskRead).requestedModelAlias, 'opus');

  const uncertainRead = inputFor('bounded-standard', 'read');
  uncertainRead.profileId = 'complex-critical';
  uncertainRead.task.uncertainty = 'uncertain';
  assert.equal(evaluateClaudeProfileEligibility(uncertainRead).eligible, true);
  assert.equal(createClaudeSubagentBinding(uncertainRead).requestedModelAlias, 'opus');

  const ordinaryRead = inputFor('bounded-standard', 'read');
  assert.equal(evaluateClaudeProfileEligibility(ordinaryRead).eligible, true);
  ordinaryRead.task.impactRisk = 'high';
  assert.equal(evaluateClaudeProfileEligibility(ordinaryRead).eligible, false);
});

test('Sonnet bounded-standard admits the same fixed extraction as the Haiku profile', () => {
  const extraction = inputFor('bounded-extraction');
  extraction.envelope = buildTaskEnvelope({ request: '현재 코드를 분석해줘.' });
  extraction.profileId = 'bounded-standard';
  extraction.task.role = 'knu_explorer';
  assert.deepEqual(evaluateClaudeProfileEligibility(extraction), { eligible: true, reasons: [] });
  assert.equal(createClaudeSubagentBinding(extraction).requestedModelAlias, 'sonnet');
  const missing = structuredClone(extraction);
  missing.task.facts = missing.task.facts.filter(({ key }) => key !== 'independent-check');
  assert.ok(evaluateClaudeProfileEligibility(missing).reasons.includes('required-facts'));
});

// The capability table is the one place that knows which exact IDs lack effort. An ID it does not
// list supports effort and is compared with the role effort; a family prefix is not enough.
test('the capability table lists effortless exact IDs and holds any other ID to effort', () => {
  assert.equal(policy.claudeModelSupportsEffort('claude-haiku-synthetic-effort'), true);
  assert.equal(policy.claudeModelSupportsEffort('claude-sonnet-synthetic'), true);
  const table = policy.CLAUDE_MODEL_CAPABILITIES;
  assert.equal(Object.isFrozen(table), true);
  const effortless = Object.keys(table).filter((id) => table[id].effort === false);
  assert.ok(effortless.length > 0, 'the table lists an effortless exact ID');
  for (const id of effortless) {
    assert.equal(Object.isFrozen(table[id]), true, id);
    assert.equal(policy.claudeModelSupportsEffort(id), false, id);
    const sibling = id.replace(/-[^-]+$/u, '-synthetic');
    assert.equal(policy.claudeModelSupportsEffort(sibling), true, `${sibling}: same family`);
  }
});

// The xhigh explorer is the only extraction role. Outside a bound retry from bounded-extraction it
// is refused, and it never takes a repository read.
function explorerTask(profileId, role, kind = 'extract') {
  const input = inputFor('bounded-extraction');
  input.envelope = buildTaskEnvelope({ request: '현재 코드를 분석해줘.' });
  input.profileId = profileId;
  Object.assign(input.task, { kind, role, allowedTools: ['Read', 'Grep', 'Glob'] });
  if (kind === 'read')
    input.task.facts = facts(
      'source-bound',
      'bounded-scope',
      'acceptance',
      'oracle',
      'independent-qa',
    );
  return input;
}
const EXTRACTION_RETRY = {
  of: '00000000-0000-4000-8000-000000000002',
  cause: 'result-error',
  step: 1,
  fromProfileId: 'bounded-extraction',
  fromRole: 'knu_explorer_xhigh',
};

test('bounded-extraction takes only the xhigh explorer', () => {
  const reasons = (role) =>
    evaluateClaudeProfileEligibility(explorerTask('bounded-extraction', role)).reasons;
  assert.deepEqual(reasons('knu_explorer'), ['role']);
  assert.deepEqual(reasons('knu_explorer_xhigh'), []);
});

test('the xhigh explorer works in bounded-standard only as a bound extraction retry', () => {
  const standard = explorerTask('bounded-standard', 'knu_explorer_xhigh');
  assert.deepEqual(evaluateClaudeProfileEligibility(standard).reasons, ['effort-tier']);
  standard.task.recovery = EXTRACTION_RETRY;
  assert.deepEqual(evaluateClaudeProfileEligibility(standard).reasons, []);
  for (const recovery of [
    { ...EXTRACTION_RETRY, fromRole: 'knu_explorer' },
    { ...EXTRACTION_RETRY, fromProfileId: 'bounded-standard' },
  ]) {
    standard.task.recovery = recovery;
    assert.deepEqual(
      evaluateClaudeProfileEligibility(standard).reasons,
      ['effort-tier'],
      JSON.stringify(recovery),
    );
  }
  assert.deepEqual(
    evaluateClaudeProfileEligibility(explorerTask('bounded-standard', 'knu_explorer')).reasons,
    [],
  );
});

test('the xhigh explorer never takes a repository read', () => {
  const read = explorerTask('bounded-standard', 'knu_explorer_xhigh', 'read');
  const { reasons } = evaluateClaudeProfileEligibility(read);
  assert.ok(reasons.includes('kind-role'), `reasons: ${reasons.join(',')}`);
  read.task.role = 'knu_explorer';
  assert.deepEqual(evaluateClaudeProfileEligibility(read).reasons, []);
});

test('Opus admits explicit bounded independent review without fabricated critical risk', () => {
  const review = inputFor('complex-critical');
  review.envelope = buildTaskEnvelope({ request: '현재 코드를 검토해줘.' });
  review.task.impactRisk = 'low';
  review.task.complexity = 'bounded';
  review.task.uncertainty = 'resolved';

  assert.deepEqual(evaluateClaudeProfileEligibility(review), { eligible: true, reasons: [] });
  assert.equal(createClaudeSubagentBinding(review).requestedModelAlias, 'opus');
  const mediumReview = structuredClone(review);
  mediumReview.task.impactRisk = 'medium';
  assert.deepEqual(evaluateClaudeProfileEligibility(mediumReview), { eligible: true, reasons: [] });

  for (const mutate of [
    (x) => {
      x.task.kind = 'read';
      x.task.role = 'knu_explorer';
      x.task.allowedTools = [...roles.knu_explorer];
    },
    (x) => {
      x.task.independent = false;
    },
    (x) => {
      x.task.writeScope = ['scripts/agents/claude'];
      x.task.writeOwner = 'reviewer-h4l';
    },
    (x) => {
      x.task.role = 'knu_explorer';
      x.task.allowedTools = [...roles.knu_explorer];
    },
  ]) {
    const invalid = structuredClone(review);
    mutate(invalid);
    const assessed = evaluateClaudeProfileEligibility(invalid);
    assert.equal(assessed.eligible, false, JSON.stringify(invalid.task));
    // Each mutation must lose the narrowed review exemption itself, not only an older rule.
    assert.ok(assessed.reasons.includes('critical-signal'), JSON.stringify(assessed.reasons));
  }
});

test('binding refuses free-form model choice, unknown profile/fields and stale or child-selected facts', () => {
  const valid = inputFor();
  const binding = createClaudeSubagentBinding(valid);
  assert.equal(binding.requestedModelAlias, 'sonnet');
  assert.equal(binding.requestedModelSource, 'profile:bounded-standard');
  assert.match(binding.bindingDigest, /^sha256:[a-f0-9]{64}$/u);
  assert.equal(Object.isFrozen(binding), true);
  for (const patch of [
    { profileId: 'free-form-claude-model' },
    { model: 'opus' },
    { modelRequest: { model: 'opus' } },
    { reasoning_effort: 'low' },
    { selectedBy: 'child' },
    { selectionBasisRef: '' },
    { sourceDigest: 'unknown' },
    { configDigest: 'unknown' },
    { issuedAt: '2026-09-26T12:30:00.000Z' },
    { issuedAt: '2026-09-26T11:55:00Z' },
  ]) {
    assert.throws(() => createClaudeSubagentBinding({ ...valid, ...patch }), TypeError);
  }
  const changed = structuredClone(valid);
  changed.task.facts[0].sourceRef = 'docs/development/agent-workflows/orchestration.md';
  assert.notEqual(createClaudeSubagentBinding(changed).bindingDigest, binding.bindingDigest);
  const unsafe = structuredClone(valid);
  unsafe.task.facts[0].sourceRef = '../../private/credential';
  assert.throws(() => createClaudeSubagentBinding(unsafe), TypeError);
});

test('task admission binds current task/source/config/scope/permission/QA and refuses unknown host support', () => {
  const { binding, admission, runtime, result } = candidate();
  assert.equal(result.decision, 'candidate');
  assert.equal(result.descriptor.dispatchAllowed, false);
  assert.equal(result.descriptor.applied, false);
  assert.equal(result.descriptor.runtimeQualification, 'not-run');
  assert.deepEqual(result.descriptor.requestedModel, {
    alias: 'sonnet',
    source: 'profile:bounded-standard',
  });
  assert.equal(result.descriptor.expectedResolvedModel, 'claude-sonnet-synthetic');
  assert.equal(result.descriptor.transport, 'native-subagent');
  assert.equal(result.descriptor.host, 'claude-code');
  const base = {
    binding,
    admission,
    runtime,
    current: {
      requestId: binding.requestId,
      taskId: binding.taskId,
      sourceDigest: binding.sourceDigest,
      configDigest: binding.configDigest,
      scopeDigest: binding.scopeDigest,
      envelopeDigest: binding.envelopeDigest,
      writerInventory: { status: 'current-turn', evidenceRef: 'fixture:writer-state', active: [] },
      now,
    },
  };
  for (const mutate of [
    (x) => {
      x.admission = null;
    },
    (x) => {
      x.admission.bindingDigest = 'sha256:dead';
    },
    (x) => {
      x.admission.permission = 'denied';
    },
    (x) => {
      x.admission.approvedBy = 'child';
    },
    (x) => {
      x.admission.qaOwner = x.binding.writeOwner;
    },
    (x) => {
      x.current.requestId = 'other-request';
    },
    (x) => {
      x.current.sourceDigest = `sha256:${'a'.repeat(64)}`;
    },
    (x) => {
      x.current.configDigest = `sha256:${'a'.repeat(64)}`;
    },
    (x) => {
      x.current.scopeDigest = `sha256:${'a'.repeat(64)}`;
    },
    (x) => {
      x.current.envelopeDigest = `sha256:${'a'.repeat(64)}`;
    },
    (x) => {
      x.current.writerInventory.status = 'unknown';
    },
    (x) => {
      x.current.now = '2026-09-26T12:30:00.000Z';
    },
    (x) => {
      x.current.now = '2026-09-26T12:00:00Z';
    },
    (x) => {
      x.runtime.support = 'unknown';
    },
    (x) => {
      x.runtime.permission = 'denied';
    },
    (x) => {
      x.runtime.quota = 'denied';
    },
    (x) => {
      x.runtime.role = 'knu_reviewer';
    },
    (x) => {
      x.runtime.requestedAlias = 'opus';
    },
    (x) => {
      x.runtime.roleTools = ['Read'];
    },
    (x) => {
      x.runtime.expectedResolvedModel = 'unknown';
    },
    (x) => {
      x.runtime.expectedResolvedModel = 'sonnet';
    },
    (x) => {
      x.runtime.expectedResolvedModel = 'claude-opus-synthetic';
    },
  ]) {
    const input = structuredClone(base);
    mutate(input);
    const refusal = assessClaudeSubagentAdmission(input);
    assert.equal(refusal.decision, 'refuse', JSON.stringify(input));
    assert.equal(refusal.descriptor, null);
  }
  const unsupported = structuredClone(base);
  unsupported.runtime.support = 'unknown';
  assert.equal(assessClaudeSubagentAdmission(unsupported).reason, 'runtime-unknown');
  const denied = structuredClone(base);
  denied.runtime.permission = 'denied';
  assert.equal(assessClaudeSubagentAdmission(denied).reason, 'permission-denied');
});

test('a caller-rehashed binding cannot bypass task/profile eligibility', () => {
  const { binding, admission, runtime } = candidate();
  const forged = structuredClone(binding);
  forged.impactRisk = 'high';
  const { bindingDigest: _old, ...data } = forged;
  forged.bindingDigest = digestObject(data);
  const sameGrant = { ...admission, bindingDigest: forged.bindingDigest };
  const result = assessClaudeSubagentAdmission({
    binding: forged,
    admission: sameGrant,
    runtime,
    current: {
      requestId: binding.requestId,
      taskId: binding.taskId,
      sourceDigest: binding.sourceDigest,
      configDigest: binding.configDigest,
      scopeDigest: binding.scopeDigest,
      envelopeDigest: binding.envelopeDigest,
      writerInventory: { status: 'current-turn', evidenceRef: 'fixture:writer-state', active: [] },
      now,
    },
  });
  assert.equal(result.decision, 'refuse');
});

test('observation separates requested/resolved/observed and cannot grant live PASS', () => {
  const { binding, result } = candidate();
  const descriptor = result.descriptor;
  const receipt = {
    bindingDigest: descriptor.bindingDigest,
    status: 'complete',
    role: descriptor.role,
    requestedAlias: descriptor.requestedModel.alias,
    resolvedModel: descriptor.expectedResolvedModel,
    observedModel: descriptor.expectedResolvedModel,
    evidenceRef: 'fixture:post-tool-use',
    oracle: 'pass',
  };
  const compatible = assessClaudeModelObservation({ binding, descriptor, receipt });
  assert.equal(compatible.decision, 'compatible-static');
  assert.equal(compatible.liveQualified, false);
  for (const patch of [
    { role: 'knu_researcher' },
    { observedModel: 'unknown' },
    { observedModel: null },
    { resolvedModel: 'claude-opus-substituted' },
    { requestedAlias: 'haiku' },
    { status: 'denied' },
    { status: 'timed-out' },
    { oracle: 'not-run' },
    { evidenceRef: '' },
  ]) {
    const refusal = assessClaudeModelObservation({
      binding,
      descriptor,
      receipt: { ...receipt, ...patch },
    });
    assert.equal(refusal.decision, 'blocked', JSON.stringify(patch));
    assert.equal(refusal.liveQualified, false);
  }
  const wrongDescriptor = structuredClone(descriptor);
  wrongDescriptor.requestedModel.source = 'profile:bounded-extraction';
  assert.equal(
    assessClaudeModelObservation({ binding, descriptor: wrongDescriptor, receipt }).decision,
    'blocked',
  );
  const substitutedDescriptor = structuredClone(descriptor);
  substitutedDescriptor.expectedResolvedModel = 'claude-opus-synthetic';
  assert.equal(
    assessClaudeModelObservation({
      binding,
      descriptor: substitutedDescriptor,
      receipt: {
        ...receipt,
        resolvedModel: 'claude-opus-synthetic',
        observedModel: 'claude-opus-synthetic',
      },
    }).decision,
    'blocked',
  );
  const forged = structuredClone(descriptor);
  forged.role = 'not-a-project-role';
  forged.allowedTools = ['SecretReader'];
  assert.equal(
    assessClaudeModelObservation({ binding, descriptor: forged, receipt }).decision,
    'blocked',
  );
  assert.equal(
    assessClaudeModelObservation({
      binding,
      descriptor,
      receipt: { ...receipt, status: 'timed-out' },
    }).reason,
    'timed-out',
  );
});

// M18 of the model decision table: the exchange does not know how a task was registered, so another version than the
// expected one is no refusal here; the start and the settlement of an exact registration refuse it.
test('an observation on another version than the expected one is compatible (R10-8 M18)', () => {
  const { binding, result } = candidate();
  const { descriptor } = result;
  const receiptOn = (resolvedModel, observedModel) => ({
    bindingDigest: descriptor.bindingDigest,
    status: 'complete',
    role: descriptor.role,
    requestedAlias: descriptor.requestedModel.alias,
    resolvedModel,
    observedModel,
    evidenceRef: 'fixture:post-tool-use',
    oracle: 'pass',
  });
  const decide = (...models) =>
    assessClaudeModelObservation({ binding, descriptor, receipt: receiptOn(...models) }).decision;
  const other = 'claude-opus-synthetic';
  assert.notEqual(other, descriptor.expectedResolvedModel);
  assert.equal(decide(other, other), 'compatible-static', 'R10-8 M18: resolved = observed');
  // A host that resolved one model and ran another still contradicts itself.
  assert.equal(decide(descriptor.expectedResolvedModel, other), 'blocked');
  assert.equal(decide('unknown', 'unknown'), 'blocked');
});

// The role table and the capability table are one policy: a role's model is a known ID of the family its profile asks for.
test('the role table names known models of the profile family (R10-8, R10-9)', () => {
  const table = policy.CLAUDE_ROLE_MODELS;
  assert.ok(table, 'R10-9: model-policy exports CLAUDE_ROLE_MODELS');
  assert.equal(Object.isFrozen(table), true);
  const profiles = new Map(listClaudeSubagentProfiles().map((profile) => [profile.id, profile]));
  for (const [role, rows] of Object.entries(table))
    for (const [profileId, { model }] of Object.entries(rows)) {
      const name = `${role} ${profileId}`;
      const profile = profiles.get(profileId);
      assert.ok(profile?.roles.includes(role), `${name}: a combination the policy admits`);
      assert.ok(Object.hasOwn(policy.CLAUDE_MODEL_CAPABILITIES, model), `${name}: ${model}`);
      assert.equal(policy.claudeModelFamily(model), profile.modelAlias, `${name}: family`);
      assert.equal(policy.claudeRoleTableLists(model), true, name);
    }
  for (const model of ['claude-opus-5-5', 'claude-opus-9', 'claude-haiku-4-5-20251001'])
    assert.equal(policy.claudeRoleTableLists(model), false, model);
  // The IDs the role table no longer names keep their effort support: records of them are still settled.
  assert.deepEqual(
    Object.keys(policy.CLAUDE_MODEL_CAPABILITIES).filter(
      (id) => !policy.claudeModelSupportsEffort(id),
    ),
    ['claude-haiku-4-5-20251001'],
  );
});

test('a model family is the table value, else the one its name carries (R10-8 section 3)', () => {
  assert.equal(typeof policy.claudeModelFamily, 'function', 'R10-8: claudeModelFamily');
  for (const [model, family] of [
    ['claude-opus-5-6', 'opus'],
    ['claude-haiku-4-5-20251001', 'haiku'],
    ['claude-opus-9', 'opus'],
    ['claude-3-5-sonnet-20241022', 'sonnet'],
    ['claude-fable-5-2', 'fable'],
    ['claude-nova-1', null],
    ['claude-opusx-1', null],
    ['toString', null],
  ])
    assert.equal(policy.claudeModelFamily(model), family, model);
});

test('the model use carries only the marks that apply (R10-8)', () => {
  const { claudeModelUse } = policy;
  assert.equal(typeof claudeModelUse, 'function', 'R10-8: claudeModelUse');
  const ran = (role, modelsUsed, extra) =>
    claudeModelUse({ role, resolvedModel: modelsUsed[0], modelsUsed, ...extra });
  const use = (modelsUsed, marks = {}) => ({ resolvedModel: modelsUsed[0], modelsUsed, ...marks });
  const [opus, sonnet] = ['claude-opus-5-6', 'claude-sonnet-5-6'];
  const effortDiffers = [{ model: 'claude-opus-9', efforts: ['high'] }];
  for (const [actual, expected, name] of [
    [ran('knu_reviewer', [opus]), use([opus]), 'a review on Opus'],
    [
      ran('knu_reviewer', [opus], { requestedModel: opus }),
      use([opus], { requestedModel: opus }),
      'the version asked for',
    ],
    [ran('knu_reviewer', [sonnet]), use([sonnet], { notUpgraded: true }), 'a review on Sonnet'],
    [
      ran('knu_reviewer', [opus, sonnet]),
      use([opus, sonnet], { notUpgraded: true }),
      'a review that left Opus',
    ],
    [ran('knu_explorer', [sonnet]), use([sonnet]), 'only a reviewer is an upgrade'],
    [
      ran('knu_reviewer', [opus, 'claude-opus-5-5'], { requestedModel: opus }),
      use([opus, 'claude-opus-5-5'], { requestedModel: opus, differsFromRequested: true }),
      'another version on the way',
    ],
    [
      ran('knu_reviewer', ['claude-nova-1']),
      use(['claude-nova-1'], { notUpgraded: true, unknownModel: ['claude-nova-1'] }),
      'a family nobody can tell',
    ],
    [
      ran('knu_reviewer', ['claude-opus-9'], { effortDiffers }),
      use(['claude-opus-9'], { unknownModel: ['claude-opus-9'], effortDiffers }),
      'another effort',
    ],
  ])
    assert.deepEqual(actual, expected, `R10-8: ${name}`);
});

test('a settlement warns of a model no table lists and of one the role table does not name (R10-8 M19·M20, R10-9)', () => {
  const { claudeModelUse, claudeModelWarnings, CLAUDE_ROLE_MODELS } = policy;
  assert.equal(typeof claudeModelWarnings, 'function', 'R10-9: claudeModelWarnings');
  const warnings = (role, profileId, ...modelsUsed) =>
    claudeModelWarnings({
      role,
      profileId,
      modelUse: claudeModelUse({ role, resolvedModel: modelsUsed[0], modelsUsed }),
    });
  const { model, cliVersion } = CLAUDE_ROLE_MODELS.knu_reviewer['complex-critical'];
  assert.deepEqual(warnings('knu_reviewer', 'complex-critical', model), []);
  const differs = (ran) =>
    `role-model-differs: knu_reviewer complex-critical ran on ${ran}, the role table lists ${model} (Claude Code ${cliVersion}); check whether the role table needs the new model`;
  assert.deepEqual(
    warnings('knu_reviewer', 'complex-critical', model, 'claude-sonnet-5-6', 'claude-haiku-5-5'),
    [differs('claude-sonnet-5-6, claude-haiku-5-5')],
    'R10-9: a known model the role table does not name',
  );
  assert.deepEqual(
    warnings('knu_reviewer', 'complex-critical', 'claude-opus-9'),
    [
      'model-unlisted: claude-opus-9 is not in the capability table (scripts/agents/claude/model-policy.mjs); add it with its family and effort support',
      differs('claude-opus-9'),
    ],
    'R10-8 M19: a model the capability table does not list',
  );
  // A combination without a row has no model to compare.
  assert.deepEqual(warnings('knu_explorer', 'complex-critical', 'claude-opus-5-5'), []);
});

test('neutral intake to Claude proposal and H3 blocked QA is deterministic but never a host run', () => {
  const { basePacket, baseResult } = JSON.parse(
    readFileSync(
      resolve(root, 'scripts/ci/agents/common/fixtures/cross-model-handoff-cases.json'),
      'utf8',
    ),
  );
  const input = inputFor('complex-critical');
  input.sourceDigest = digestObject(basePacket.snapshot);
  const { binding, result } = candidate(input);
  assert.equal(binding.requestedModelAlias, 'opus');
  assert.equal(result.decision, 'candidate');
  assert.equal(result.descriptor.dispatchAllowed, false);
  const packet = structuredClone(basePacket);
  const qa = structuredClone(baseResult);
  packet.packetId = binding.taskId;
  packet.objective = binding.requestSummary;
  qa.packetId = binding.taskId;
  packet.lifecycle.support = 'unknown';
  qa.status = 'denied';
  qa.identity.resolvedModel = 'unknown';
  qa.identity.observedModel = 'unknown';
  qa.acceptanceCoverage[0].gap = 'No native Claude invocation was authorized.';
  qa.acceptanceCoverage[0].evidenceRefs = [];
  qa.commandsActuallyRun = [];
  qa.notRun = ['Claude native subagent model call'];
  qa.knownGaps = ['Claude runtime/model/permission qualification not run'];
  qa.confidence = 'low';
  qa.verdict = 'BLOCKED';
  qa.blocker = 'Native Claude model call not run in H3M.';
  qa.cleanup.status = 'not-started';
  const validation = validateCrossModelExchange({
    packet,
    result: qa,
    currentSnapshot: packet.snapshot,
  });
  assert.equal(validation.decision, 'accept', JSON.stringify(validation));
  assert.equal(validation.verificationClass, 'runner-live-required');
  assert.deepEqual(
    assessClaudeStaticExchange({
      binding,
      descriptor: result.descriptor,
      packet,
      result: qa,
      currentSnapshot: packet.snapshot,
    }),
    { decision: 'accept-static-blocked', liveQualified: false },
  );
  const unrelated = structuredClone(packet);
  unrelated.snapshot.headSHA = 'f'.repeat(64);
  assert.equal(
    assessClaudeStaticExchange({
      binding,
      descriptor: result.descriptor,
      packet: unrelated,
      result: qa,
      currentSnapshot: unrelated.snapshot,
    }).decision,
    'refuse',
  );
  const unrelatedObjective = structuredClone(packet);
  unrelatedObjective.objective = 'Review another unrelated change.';
  assert.equal(
    assessClaudeStaticExchange({
      binding,
      descriptor: result.descriptor,
      packet: unrelatedObjective,
      result: qa,
      currentSnapshot: unrelatedObjective.snapshot,
    }).decision,
    'refuse',
  );
  qa.verdict = 'PASS';
  assert.equal(
    validateCrossModelExchange({ packet, result: qa, currentSnapshot: packet.snapshot }).decision,
    'reject',
  );
});

test('qualification matrix leaves every native candidate and failure path not-run', () => {
  const matrix = JSON.parse(
    readFileSync(
      resolve(
        root,
        'scripts/ci/agents/claude/fixtures/claude-subagent-model-qualification-matrix.json',
      ),
      'utf8',
    ),
  );
  assert.deepEqual(
    new Set(matrix.rows.map((row) => row.profileId)),
    new Set(['bounded-extraction', 'bounded-standard', 'complex-critical']),
  );
  for (const row of matrix.rows) {
    assert.equal(row.actualInvocation, 'not-run');
    assert.ok(['haiku', 'sonnet', 'opus'].includes(row.requestedModelAlias));
    assert.match(row.expectedResolvedIdentity, /exact.*host/u);
    assert.ok(row.positiveOracle && row.adversarialOracle && row.cleanupOwner);
    assert.ok(row.denialPath && row.substitutionPath && row.timeoutPath);
    assert.ok(row.observationMethod && row.goNoGoCriterion);
    assert.deepEqual(row.tools, roles[row.role]);
    assert.ok(row.caseId && row.cleanupOwner.includes(row.caseId));
    assert.ok(row.cleanupTarget.includes(row.caseId) && row.cleanupVerifier.includes(row.caseId));
  }
});

// A registry-bound recovery travels in the task and the binding, so every recomputation agrees.
function recoveryInput(recovery) {
  const input = inputFor('bounded-standard', 'read');
  input.profileId = 'complex-critical';
  if (recovery !== undefined) input.task.recovery = recovery;
  return input;
}
const STEP_ONE = {
  of: '00000000-0000-4000-8000-000000000001',
  cause: 'result-error',
  step: 1,
  fromProfileId: 'bounded-standard',
  fromRole: 'knu_explorer',
};

test('an unbound binding carries recovery null; a ladder step lifts only the critical signal', () => {
  assert.equal(candidate().binding.recovery, null);
  assert.deepEqual(evaluateClaudeProfileEligibility(recoveryInput()).reasons, ['critical-signal']);
  assert.equal(evaluateClaudeProfileEligibility(recoveryInput(STEP_ONE)).eligible, true);
  for (const recovery of [
    { ...STEP_ONE, fromRole: 'knu_researcher' },
    { ...STEP_ONE, fromProfileId: 'complex-critical' },
  ])
    assert.ok(
      evaluateClaudeProfileEligibility(recoveryInput(recovery)).reasons.includes('critical-signal'),
      JSON.stringify(recovery),
    );
  for (const recovery of [
    { ...STEP_ONE, step: 2 },
    { ...STEP_ONE, cause: 'quota' },
    { ...STEP_ONE, extra: true },
    null,
  ])
    assert.deepEqual(
      evaluateClaudeProfileEligibility(recoveryInput(recovery)).reasons,
      ['invalid-input'],
      JSON.stringify(recovery),
    );
});

// Implementation is the Parent's own work (D-OSS-35): the ladder keeps the same-role step 1 and loses the
// executor step 2, and the policy names the retirement for a build task.
test('executor retirement: recovery keeps the same-role step 1 and has no executor step 2', () => {
  const step = policy.claudeRecoveryStep;
  assert.equal(
    step(
      { profileId: 'complex-critical', role: 'knu_executor', kind: 'build' },
      { profileId: 'complex-critical', role: 'knu_executor_xhigh', kind: 'build' },
    ),
    null,
  );
  for (const role of ['knu_explorer', 'knu_researcher'])
    assert.equal(
      step(
        { profileId: 'bounded-standard', role, kind: 'read' },
        { profileId: 'complex-critical', role, kind: 'read' },
      ),
      1,
      role,
    );
  const retry = inputFor('bounded-standard', 'read');
  retry.profileId = 'complex-critical';
  retry.task.recovery = {
    of: '00000000-0000-4000-8000-000000000001',
    cause: 'result-error',
    step: 1,
    fromProfileId: 'bounded-standard',
    fromRole: 'knu_explorer',
  };
  assert.equal(evaluateClaudeProfileEligibility(retry).eligible, true);
  retry.task.recovery = { ...retry.task.recovery, step: 2, fromProfileId: 'complex-critical' };
  assert.deepEqual(evaluateClaudeProfileEligibility(retry).reasons, ['invalid-input']);
  assert.deepEqual(
    evaluateClaudeProfileEligibility(inputFor('bounded-standard', 'build')).reasons,
    ['implementation-retired'],
  );
});

test('a step-1 recovery binding passes admission and observation; static exchange stays reviewer-only', () => {
  const { binding, result } = candidate(recoveryInput(STEP_ONE));
  assert.deepEqual(binding.recovery, STEP_ONE);
  assert.equal(result.decision, 'candidate', JSON.stringify(result));
  const descriptor = result.descriptor;
  const observed = assessClaudeModelObservation({
    binding,
    descriptor,
    receipt: {
      bindingDigest: descriptor.bindingDigest,
      status: 'complete',
      role: descriptor.role,
      requestedAlias: descriptor.requestedModel.alias,
      resolvedModel: descriptor.expectedResolvedModel,
      observedModel: descriptor.expectedResolvedModel,
      evidenceRef: 'fixture:post-tool-use',
      oracle: 'pass',
    },
  });
  assert.equal(observed.decision, 'compatible-static', JSON.stringify(observed));
  // The binding validates, so the refusal is the reviewer-only gate, not malformed input.
  assert.equal(
    assessClaudeStaticExchange({
      binding,
      descriptor,
      packet: {},
      result: {},
      currentSnapshot: {},
    }).reason,
    'role-mismatch',
  );
  // Without the bound recovery the same facts lack a critical signal, so the binding is invalid.
  const { bindingDigest, ...data } = structuredClone(binding);
  void bindingDigest;
  data.recovery = null;
  const stripped = { ...data, bindingDigest: digestObject(data) };
  assert.equal(
    assessClaudeStaticExchange({
      binding: stripped,
      descriptor,
      packet: {},
      result: {},
      currentSnapshot: {},
    }).reason,
    'invalid-input',
  );
});

// OSS-RETIRE PR ② (D-RET-3): the researcher is the light official-source research role. It takes read
// and extract on bounded-standard. KNU-RISK (D-KRR-1, DA-025) replaced the D-RET-8 medium cap: a researcher
// or explorer with no write scope is not compared with the request risk; writing tasks keep it.
const DEPLOY_REQUEST = '배포 대상 Node 공식 문서의 지원 기간 근거를 분석해줘.';
const PRICE_REQUEST = 'AWS 공식 가격 페이지의 Lightsail 월 요금 근거를 조사해줘.';
const KIND_FACTS = {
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
function researchInput({
  request = PRICE_REQUEST,
  profileId = 'bounded-standard',
  kind = 'extract',
  role = 'knu_researcher',
  impactRisk = 'low',
  sourceRef = 'plan:executor-retirement/5.3',
  recovery,
} = {}) {
  const input = inputFor('bounded-standard', 'read');
  input.envelope = buildTaskEnvelope({ request });
  input.profileId = profileId;
  input.selectionBasisRef = 'plan:executor-retirement/5.3';
  Object.assign(input.task, {
    kind,
    impactRisk,
    role,
    allowedTools: [...roles[role]],
    readScope: ['docs/development/agent-workflows/qa.md'],
    childValue: 'independent-research',
    facts: KIND_FACTS[kind].map((key) => ({ key, sourceRef, confidence: 'high' })),
  });
  if (recovery !== undefined) input.task.recovery = recovery;
  return input;
}
const reasonsOf = (patch) => evaluateClaudeProfileEligibility(researchInput(patch)).reasons;

test('a researcher takes read and extract on bounded-standard and climbs ladder step 1 in both (D-RET-3)', () => {
  // The D2.5b-PR1 shape: an official price lookup whose URL the Lead fixed in the prompt.
  assert.deepEqual(reasonsOf({ kind: 'extract' }), []);
  assert.deepEqual(reasonsOf({ kind: 'read' }), []);
  for (const kind of ['extract', 'read']) {
    const from = { profileId: 'bounded-standard', role: 'knu_researcher', kind };
    const to = { profileId: 'complex-critical', role: 'knu_researcher', kind };
    assert.equal(policy.claudeRecoveryStep(from, to), 1, kind);
    const retry = {
      of: '00000000-0000-4000-8000-000000000001',
      cause: 'result-error',
      step: 1,
      fromProfileId: 'bounded-standard',
      fromRole: 'knu_researcher',
    };
    assert.deepEqual(reasonsOf({ kind, profileId: 'complex-critical', recovery: retry }), [], kind);
  }
});

test('the extraction roles, the fact reference rule and the explorer kinds stay as they were (D-RET-3)', () => {
  // A fact sourceRef names the reference that fixed the URL; the URL itself is refused there.
  assert.deepEqual(reasonsOf({ sourceRef: 'https://aws.amazon.com/lightsail/pricing/' }), [
    'invalid-input',
  ]);
  assert.deepEqual(reasonsOf({ kind: 'extract', role: 'knu_explorer' }), []);
  assert.deepEqual(
    reasonsOf({ kind: 'extract', role: 'knu_explorer_xhigh', profileId: 'bounded-extraction' }),
    [],
  );
  // The reviewer still takes only review.
  assert.ok(reasonsOf({ kind: 'extract', role: 'knu_reviewer' }).includes('kind-role'));
});

test('research and exploration with no write scope register below the request risk (D-KRR-1)', () => {
  const deploy = (patch) => reasonsOf({ request: DEPLOY_REQUEST, kind: 'read', ...patch });
  assert.equal(buildTaskEnvelope({ request: DEPLOY_REQUEST }).risk, 'high');
  assert.equal(buildTaskEnvelope({ request: DEPLOY_REQUEST }).intent, 'analyze');
  assert.deepEqual(deploy({ impactRisk: 'medium' }), []);
  assert.deepEqual(deploy({ impactRisk: 'low' }), []);
  assert.deepEqual(deploy({ impactRisk: 'high' }), ['impact-risk']);
  assert.deepEqual(deploy({ impactRisk: 'high', profileId: 'complex-critical' }), []);
  assert.deepEqual(deploy({ kind: 'extract', impactRisk: 'medium' }), []);
  // The explorer is a read delegation too.
  assert.deepEqual(deploy({ role: 'knu_explorer', impactRisk: 'medium' }), []);
  // A binding below the request risk still validates, so admission keeps it a candidate.
  const below = candidate(
    researchInput({ request: DEPLOY_REQUEST, kind: 'read', impactRisk: 'low' }),
  );
  assert.equal(below.binding.envelopeRisk, 'high');
  assert.equal(below.binding.impactRisk, 'low');
  assert.equal(below.result.decision, 'candidate', JSON.stringify(below.result));
});

// KNU-RISK (D-KRR-1·3): a read delegation — an explorer or researcher extract or read task with no write scope —
// is registered on its declared risk even when the request words rate higher. A reviewer and a writing task keep
// the intake comparison, the profile still checks the declared risk, and an envelope risk outside low, medium and
// high is refused for every task.
const DEPLOY_LOOKUP = '배포 설정 파일의 값을 조사해줘.';
const CHANGE_READ = 'scripts/agents/claude 변경 내용을 분석해줘.';
const xhighExtraction = (patch) =>
  researchInput({
    request: DEPLOY_LOOKUP,
    role: 'knu_explorer_xhigh',
    profileId: 'bounded-extraction',
    ...patch,
  });
// The binding with only envelopeRisk replaced and its digest recomputed, as a caller could forge it.
function withEnvelopeRisk(binding, envelopeRisk) {
  const { bindingDigest: _old, ...data } = structuredClone(binding);
  data.envelopeRisk = envelopeRisk;
  return { ...data, bindingDigest: digestObject(data) };
}
function admissionOf(binding, admission, runtime) {
  return assessClaudeSubagentAdmission({
    binding,
    admission: { ...admission, bindingDigest: binding.bindingDigest },
    runtime,
    current: {
      requestId: binding.requestId,
      taskId: binding.taskId,
      sourceDigest: binding.sourceDigest,
      configDigest: binding.configDigest,
      scopeDigest: binding.scopeDigest,
      envelopeDigest: binding.envelopeDigest,
      writerInventory: { status: 'current-turn', evidenceRef: 'fixture:writer-state', active: [] },
      now,
    },
  });
}

test('a deploy-worded xhigh extraction at low keeps a valid binding and admission (KNU-RISK RED 1 (마))', () => {
  assert.equal(buildTaskEnvelope({ request: DEPLOY_LOOKUP }).risk, 'high');
  assert.equal(buildTaskEnvelope({ request: DEPLOY_LOOKUP }).intent, 'analyze');
  const admitted = candidate(xhighExtraction());
  assert.equal(admitted.binding.envelopeRisk, 'high');
  assert.equal(admitted.binding.impactRisk, 'low');
  assert.equal(admitted.binding.requestedModelAlias, 'haiku');
  assert.equal(admitted.result.decision, 'candidate', JSON.stringify(admitted.result));
});

// The product service-foundation readiness (2026-11-04) asked these two explorer extractions at low. The request
// words no longer add a risk refusal. The unread `추출해줘` intent is an intake matter (Owner Q5: recorded only)
// and is not pinned here.
test('the two product extraction requests add no risk refusal (KNU-RISK product sample, Owner Q5)', () => {
  for (const request of [
    '백오피스·권한·감사·운영 콘텐츠·legal 관련 API와 schema를 저장소에서 추출해줘.',
    'DB role·운영 자료·정리 작업·관측 log·CD 구조를 저장소에서 추출해줘.',
  ]) {
    const reasons = reasonsOf({ request, role: 'knu_explorer', kind: 'extract' });
    assert.ok(!reasons.includes('risk-downgrade'), `${request}: ${reasons.join(',')}`);
  }
});

test('the profile still checks the declared risk of a deploy-worded read (KNU-RISK 회귀 2)', () => {
  for (const role of ['knu_researcher', 'knu_explorer']) {
    const read = (patch) => reasonsOf({ request: DEPLOY_REQUEST, kind: 'read', role, ...patch });
    assert.deepEqual(read({ impactRisk: 'high' }), ['impact-risk'], role);
    assert.deepEqual(read({ impactRisk: 'high', profileId: 'complex-critical' }), [], role);
  }
});

test('a writing explorer extraction keeps read-only and the intake comparison (KNU-RISK 회귀 3)', () => {
  const writing = xhighExtraction();
  writing.task.writeScope = ['scripts/agents/claude'];
  const reasons = evaluateClaudeProfileEligibility(writing).reasons;
  assert.ok(reasons.includes('read-only'), reasons.join());
  assert.ok(reasons.includes('risk-downgrade'), reasons.join());
});

// KNU-CFG 14③ goal 5 (S141 K3): a reviewer (kind review, no write scope) is registered on its declared risk with the
// request risk recorded beside it, as a read delegation is (DA-025 widened to reviewers).
const DEPLOY_REVIEW = '배포 설정 변경을 리뷰해줘.';
function deployReview(impactRisk) {
  const review = inputFor('complex-critical');
  review.envelope = buildTaskEnvelope({ request: DEPLOY_REVIEW });
  review.task.impactRisk = impactRisk;
  return review;
}

test('a reviewer below a review-intent deploy request registers on its declared risk (KNU-CFG 14③ goal 5)', () => {
  const low = deployReview('low');
  assert.equal(low.envelope.intent, 'review');
  assert.equal(low.envelope.risk, 'high');
  for (const impactRisk of ['low', 'medium'])
    assert.deepEqual(
      evaluateClaudeProfileEligibility(deployReview(impactRisk)).reasons,
      [],
      impactRisk,
    );
  const registered = candidate(low);
  assert.equal(registered.result.decision, 'candidate', JSON.stringify(registered.result));
  assert.deepEqual(policy.claudeRequestRisk(registered.binding), {
    intake: 'high',
    declared: 'low',
    belowIntake: true,
  });
  // An envelope risk outside the ranks is refused for this reviewer too.
  for (const envelopeRisk of ['critical', 'none', 'toString'])
    assert.deepEqual(
      admissionOf(
        withEnvelopeRisk(registered.binding, envelopeRisk),
        registered.admission,
        registered.runtime,
      ),
      { decision: 'refuse', reason: 'invalid-input', descriptor: null },
      envelopeRisk,
    );
});

test('a reviewer at or above the request risk is unchanged (KNU-CFG 14③ goal 5 control)', () => {
  const review = inputFor('complex-critical');
  review.envelope = buildTaskEnvelope({ request: DEPLOY_REVIEW });
  review.task.impactRisk = 'high';
  assert.deepEqual(evaluateClaudeProfileEligibility(review).reasons, []);
  assert.deepEqual(policy.claudeRequestRisk(candidate(review).binding), {
    intake: 'high',
    declared: 'high',
    belowIntake: false,
  });
});

test('a reviewer binding whose envelope risk is no rank is still refused at admission (KNU-CFG 14③ goal 5 control)', () => {
  const review = inputFor('complex-critical');
  review.envelope = buildTaskEnvelope({ request: DEPLOY_REVIEW });
  const registered = candidate(review);
  assert.equal(registered.result.decision, 'candidate', JSON.stringify(registered.result));
  for (const envelopeRisk of ['critical', 'none', 'toString'])
    assert.deepEqual(
      admissionOf(
        withEnvelopeRisk(registered.binding, envelopeRisk),
        registered.admission,
        registered.runtime,
      ),
      { decision: 'refuse', reason: 'invalid-input', descriptor: null },
      envelopeRisk,
    );
});

test('a reviewer with a write scope below its request risk keeps risk-downgrade (KNU-CFG 14③ goal 5 control)', () => {
  const writing = deployReview('low');
  writing.task.writeScope = ['scripts/agents/claude'];
  const reasons = evaluateClaudeProfileEligibility(writing).reasons;
  assert.ok(reasons.includes('read-only'), reasons.join());
  assert.ok(reasons.includes('risk-downgrade'), reasons.join());
});

test('a reviewer on a kind other than review below its request risk keeps risk-downgrade (KNU-CFG 14③ goal 5 control)', () => {
  for (const kind of ['read', 'extract']) {
    const other = deployReview('low');
    other.task.kind = kind;
    const reasons = evaluateClaudeProfileEligibility(other).reasons;
    assert.ok(reasons.includes('kind-role'), `${kind}: ${reasons.join()}`);
    assert.ok(reasons.includes('risk-downgrade'), `${kind}: ${reasons.join()}`);
  }
});

test('a read binding whose envelope risk is no rank is refused at admission (KNU-RISK 회귀 6)', () => {
  assert.equal(buildTaskEnvelope({ request: CHANGE_READ }).risk, 'medium');
  const read = candidate(
    researchInput({
      request: CHANGE_READ,
      role: 'knu_explorer',
      kind: 'read',
      impactRisk: 'medium',
    }),
  );
  assert.equal(read.result.decision, 'candidate', JSON.stringify(read.result));
  const unchanged = withEnvelopeRisk(read.binding, 'medium');
  assert.equal(
    admissionOf(unchanged, read.admission, read.runtime).decision,
    'candidate',
    'the recomputed digest alone is admitted',
  );
  for (const envelopeRisk of ['critical', 'none', 'toString']) {
    const forged = withEnvelopeRisk(read.binding, envelopeRisk);
    assert.deepEqual(admissionOf(forged, read.admission, read.runtime), {
      decision: 'refuse',
      reason: 'invalid-input',
      descriptor: null,
    });
  }
});

test('a read scope segment takes letters, marks, digits and . _ - ( ) [ ] and every segment must (P6 ④ 착수 5.1)', () => {
  const withScope = (readScope) => {
    const input = researchInput();
    input.task.readScope = readScope;
    return evaluateClaudeProfileEligibility(input).reasons;
  };
  assert.deepEqual(withScope(['docs/(guide)/[id]/화면-설명_1.md']), []);
  for (const path of ['docs/(guide)/a b.md', 'docs/a;b/qa.md', 'docs/../qa.md', './docs', 'docs/'])
    assert.deepEqual(withScope([path]), ['invalid-input'], path);
});

test('a read scope path must be in NFC like native-session safePath (P6 ④ 1회차 m1-F6)', () => {
  const withScope = (readScope) => {
    const input = researchInput();
    input.task.readScope = readScope;
    return evaluateClaudeProfileEligibility(input).reasons;
  };
  assert.deepEqual(withScope(['문서/설명.md']), []);
  assert.deepEqual(withScope(['문서/설명.md'.normalize('NFD')]), ['invalid-input']);
});

// KNU-FRICTION R8 (D-KRF-7): the classification constant and the B1 table change no decision. The sweep is the
// readiness `equivalence/sweep.mjs` set: every profile × role × kind·impactRisk·complexity·uncertainty value with one
// value outside each (write, critical, open, open) × childValue (a value, none, empty), 5184 rows. Its JSON lines
// digest was the 1b66bf99 value (d7974910…); a later change that moves a decision raises POLICY_REVISION and this digest
// together. KNU-CFG 14③ goal 5 (POLICY_REVISION 2026-12-06.1) moved the 24 knu_reviewer review rows at impactRisk low
// under the medium review request: each lost only risk-downgrade, and the four complex-critical rows with no other
// reason became eligible.
const SWEEP_BASE_DIGEST = 'e61410dcbff24c101a53746fef57c0c20f718e51779243717d3d3778dc17d606';
const SWEEP_FACTS = {
  extract: [
    'source-bound',
    'fixed-input',
    'single-step',
    'output-schema',
    'acceptance',
    'independent-check',
  ],
  read: ['source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'],
  review: [
    'source-bound',
    'bounded-scope',
    'acceptance',
    'oracle',
    'independent-qa',
    'fresh-context',
  ],
};
const SWEEP_REQUEST = {
  extract: 'sample.txt 내용을 분석해줘.',
  read: 'sample.txt 내용을 분석해줘.',
  review: 'sample.txt 변경을 리뷰해줘.',
};
function sweepRow(profileId, role, kind, impactRisk, complexity, uncertainty, childValue) {
  const issuedAt = new Date('2026-12-01T00:00:00.000Z');
  return evaluateClaudeProfileEligibility({
    envelope: buildTaskEnvelope({ request: SWEEP_REQUEST[kind] ?? SWEEP_REQUEST.read }),
    profileId,
    selectedBy: 'lead',
    selectionBasisRef: 'plan:sweep/equivalence',
    task: {
      taskId: 'sweep',
      kind,
      impactRisk,
      complexity,
      uncertainty,
      role,
      allowedTools: [...roles[role]],
      readScope: ['sample.txt'],
      writeScope: [],
      writeOwner: null,
      childValue,
      independent: true,
      knownGaps: [],
      facts: (SWEEP_FACTS[kind] ?? SWEEP_FACTS.read).map((key) => ({
        key,
        sourceRef: 'plan:sweep',
        confidence: 'high',
      })),
    },
    sourceDigest: `sha256:${'1'.repeat(64)}`,
    configDigest: `sha256:${'2'.repeat(64)}`,
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 15 * 60 * 1000).toISOString(),
  });
}

test('the classification sweep decides as at 1b66bf99 but for the reviewer risk rows (KNU-FRICTION R8 (가), KNU-CFG 14③ goal 5)', () => {
  const lines = [];
  for (const profileId of ['bounded-extraction', 'bounded-standard', 'complex-critical'])
    for (const role of Object.keys(roles))
      for (const kind of ['extract', 'read', 'review', 'write'])
        for (const impactRisk of ['low', 'medium', 'high', 'critical'])
          for (const complexity of ['bounded', 'complex', 'open'])
            for (const uncertainty of ['resolved', 'uncertain', 'open'])
              for (const childValue of ['independent-check', 'none', '']) {
                const out = sweepRow(
                  profileId,
                  role,
                  kind,
                  impactRisk,
                  complexity,
                  uncertainty,
                  childValue,
                );
                lines.push(
                  JSON.stringify({
                    profileId,
                    role,
                    kind,
                    impactRisk,
                    complexity,
                    uncertainty,
                    childValue,
                    eligible: out.eligible,
                    reasons: out.reasons,
                  }),
                );
              }
  assert.equal(lines.length, 5184);
  assert.equal(
    createHash('sha256')
      .update(`${lines.join('\n')}\n`)
      .digest('hex'),
    SWEEP_BASE_DIGEST,
    'R8 (가): the sweep digest',
  );
});

test('the exported classification values are the values validateTask admitted at 1b66bf99 (KNU-FRICTION R8 (나))', () => {
  assert.deepEqual(
    policy.CLAUDE_TASK_CLASSIFICATION,
    {
      kind: ['extract', 'read', 'review'],
      impactRisk: ['low', 'medium', 'high'],
      complexity: ['bounded', 'complex'],
      uncertainty: ['resolved', 'uncertain'],
    },
    'R8 (나): CLAUDE_TASK_CLASSIFICATION',
  );
  assert.ok(Object.isFrozen(policy.CLAUDE_TASK_CLASSIFICATION.kind), 'R8 (나): frozen');
});

// R8 (다): the profile table of claude-model-profiles.md "분류 field 값과 profile 입장 조건" predicts the kind,
// impact-risk, complexity, uncertainty and critical-signal reasons of every allowed classification.
test('the classification table predicts the profile reasons of every allowed classification (KNU-FRICTION R8 (다))', () => {
  const doc = readFileSync(
    resolve(root, 'docs/development/agent-workflows/adapters/claude-model-profiles.md'),
    'utf8',
  );
  const section = doc.split('### 분류 field 값과 profile 입장 조건')[1]?.split('\n#')[0] ?? '';
  const ticks = (cell) => [...cell.matchAll(/`([^`]+)`/gu)].map((match) => match[1]);
  const rows = section
    .split('\n')
    .filter((line) => /^\| `[a-z]+-[a-z-]+`/u.test(line))
    .map((line) =>
      line
        .slice(1, -1)
        .split('|')
        .map((cell) => cell.trim()),
    );
  assert.equal(rows.length, 3, 'R8 (다): the profile rows of the table');
  const table = Object.fromEntries(
    rows.map(([id, kinds, impactRisks, complexities, uncertainties, , signal]) => {
      // The signal cell names field-value pairs: the classification ones are the signals (one suffices), and the
      // kind and role pair is the independent review that needs none.
      const pairs = [...signal.matchAll(/`([A-Za-z]+)` `([a-z_]+)`/gu)].map(([, f, v]) => [f, v]);
      return [
        ticks(id)[0],
        {
          kind: ticks(kinds),
          impactRisk: ticks(impactRisks),
          complexity: ticks(complexities),
          uncertainty: ticks(uncertainties),
          signals: pairs.filter(([f]) => !['kind', 'role'].includes(f)),
          exempt: pairs.filter(([f]) => ['kind', 'role'].includes(f)),
        },
      ];
    }),
  );
  const values = policy.CLAUDE_TASK_CLASSIFICATION;
  let compared = 0;
  for (const [profileId, row] of Object.entries(table))
    for (const role of Object.keys(roles))
      for (const kind of values.kind)
        for (const impactRisk of values.impactRisk)
          for (const complexity of values.complexity)
            for (const uncertainty of values.uncertainty) {
              const task = { kind, impactRisk, complexity, uncertainty, role };
              const expected = [
                ...(row.kind.includes(kind) ? [] : ['kind']),
                ...(row.impactRisk.includes(impactRisk) ? [] : ['impact-risk']),
                ...(row.complexity.includes(complexity) ? [] : ['complexity']),
                ...(row.uncertainty.includes(uncertainty) ? [] : ['uncertainty']),
                ...(row.signals.length &&
                !row.signals.some(([f, v]) => task[f] === v) &&
                !(row.exempt.length && row.exempt.every(([f, v]) => task[f] === v))
                  ? ['critical-signal']
                  : []),
              ];
              const actual = sweepRow(
                profileId,
                role,
                kind,
                impactRisk,
                complexity,
                uncertainty,
                'independent-check',
              ).reasons.filter((reason) =>
                ['kind', 'impact-risk', 'complexity', 'uncertainty', 'critical-signal'].includes(
                  reason,
                ),
              );
              assert.deepEqual(actual, expected, `R8 (다): ${profileId} ${JSON.stringify(task)}`);
              compared += 1;
            }
  assert.equal(compared, 3 * 4 * 3 * 3 * 2 * 2);
});
