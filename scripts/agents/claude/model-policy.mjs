import { createHash } from 'node:crypto';

import { validateCrossModelExchange, validateTaskEnvelope } from '../common/index.mjs';

const POLICY_REVISION = '2026-12-06.1';
const DIGEST = /^sha256:[a-f0-9]{64}$/u;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/u;
const SAFE_REF = /^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,299}$/u;
const EXACT_MODEL_ID = /^claude-(?:haiku|sonnet|opus)-[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/u;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

// Exact model ID to its family and whether it supports effort. An ID listed without effort has no effort to compare
// with the role effort; any other ID supports effort.
export const CLAUDE_MODEL_CAPABILITIES = deepFreeze({
  'claude-haiku-4-5-20251001': { family: 'haiku', effort: false },
  'claude-haiku-5-5': { family: 'haiku', effort: true },
  'claude-sonnet-5-5': { family: 'sonnet', effort: true },
  'claude-sonnet-5-6': { family: 'sonnet', effort: true },
  'claude-opus-5-5': { family: 'opus', effort: true },
  'claude-opus-5-6': { family: 'opus', effort: true },
});
export function claudeModelSupportsEffort(modelId) {
  return (
    !Object.hasOwn(CLAUDE_MODEL_CAPABILITIES, modelId) || CLAUDE_MODEL_CAPABILITIES[modelId].effort
  );
}
// The model aliases the Agent tool takes (Claude Code 2.1.355). A family outside them cannot be chosen by a call.
export const CLAUDE_AGENT_MODEL_ALIASES = deepFreeze(['sonnet', 'opus', 'haiku', 'fable']);
// The family of a model ID: the table's, else the family its name carries, else null.
export function claudeModelFamily(modelId) {
  if (Object.hasOwn(CLAUDE_MODEL_CAPABILITIES, modelId))
    return CLAUDE_MODEL_CAPABILITIES[modelId].family;
  return (
    String(modelId)
      .split('-')
      .find((part) => CLAUDE_AGENT_MODEL_ALIASES.includes(part)) ?? null
  );
}
// Role and profile to the model ID it was observed on and the Claude Code version of that observation. The role table of
// docs/development/agent-workflows/adapters/claude-code.md and the `model` of .claude/agents/knu_reviewer.md are checked
// against it. A settlement on another model only warns (claudeModelWarnings).
export const CLAUDE_ROLE_MODELS = deepFreeze({
  knu_explorer_xhigh: {
    'bounded-extraction': { model: 'claude-haiku-5-5', cliVersion: '2.1.354' },
  },
  knu_explorer: { 'bounded-standard': { model: 'claude-sonnet-5-6', cliVersion: '2.1.354' } },
  knu_researcher: { 'bounded-standard': { model: 'claude-sonnet-5-6', cliVersion: '2.1.354' } },
  knu_reviewer: { 'complex-critical': { model: 'claude-opus-5-6', cliVersion: '2.1.354' } },
});
// A model any row of the role table names: a child on it is held to the role effort.
export function claudeRoleTableLists(modelId) {
  return Object.values(CLAUDE_ROLE_MODELS)
    .flatMap((profiles) => Object.values(profiles))
    .some(({ model }) => model === modelId);
}
// What a task that ran records of its models (umbrella D-OSS-20 ④): the model the host resolved, every model the child
// used in the order it first appears, the version the registration named, and only the marks that apply.
// - notUpgraded: a reviewer that did not run on Opus alone. A family nobody can tell is not Opus.
// - differsFromRequested: a model other than the named version.
// - unknownModel: the models the capability table does not list.
// - effortDiffers: a model outside the role table whose observed effort is not the role effort.
export function claudeModelUse({
  role,
  requestedModel = null,
  resolvedModel,
  modelsUsed,
  effortDiffers = [],
}) {
  const unknown = modelsUsed.filter((id) => !Object.hasOwn(CLAUDE_MODEL_CAPABILITIES, id));
  return {
    resolvedModel,
    modelsUsed,
    ...(requestedModel === null ? {} : { requestedModel }),
    ...(role === 'knu_reviewer' && modelsUsed.some((id) => claudeModelFamily(id) !== 'opus')
      ? { notUpgraded: true }
      : {}),
    ...(requestedModel !== null && modelsUsed.some((id) => id !== requestedModel)
      ? { differsFromRequested: true }
      : {}),
    ...(unknown.length ? { unknownModel: unknown } : {}),
    ...(effortDiffers.length ? { effortDiffers } : {}),
  };
}
// The lines a settlement warns with; none of them refuses it. A role and profile the role table does not list has no
// model to compare.
export function claudeModelWarnings({ role, profileId, modelUse }) {
  const listed = CLAUDE_ROLE_MODELS[role]?.[profileId];
  const other = listed ? modelUse.modelsUsed.filter((id) => id !== listed.model) : [];
  return [
    ...(modelUse.unknownModel ?? []).map(
      (id) =>
        `model-unlisted: ${id} is not in the capability table (scripts/agents/claude/model-policy.mjs); add it with its family and effort support`,
    ),
    ...(other.length
      ? [
          `role-model-differs: ${role} ${profileId} ran on ${other.join(', ')}, the role table lists ${listed.model} (Claude Code ${listed.cliVersion}); check whether the role table needs the new model`,
        ]
      : []),
  ];
}

const ROLE_TOOLS = deepFreeze({
  knu_explorer: ['Read', 'Grep', 'Glob'],
  knu_explorer_xhigh: ['Read', 'Grep', 'Glob'],
  knu_researcher: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
  knu_reviewer: ['Read', 'Grep', 'Glob'],
});
// The classification values a task names (KNU-FRICTION D-KRF-2): validateTask admits these and nothing else, the
// registry names a value outside them with its field, and the table "분류 field 값과 profile 입장 조건" of
// docs/development/agent-workflows/adapters/claude-model-profiles.md is checked against them. childValue is free text.
export const CLAUDE_TASK_CLASSIFICATION = deepFreeze({
  kind: ['extract', 'read', 'review'],
  impactRisk: ['low', 'medium', 'high'],
  complexity: ['bounded', 'complex'],
  uncertainty: ['resolved', 'uncertain'],
});
// Implementation is the Parent's own work (D-OSS-35): every child role is read-only, and a task of the
// retired build kind is refused with this reason instead of a generic gap.
export const IMPLEMENTATION_RETIRED =
  'implementation-retired: the build kind and its executor roles were retired; the Parent implements and has its diff reviewed with /knu-review --parent-subject';
// The former build roles, named only so a task that still asks for one gets the retirement reason
// rather than a bare unknown role.
const RETIRED_BUILD_ROLES = new Set(['knu_executor', 'knu_executor_xhigh']);
// The kind-role table (`rolesForKind`) is the one source: build is retired because no role takes it, so
// the helper, the session and eligibility refuse a build task, or a task naming a former build role,
// only while that table has no build row.
export function isRetiredClaudeTask(task) {
  return (
    rolesForKind('build').length === 0 &&
    (task?.kind === 'build' || RETIRED_BUILD_ROLES.has(task?.role))
  );
}

const PROFILES = deepFreeze([
  {
    id: 'bounded-extraction',
    modelAlias: 'haiku',
    kinds: ['extract'],
    impactRisks: ['low'],
    complexities: ['bounded'],
    roles: ['knu_explorer_xhigh'],
    allowedTools: ['Read', 'Grep', 'Glob'],
    requiredFacts: [
      'source-bound',
      'fixed-input',
      'single-step',
      'output-schema',
      'acceptance',
      'independent-check',
    ],
    readOnly: true,
  },
  {
    id: 'bounded-standard',
    modelAlias: 'sonnet',
    kinds: ['extract', 'read'],
    impactRisks: ['low', 'medium'],
    complexities: ['bounded'],
    roles: ['knu_explorer', 'knu_explorer_xhigh', 'knu_researcher'],
    allowedTools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
    requiredFacts: ['source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'],
    readOnly: true,
  },
  {
    id: 'complex-critical',
    modelAlias: 'opus',
    kinds: ['extract', 'read', 'review'],
    impactRisks: ['low', 'medium', 'high'],
    complexities: ['bounded', 'complex'],
    roles: ['knu_explorer', 'knu_researcher', 'knu_reviewer'],
    allowedTools: ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch'],
    requiredFacts: ['source-bound', 'bounded-scope', 'acceptance', 'oracle', 'independent-qa'],
    readOnly: true,
  },
]);

const PROFILE_BY_ID = new Map(PROFILES.map((profile) => [profile.id, profile]));
const INPUT_FIELDS = [
  'envelope',
  'profileId',
  'selectedBy',
  'selectionBasisRef',
  'task',
  'sourceDigest',
  'configDigest',
  'issuedAt',
  'expiresAt',
];
const TASK_FIELDS = [
  'taskId',
  'kind',
  'impactRisk',
  'complexity',
  'uncertainty',
  'role',
  'allowedTools',
  'readScope',
  'writeScope',
  'writeOwner',
  'childValue',
  'independent',
  'knownGaps',
  'facts',
];
// Only the registry writes `recovery`, after binding the retry to its failed first task.
const TASK_OPTIONAL_FIELDS = ['recovery'];
const RECOVERY_FIELDS = ['of', 'cause', 'step', 'fromProfileId', 'fromRole'];
const RECOVERY_CAUSES = deepFreeze(['result-error', 'omission', 'context-missing']);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const FACT_FIELDS = ['key', 'sourceRef', 'confidence'];
const ADMISSION_FIELDS = [
  'bindingDigest',
  'taskId',
  'envelopeDigest',
  'sourceDigest',
  'configDigest',
  'scopeDigest',
  'approvedBy',
  'authorityRef',
  'permission',
  'qaOwner',
  'issuedAt',
  'expiresAt',
];
const RUNTIME_FIELDS = [
  'support',
  'permission',
  'quota',
  'freshness',
  'role',
  'roleTools',
  'requestedAlias',
  'expectedResolvedModel',
  'evidenceRef',
];
const CURRENT_FIELDS = [
  'requestId',
  'taskId',
  'envelopeDigest',
  'sourceDigest',
  'configDigest',
  'scopeDigest',
  'writerInventory',
  'now',
];
const BINDING_FIELDS = [
  'schemaVersion',
  'policyRevision',
  'requestId',
  'requestSummary',
  'taskId',
  'envelopeDigest',
  'envelopeIntent',
  'envelopeAction',
  'envelopeRisk',
  'envelopePath',
  'profileId',
  'taskKind',
  'impactRisk',
  'complexity',
  'uncertainty',
  'childValue',
  'independent',
  'knownGaps',
  'requestedModelAlias',
  'requestedModelSource',
  'selectedBy',
  'selectionBasisRef',
  'role',
  'allowedTools',
  'readScope',
  'writeScope',
  'writeOwner',
  'sourceDigest',
  'configDigest',
  'scopeDigest',
  'issuedAt',
  'expiresAt',
  'taskFacts',
  'recovery',
  'bindingDigest',
];
const DESCRIPTOR_FIELDS = [
  'schemaVersion',
  'bindingDigest',
  'taskId',
  'host',
  'transport',
  'role',
  'allowedTools',
  'writeOwner',
  'requestedModel',
  'expectedResolvedModel',
  'evidenceRef',
  'dispatchAllowed',
  'applied',
  'runtimeQualification',
];
const RECEIPT_FIELDS = [
  'bindingDigest',
  'status',
  'role',
  'requestedAlias',
  'resolvedModel',
  'observedModel',
  'evidenceRef',
  'oracle',
];

export function listClaudeSubagentProfiles() {
  return PROFILES;
}

export function evaluateClaudeProfileEligibility(input) {
  if (isRetiredClaudeTask(input?.task))
    return deepFreeze({ eligible: false, reasons: ['implementation-retired'] });
  const reasons = [];
  try {
    exact(input, INPUT_FIELDS);
    exact(input.task, TASK_FIELDS, TASK_OPTIONAL_FIELDS);
    assertEnvelope(input.envelope);
    digest(input.sourceDigest);
    digest(input.configDigest);
    identifier(input.task.taskId);
    reference(input.selectionBasisRef);
    require(input.selectedBy === 'lead');
    validInterval(input.issuedAt, input.expiresAt);
    validateTask(input.task);
  } catch {
    reasons.push('invalid-input');
  }
  if (reasons.length > 0) return deepFreeze({ eligible: false, reasons });

  const profile = PROFILE_BY_ID.get(input?.profileId);
  if (!profile) reasons.push('unknown-profile');
  if (profile && input?.task) {
    reasons.push(...envelopeReasons(input.envelope, input.task));
    reasons.push(...eligibilityReasons(profile, input.task));
  }

  return deepFreeze({ eligible: reasons.length === 0, reasons: [...new Set(reasons)] });
}

export function createClaudeSubagentBinding(input) {
  const eligibility = evaluateClaudeProfileEligibility(input);
  if (!eligibility.eligible) {
    throw new TypeError(`Claude subagent binding is ineligible: ${eligibility.reasons.join(', ')}`);
  }
  const profile = PROFILE_BY_ID.get(input.profileId);
  const scope = {
    role: input.task.role,
    allowedTools: [...input.task.allowedTools],
    readScope: [...input.task.readScope],
    writeScope: [...input.task.writeScope],
    writeOwner: input.task.writeOwner,
  };
  const data = {
    schemaVersion: 1,
    policyRevision: POLICY_REVISION,
    requestId: input.envelope.requestId,
    requestSummary: input.envelope.requestSummary,
    taskId: input.task.taskId,
    envelopeDigest: hash(input.envelope),
    envelopeIntent: input.envelope.intent,
    envelopeAction: input.envelope.authorizedAction,
    envelopeRisk: input.envelope.risk,
    envelopePath: input.envelope.recommendedPath,
    profileId: profile.id,
    taskKind: input.task.kind,
    impactRisk: input.task.impactRisk,
    complexity: input.task.complexity,
    uncertainty: input.task.uncertainty,
    childValue: input.task.childValue,
    independent: input.task.independent,
    knownGaps: [...input.task.knownGaps],
    requestedModelAlias: profile.modelAlias,
    requestedModelSource: `profile:${profile.id}`,
    selectedBy: input.selectedBy,
    selectionBasisRef: input.selectionBasisRef,
    role: input.task.role,
    allowedTools: [...input.task.allowedTools],
    readScope: [...input.task.readScope],
    writeScope: [...input.task.writeScope],
    writeOwner: input.task.writeOwner,
    sourceDigest: input.sourceDigest,
    configDigest: input.configDigest,
    scopeDigest: hash(scope),
    issuedAt: input.issuedAt,
    expiresAt: input.expiresAt,
    taskFacts: structuredClone(input.task.facts),
    recovery: input.task.recovery ? { ...input.task.recovery } : null,
  };
  return deepFreeze({ ...data, bindingDigest: hash(data) });
}

export function assessClaudeSubagentAdmission(input) {
  try {
    exact(input, ['binding', 'admission', 'runtime', 'current']);
    const { binding, admission, runtime, current } = input;
    validateBinding(binding);
    checked(admission !== null && admission !== undefined, 'missing-admission');
    exact(admission, ADMISSION_FIELDS);
    exact(runtime, RUNTIME_FIELDS);
    exact(current, CURRENT_FIELDS);
    for (const field of ['envelopeDigest', 'sourceDigest', 'configDigest', 'scopeDigest']) {
      digest(admission[field]);
      digest(current[field]);
      checked(
        admission[field] === binding[field] && current[field] === binding[field],
        'stale-binding',
      );
    }
    checked(admission.bindingDigest === binding.bindingDigest, 'stale-binding');
    checked(
      admission.taskId === binding.taskId && current.taskId === binding.taskId,
      'stale-binding',
    );
    checked(current.requestId === binding.requestId, 'stale-binding');
    require(admission.approvedBy === 'lead');
    reference(admission.authorityRef);
    checked(admission.permission === 'allowed', 'admission-denied');
    require(admission.qaOwner === 'independent-reviewer');
    require(admission.qaOwner !== binding.writeOwner);
    validInterval(admission.issuedAt, admission.expiresAt);
    checked(within(current.now, binding.issuedAt, binding.expiresAt), 'stale-binding');
    checked(within(current.now, admission.issuedAt, admission.expiresAt), 'stale-binding');
    validateWriterInventory(current.writerInventory);
    checked(
      !current.writerInventory.active.some(({ writeScope }) =>
        writeScope.some((activePath) =>
          binding.writeScope.some((path) => pathsOverlap(activePath, path)),
        ),
      ),
      'writer-conflict',
    );

    checked(
      runtime.support === 'supported',
      runtime.support === 'unknown' ? 'runtime-unknown' : 'runtime-unsupported',
    );
    checked(runtime.permission === 'allowed', 'permission-denied');
    checked(
      runtime.quota === 'available',
      runtime.quota === 'unknown' ? 'quota-unknown' : 'quota-denied',
    );
    checked(runtime.freshness === 'current-turn', 'stale-runtime');
    checked(runtime.role === binding.role, 'role-mismatch');
    checked(runtime.requestedAlias === binding.requestedModelAlias, 'model-mismatch');
    exactStringArray(runtime.roleTools);
    checked(
      equalArrays(runtime.roleTools, ROLE_TOOLS[binding.role]) &&
        equalArrays(binding.allowedTools, runtime.roleTools),
      'tool-mismatch',
    );
    checked(
      modelIdentityMatches(binding.requestedModelAlias, runtime.expectedResolvedModel),
      'model-mismatch',
    );
    reference(runtime.evidenceRef);

    const descriptor = deepFreeze({
      schemaVersion: 1,
      bindingDigest: binding.bindingDigest,
      taskId: binding.taskId,
      host: 'claude-code',
      transport: 'native-subagent',
      role: binding.role,
      allowedTools: [...binding.allowedTools],
      writeOwner: binding.writeOwner,
      requestedModel: {
        alias: binding.requestedModelAlias,
        source: binding.requestedModelSource,
      },
      expectedResolvedModel: runtime.expectedResolvedModel,
      evidenceRef: runtime.evidenceRef,
      dispatchAllowed: false,
      applied: false,
      runtimeQualification: 'not-run',
    });
    return deepFreeze({ decision: 'candidate', descriptor });
  } catch (error) {
    return deepFreeze({ decision: 'refuse', reason: policyReason(error), descriptor: null });
  }
}

export function assessClaudeModelObservation({ binding, descriptor, receipt, ...extra } = {}) {
  try {
    require(Object.keys(extra).length === 0);
    validateBinding(binding);
    validateDescriptor(descriptor);
    checked(
      descriptor.bindingDigest === binding.bindingDigest &&
        descriptor.taskId === binding.taskId &&
        descriptor.role === binding.role &&
        equalArrays(descriptor.allowedTools, binding.allowedTools) &&
        descriptor.writeOwner === binding.writeOwner &&
        descriptor.requestedModel.alias === binding.requestedModelAlias &&
        descriptor.requestedModel.source === binding.requestedModelSource,
      'binding-mismatch',
    );
    exact(receipt, RECEIPT_FIELDS);
    checked(receipt.bindingDigest === descriptor.bindingDigest, 'binding-mismatch');
    checked(
      receipt.status === 'complete',
      ['denied', 'timed-out', 'cancelled'].includes(receipt.status) ? receipt.status : 'incomplete',
    );
    checked(receipt.role === descriptor.role, 'role-mismatch');
    checked(receipt.requestedAlias === descriptor.requestedModel.alias, 'model-mismatch');
    // Which model ran does not refuse the result (umbrella D-OSS-20 ④): the receipt keeps the requested, resolved and
    // observed values, and only a resolved model that was not the observed one is no observation.
    checked(
      receipt.observedModel === receipt.resolvedModel &&
        text(receipt.observedModel) &&
        receipt.observedModel !== 'unknown',
      'unobserved-model',
    );
    reference(receipt.evidenceRef);
    checked(receipt.oracle === 'pass', 'oracle-failed');
    return deepFreeze({ decision: 'compatible-static', liveQualified: false });
  } catch (error) {
    return deepFreeze({ decision: 'blocked', reason: policyReason(error), liveQualified: false });
  }
}

export function assessClaudeStaticExchange({
  binding,
  descriptor,
  packet,
  result,
  currentSnapshot,
} = {}) {
  try {
    validateBinding(binding);
    validateDescriptor(descriptor);
    checked(binding.taskKind === 'review' && binding.role === 'knu_reviewer', 'role-mismatch');
    checked(
      descriptor.bindingDigest === binding.bindingDigest &&
        descriptor.taskId === binding.taskId &&
        descriptor.role === binding.role &&
        descriptor.writeOwner === binding.writeOwner &&
        equalArrays(descriptor.allowedTools, binding.allowedTools) &&
        descriptor.requestedModel.alias === binding.requestedModelAlias &&
        descriptor.requestedModel.source === binding.requestedModelSource,
      'binding-mismatch',
    );
    checked(
      packet?.packetId === binding.taskId &&
        packet?.objective === binding.requestSummary &&
        hash(packet?.snapshot) === binding.sourceDigest &&
        packet?.intent?.modelIntent === 'independent-read-only-reviewer',
      'handoff-mismatch',
    );
    checked(
      result?.identity?.requestedModelIntent === packet.intent.modelIntent &&
        result?.identity?.resolvedModel === 'unknown' &&
        result?.identity?.observedModel === 'unknown' &&
        result?.verdict === 'BLOCKED',
      'handoff-mismatch',
    );
    const neutral = validateCrossModelExchange({ packet, result, currentSnapshot });
    checked(neutral.decision === 'accept', 'invalid-handoff');
    return deepFreeze({ decision: 'accept-static-blocked', liveQualified: false });
  } catch (error) {
    return deepFreeze({ decision: 'refuse', reason: policyReason(error), liveQualified: false });
  }
}

function validateTask(task) {
  require(CLAUDE_TASK_CLASSIFICATION.kind.includes(task.kind));
  require(CLAUDE_TASK_CLASSIFICATION.impactRisk.includes(task.impactRisk));
  require(CLAUDE_TASK_CLASSIFICATION.complexity.includes(task.complexity));
  require(CLAUDE_TASK_CLASSIFICATION.uncertainty.includes(task.uncertainty));
  require(Object.hasOwn(ROLE_TOOLS, task.role));
  exactStringArray(task.allowedTools);
  require(equalArrays(task.allowedTools, ROLE_TOOLS[task.role]));
  safePaths(task.readScope, true);
  safePaths(task.writeScope, false);
  require(
    task.writeOwner === null || (typeof task.writeOwner === 'string' && ID.test(task.writeOwner)),
  );
  require(text(task.childValue));
  require(typeof task.independent === 'boolean');
  exactStringArray(task.knownGaps);
  require(Array.isArray(task.facts) && task.facts.length > 0);
  const keys = new Set();
  for (const fact of task.facts) {
    exact(fact, FACT_FIELDS);
    require(typeof fact.key === 'string' && ID.test(fact.key) && !keys.has(fact.key));
    keys.add(fact.key);
    reference(fact.sourceRef);
    require(fact.confidence === 'high');
  }
  if (task.recovery !== undefined) validateRecovery(task.recovery);
}

function validateRecovery(recovery) {
  exact(recovery, RECOVERY_FIELDS);
  require(typeof recovery.of === 'string' && UUID.test(recovery.of));
  require(RECOVERY_CAUSES.includes(recovery.cause));
  require([0, 1].includes(recovery.step));
  require((recovery.cause === 'context-missing') === (recovery.step === 0));
  require(PROFILE_BY_ID.has(recovery.fromProfileId));
  require(Object.hasOwn(ROLE_TOOLS, recovery.fromRole));
}

// The Owner ladder: 1 Haiku xhigh extraction to Sonnet xhigh, or Sonnet high to Opus high, in the
// same role, 0 the same profile and role. Any other move is no ladder step.
export function claudeRecoveryStep(from, to) {
  if (from.kind !== to.kind) return null;
  if (from.profileId === to.profileId && from.role === to.role) return 0;
  if (
    from.profileId === 'bounded-extraction' &&
    to.profileId === 'bounded-standard' &&
    from.role === 'knu_explorer_xhigh' &&
    to.role === 'knu_explorer_xhigh' &&
    to.kind === 'extract'
  )
    return 1;
  if (
    from.profileId === 'bounded-standard' &&
    to.profileId === 'complex-critical' &&
    from.role === to.role &&
    ['knu_explorer', 'knu_researcher'].includes(to.role)
  )
    return 1;
  return null;
}

// A bound retry one step up keeps the first task facts, so it is exempt from the critical signal.
function ladderRetry(profile, task) {
  const recovery = task.recovery;
  return (
    Boolean(recovery) &&
    recovery.step > 0 &&
    claudeRecoveryStep(
      { profileId: recovery.fromProfileId, role: recovery.fromRole, kind: task.kind },
      { profileId: profile.id, role: task.role, kind: task.kind },
    ) === recovery.step
  );
}

function eligibilityReasons(profile, task) {
  const reasons = [];
  const writing = Array.isArray(task.writeScope) && task.writeScope.length > 0;
  const independentReadOnlyReview =
    task.kind === 'review' &&
    task.role === 'knu_reviewer' &&
    task.independent === true &&
    !writing &&
    task.writeOwner === null;
  if (!profile.kinds.includes(task.kind)) reasons.push('kind');
  if (!profile.impactRisks.includes(task.impactRisk)) reasons.push('impact-risk');
  if (!profile.complexities.includes(task.complexity)) reasons.push('complexity');
  if (profile.id !== 'complex-critical' && task.uncertainty !== 'resolved') {
    reasons.push('uncertainty');
  }
  if (
    profile.id === 'complex-critical' &&
    !independentReadOnlyReview &&
    !ladderRetry(profile, task) &&
    task.impactRisk !== 'high' &&
    task.complexity !== 'complex' &&
    task.uncertainty !== 'uncertain'
  ) {
    reasons.push('critical-signal');
  }
  if (!profile.roles.includes(task.role)) reasons.push('role');
  if (!rolesForKind(task.kind).includes(task.role)) reasons.push('kind-role');
  if (!toolsWithin(task.allowedTools, profile.allowedTools)) reasons.push('tools');
  const factKeys = new Set(task.facts.map(({ key }) => key));
  if (requiredFactsFor(profile, task.kind).some((key) => !factKeys.has(key))) {
    reasons.push('required-facts');
  }
  if (task.childValue === 'none') reasons.push('child-value');
  if (task.independent !== true) reasons.push('independence');
  if (!Array.isArray(task.knownGaps) || task.knownGaps.length > 0) reasons.push('known-gaps');

  // The xhigh explorer is the extraction role and reaches bounded-standard only as the bound one-step
  // retry of an extraction.
  const xhighExtraction = profile.id === 'bounded-extraction' || ladderRetry(profile, task);
  if (task.role === 'knu_explorer_xhigh' && !xhighExtraction) reasons.push('effort-tier');
  if (writing || task.writeOwner !== null) reasons.push('read-only');
  return reasons;
}

// The envelope conditions of a child task (envelopeReasons): the action each intake intent authorizes, the
// recommended paths, the intents and paths that are not child-ready and the intents that authorize a review.
// Exported so the refusal guidance names these values from here (KNU-CFG 14③ goal 7).
export const CLAUDE_ENVELOPE_ADMISSION = deepFreeze({
  actionForIntent: {
    answer: 'answer',
    analyze: 'produce-analysis',
    plan: 'produce-plan',
    implement: 'mutate',
    review: 'produce-analysis',
    debug: 'mutate',
    unknown: 'inspect',
  },
  recommendedPaths: ['direct', 'sequential', 'clarify', 'oq-handoff', 'bounded-lanes'],
  notChildReadyIntents: ['unknown', 'answer'],
  notChildReadyPaths: ['clarify', 'oq-handoff', 'direct'],
  reviewIntents: ['review', 'implement', 'debug'],
  risks: ['low', 'medium', 'high'],
});

function envelopeReasons(envelope, task) {
  const reasons = [];
  const admission = CLAUDE_ENVELOPE_ADMISSION;
  if (
    !Object.hasOwn(admission.actionForIntent, envelope.intent) ||
    envelope.authorizedAction !== admission.actionForIntent[envelope.intent] ||
    !admission.recommendedPaths.includes(envelope.recommendedPath)
  ) {
    reasons.push('invalid-intake');
  }
  if (
    admission.notChildReadyIntents.includes(envelope.intent) ||
    admission.notChildReadyPaths.includes(envelope.recommendedPath)
  ) {
    reasons.push('intake-not-child-ready');
  }
  if (task.kind === 'review' && !admission.reviewIntents.includes(envelope.intent)) {
    reasons.push('review-not-authorized');
  }
  // A read delegation and a reviewer are registered on their declared risk and the request risk is recorded
  // beside it (claudeRequestRisk) instead of refusing the task. A task with a write scope keeps the intake risk,
  // and an envelope risk outside the ranks is refused for every task (DA-025, DA-027).
  if (
    !Object.hasOwn(RISK_RANK, envelope.risk) ||
    (!declaredRiskTask(task) && RISK_RANK[task.impactRisk] < RISK_RANK[envelope.risk])
  ) {
    reasons.push('risk-downgrade');
  }
  return reasons;
}

const RISK_RANK = deepFreeze(
  Object.fromEntries(CLAUDE_ENVELOPE_ADMISSION.risks.map((risk, rank) => [risk, rank])),
);
const READ_DELEGATION_ROLES = new Set(['knu_explorer', 'knu_explorer_xhigh', 'knu_researcher']);
// A task with no write scope that is an explorer or researcher extract or read task, or a reviewer review.
function declaredRiskTask(task) {
  return (
    Array.isArray(task.writeScope) &&
    task.writeScope.length === 0 &&
    ((READ_DELEGATION_ROLES.has(task.role) && ['extract', 'read'].includes(task.kind)) ||
      (task.role === 'knu_reviewer' && task.kind === 'review'))
  );
}

// The request risk recorded beside the declared one for every registered task (DA-025): intake is the
// envelope risk the request words gave, declared the task impactRisk, belowIntake whether it is lower.
export function claudeRequestRisk({ envelopeRisk, impactRisk }) {
  return {
    intake: envelopeRisk,
    declared: impactRisk,
    belowIntake: RISK_RANK[impactRisk] < RISK_RANK[envelopeRisk],
  };
}

// The kind-role table and the required facts, read by the refusal guidance (KNU-CFG 14③ goal 7).
export function claudeRolesForKind(kind) {
  return rolesForKind(kind);
}
export function claudeRequiredFacts(profileId, kind) {
  const profile = PROFILE_BY_ID.get(profileId);
  return profile ? requiredFactsFor(profile, kind) : [];
}

function rolesForKind(kind) {
  return (
    {
      extract: ['knu_explorer', 'knu_explorer_xhigh', 'knu_researcher'],
      read: ['knu_explorer', 'knu_researcher'],
      review: ['knu_reviewer'],
    }[kind] ?? []
  );
}

function requiredFactsFor(profile, kind) {
  if (kind === 'extract') {
    return [
      'source-bound',
      'fixed-input',
      'single-step',
      'output-schema',
      'acceptance',
      'independent-check',
    ];
  }
  const required = [...profile.requiredFacts];
  if (kind === 'review') required.push('fresh-context');
  return required;
}

function validateBinding(binding) {
  exact(binding, BINDING_FIELDS);
  digest(binding.bindingDigest);
  const { bindingDigest, ...data } = binding;
  require(hash(data) === bindingDigest);
  require(binding.policyRevision === POLICY_REVISION && binding.schemaVersion === 1);
  digest(binding.envelopeDigest);
  require(PROFILE_BY_ID.get(binding.profileId)?.modelAlias === binding.requestedModelAlias);
  require(binding.requestedModelSource === `profile:${binding.profileId}`);
  require(binding.selectedBy === 'lead');
  reference(binding.selectionBasisRef);
  identifier(binding.requestId);
  require(text(binding.requestSummary));
  identifier(binding.taskId);
  require(Object.hasOwn(ROLE_TOOLS, binding.role));
  exactStringArray(binding.allowedTools);
  require(equalArrays(binding.allowedTools, ROLE_TOOLS[binding.role]));
  safePaths(binding.readScope, true);
  safePaths(binding.writeScope, false);
  require(
    binding.writeOwner === null ||
      (typeof binding.writeOwner === 'string' && ID.test(binding.writeOwner)),
  );
  require(text(binding.childValue));
  require(typeof binding.independent === 'boolean');
  exactStringArray(binding.knownGaps);
  require(
    hash({
      role: binding.role,
      allowedTools: binding.allowedTools,
      readScope: binding.readScope,
      writeScope: binding.writeScope,
      writeOwner: binding.writeOwner,
    }) === binding.scopeDigest,
  );
  require(Array.isArray(binding.taskFacts) && binding.taskFacts.length > 0);
  for (const fact of binding.taskFacts) {
    exact(fact, FACT_FIELDS);
    require(typeof fact.key === 'string' && ID.test(fact.key));
    reference(fact.sourceRef);
    require(fact.confidence === 'high');
  }
  if (binding.recovery !== null) validateRecovery(binding.recovery);
  digest(binding.sourceDigest);
  digest(binding.configDigest);
  digest(binding.scopeDigest);
  validInterval(binding.issuedAt, binding.expiresAt);
  const profile = PROFILE_BY_ID.get(binding.profileId);
  require(
    envelopeReasons(
      {
        intent: binding.envelopeIntent,
        authorizedAction: binding.envelopeAction,
        risk: binding.envelopeRisk,
        recommendedPath: binding.envelopePath,
      },
      {
        kind: binding.taskKind,
        impactRisk: binding.impactRisk,
        role: binding.role,
        writeScope: binding.writeScope,
      },
    ).length === 0,
  );
  require(
    eligibilityReasons(profile, {
      kind: binding.taskKind,
      impactRisk: binding.impactRisk,
      complexity: binding.complexity,
      uncertainty: binding.uncertainty,
      role: binding.role,
      allowedTools: binding.allowedTools,
      readScope: binding.readScope,
      writeScope: binding.writeScope,
      writeOwner: binding.writeOwner,
      childValue: binding.childValue,
      independent: binding.independent,
      knownGaps: binding.knownGaps,
      facts: binding.taskFacts,
      ...(binding.recovery === null ? {} : { recovery: binding.recovery }),
    }).length === 0,
  );
}

function validateDescriptor(descriptor) {
  exact(descriptor, DESCRIPTOR_FIELDS);
  exact(descriptor.requestedModel, ['alias', 'source']);
  require(descriptor.schemaVersion === 1);
  identifier(descriptor.taskId);
  require(Object.hasOwn(ROLE_TOOLS, descriptor.role));
  exactStringArray(descriptor.allowedTools);
  require(equalArrays(descriptor.allowedTools, ROLE_TOOLS[descriptor.role]));
  require(
    descriptor.writeOwner === null ||
      (typeof descriptor.writeOwner === 'string' && ID.test(descriptor.writeOwner)),
  );
  const profile = PROFILES.find(({ modelAlias }) => modelAlias === descriptor.requestedModel.alias);
  require(profile && descriptor.requestedModel.source === `profile:${profile.id}`);
  require(descriptor.host === 'claude-code' && descriptor.transport === 'native-subagent');
  require(descriptor.dispatchAllowed === false && descriptor.applied === false);
  require(descriptor.runtimeQualification === 'not-run');
  digest(descriptor.bindingDigest);
  require(modelIdentityMatches(descriptor.requestedModel.alias, descriptor.expectedResolvedModel));
  reference(descriptor.evidenceRef);
}

function validateWriterInventory(inventory) {
  exact(inventory, ['status', 'evidenceRef', 'active']);
  checked(inventory.status === 'current-turn', 'writer-state-unknown');
  reference(inventory.evidenceRef);
  require(Array.isArray(inventory.active));
  for (const writer of inventory.active) {
    exact(writer, ['owner', 'writeScope']);
    identifier(writer.owner);
    safePaths(writer.writeScope, true);
  }
}

function pathsOverlap(left, right) {
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

function checked(condition, reason) {
  if (!condition)
    throw Object.assign(new TypeError('Claude policy refusal.'), { policyReason: reason });
}

function policyReason(error) {
  return error?.policyReason ?? 'invalid-input';
}

function assertEnvelope(envelope) {
  const result = validateTaskEnvelope(envelope);
  require(result.valid);
}

function exact(value, fields, optional = []) {
  require(value && Object.getPrototypeOf(value) === Object.prototype);
  require(fields.every((field) => Object.hasOwn(value, field)));
  require(Reflect.ownKeys(value).every((key) => fields.includes(key) || optional.includes(key)));
}

function exactStringArray(value) {
  require(Array.isArray(value) && new Set(value).size === value.length);
  require(value.every((item) => text(item)));
}

function safePaths(value, nonEmpty) {
  exactStringArray(value);
  if (nonEmpty) require(value.length > 0);
  require(
    value.every(
      (item) =>
        // The same rule as native-session safePath (NFC; segments of letters, marks, digits, . _ - ( ) [ ]).
        item === item.normalize('NFC') &&
        !item.startsWith('/') &&
        !item.endsWith('/') &&
        item
          .split('/')
          .every((segment) => /^(?!\.{1,2}$)[\p{L}\p{M}\p{N}._()[\]-]+$/u.test(segment)),
    ),
  );
}

function toolsWithin(actual, allowed) {
  return Array.isArray(actual) && actual.every((tool) => allowed.includes(tool));
}

function equalArrays(a, b) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

function validInterval(start, end) {
  const startMs = timestamp(start);
  const endMs = timestamp(end);
  require(startMs < endMs);
  require(endMs - startMs <= 30 * 60 * 1000);
}

function within(value, start, end) {
  const time = timestamp(value);
  return time >= timestamp(start) && time <= timestamp(end);
}

function timestamp(value) {
  require(typeof value === 'string' && ISO_UTC.test(value));
  const time = Date.parse(value);
  require(Number.isFinite(time) && new Date(time).toISOString() === value);
  return time;
}

function identifier(value) {
  require(typeof value === 'string' && ID.test(value));
}

function digest(value) {
  require(typeof value === 'string' && DIGEST.test(value));
}

function reference(value) {
  require(
    typeof value === 'string' &&
      SAFE_REF.test(value) &&
      !value.includes('//') &&
      value.split('/').every((segment) => segment !== '.' && segment !== '..'),
  );
}

function modelIdentityMatches(alias, identity) {
  return (
    typeof identity === 'string' &&
    EXACT_MODEL_ID.test(identity) &&
    identity.startsWith(`claude-${alias}-`)
  );
}

function text(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 300;
}

function require(condition) {
  if (!condition) throw new TypeError('Claude subagent policy input is invalid.');
}

function hash(value) {
  return `sha256:${createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex')}`;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    );
  }
  return value;
}

function deepFreeze(value) {
  for (const child of Object.values(value ?? {})) {
    if (child && typeof child === 'object' && !Object.isFrozen(child)) deepFreeze(child);
  }
  return Object.freeze(value);
}
