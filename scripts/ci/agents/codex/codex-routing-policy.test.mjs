import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  createSemanticEvidenceId,
  createSemanticFactId,
  createSemanticSourceId,
  selectAgentRoute,
  normalizeModelRequest,
} from '../../../agents/codex/routing-policy.mjs';
import * as routingPolicy from '../../../agents/codex/routing-policy.mjs';
import { ALLOWED_CHILD_MODELS, getModelProfile } from '../../../agents/codex/model-profiles.mjs';

const UNLISTED_MODEL = 'gpt-x-unlisted';

const TASK_KINDS = [
  'lookup',
  'analysis',
  'implementation',
  'debugging',
  'test',
  'research',
  'verification',
  'architecture',
  'review',
];

test('optional model advice keeps the semantic tier and admits a candidate role only with quality evidence', () => {
  for (const [taskKind, model, cohort, profileId, role] of [
    ['lookup', 'gpt-6.2-sol', 'bounded-read-only', 'standard-read', 'knu_explorer'],
    ['research', 'gpt-6.2-sol', 'bounded-read-only', 'standard-read', 'knu_researcher'],
  ]) {
    const input = routeInput({ taskKind, impactRisk: 'low', predicateIds: mediumPredicateIds() });
    const legacy = selectAgentRoute(input);
    input.modelRequest = {
      profileId,
      purpose: 'pilot',
      verificationFacts: modelVerification(input.pass2Evidence, cohort),
    };
    const result = selectAgentRoute(input);
    assert.equal(legacy.modelRecommendation, undefined);
    assert.equal(result.tier, legacy.tier);
    assert.equal(legacy.role, `${role}_medium`);
    assert.equal(result.role, role);
    assert.equal(result.effort, 'high');
    assert.equal(result.modelRecommendation.recommendedModel, model);
    assert.equal(result.modelRecommendation.status, 'candidate');
    assert.equal(result.modelRecommendation.applied, false);
  }
});

// A refused request keeps the route's assignment model: the 6.2 Sol reviewer for the QA kinds (DA-026), Astra otherwise.
test('model advice keeps the assignment model for risk, QA, uncertainty and missing boundedness', () => {
  const cases = [
    { taskKind: 'architecture' },
    { taskKind: 'review' },
    { taskKind: 'verification' },
    { impactRisk: 'high' },
    { predicateIds: ['M-01'] },
    ...[
      'BE-01-concurrency-transaction',
      'BE-02-migration-backfill',
      'BE-06-auth-session',
      'FE-06-auth-browser-trust',
      'X-01',
    ].map((predicate) => ({ predicateIds: [...mediumPredicateIds(), predicate] })),
  ];
  for (const patch of cases) {
    const input = routeInput({
      taskKind: 'lookup',
      impactRisk: 'low',
      predicateIds: mediumPredicateIds(),
      ...patch,
    });
    input.modelRequest = {
      profileId: 'standard-read',
      purpose: 'pilot',
      verificationFacts: modelVerification(input.pass2Evidence),
    };
    const qa = ['architecture', 'review', 'verification'].includes(patch.taskKind);
    assert.equal(
      selectAgentRoute(input).modelRecommendation.recommendedModel,
      qa ? 'gpt-6.2-sol' : 'gpt-6-astra',
      JSON.stringify(patch),
    );
  }
  for (const mutate of [
    (input) => {
      input.pass2Evidence.gaps.push('unknown root cause');
    },
    (input) => {
      input.pass2Evidence.confidence = 'medium';
    },
    (input) => {
      input.modelRequest.verificationFacts.acceptance = 'fact-absent';
    },
  ]) {
    const input = routeInput({
      taskKind: 'lookup',
      impactRisk: 'low',
      predicateIds: mediumPredicateIds(),
    });
    input.modelRequest = {
      profileId: 'standard-read',
      purpose: 'pilot',
      verificationFacts: modelVerification(input.pass2Evidence),
    };
    mutate(input);
    assert.equal(selectAgentRoute(input).modelRecommendation.status, 'baseline');
  }
});

// A lane without an explicit request: the Parent names which Pass 2 facts verify which key; the function picks the
// candidate profile the route admits (routing table rows 1-5) or returns nothing, which keeps the assignment (Astra for reads).
test('a lane without a model request gets the candidate its Pass 2 result admits and nothing otherwise', () => {
  const READ_KEYS = ['acceptance', 'independentCheck'];
  const EXTRACT_KEYS = [
    'acceptance',
    'fixedInput',
    'outputSchema',
    'singleStep',
    'independentCheck',
  ];
  const facts = (input, keys) =>
    Object.fromEntries(keys.map((key) => [key, input.pass2Evidence.facts[0].factId]));
  for (const [taskKind, impactRisk, predicateIds, keys, profileId, model, role] of [
    [
      'lookup',
      'low',
      mediumPredicateIds(),
      EXTRACT_KEYS,
      'extract',
      'gpt-6-luna',
      'knu_explorer_xhigh',
    ],
    [
      'lookup',
      'low',
      mediumPredicateIds(),
      READ_KEYS,
      'standard-read',
      'gpt-6.2-sol',
      'knu_explorer',
    ],
    [
      'research',
      'medium',
      mediumPredicateIds(),
      READ_KEYS,
      'standard-read',
      'gpt-6.2-sol',
      'knu_researcher',
    ],
    [
      'analysis',
      'high',
      mediumPredicateIds(),
      READ_KEYS,
      'elevated-read',
      'gpt-6.2-sol',
      'knu_explorer_xhigh',
    ],
    ['lookup', 'low', ['M-01'], READ_KEYS, 'elevated-read', 'gpt-6.2-sol', 'knu_explorer_xhigh'],
  ]) {
    const input = routeInput({ taskKind, impactRisk, predicateIds });
    const verificationFacts = facts(input, keys);
    const request = routingPolicy.defaultModelRequest(input, verificationFacts);
    const label = `${taskKind}/${impactRisk}/${predicateIds.length}`;
    assert.deepEqual(request, { profileId, purpose: 'routine', verificationFacts }, label);
    const route = selectAgentRoute({ ...input, modelRequest: request });
    assert.equal(route.modelRecommendation.status, 'candidate', label);
    assert.equal(route.modelRecommendation.recommendedModel, model, label);
    assert.equal(route.role, role, label);
  }
  // Extra keys beyond the chosen profile are not carried into its request.
  const read = routeInput({
    taskKind: 'lookup',
    impactRisk: 'medium',
    predicateIds: mediumPredicateIds(),
  });
  assert.deepEqual(
    Object.keys(
      routingPolicy.defaultModelRequest(read, facts(read, [...EXTRACT_KEYS, 'regression']))
        .verificationFacts,
    ),
    READ_KEYS,
  );

  const ineligible = [
    ['no verification facts', (input) => [input, undefined]],
    ['missing key', (input) => [input, { acceptance: input.pass2Evidence.facts[0].factId }]],
    [
      'absent fact',
      (input) => [input, { acceptance: 'fact-absent', independentCheck: 'fact-absent' }],
    ],
    [
      'gap',
      (input) => (input.pass2Evidence.gaps.push('unknown owner'), [input, facts(input, READ_KEYS)]),
    ],
    [
      'medium confidence',
      (input) => ((input.pass2Evidence.confidence = 'medium'), [input, facts(input, READ_KEYS)]),
    ],
    [
      'debugging stays with the Lead',
      (input) => ((input.pass1.taskKind = 'debugging'), [input, facts(input, READ_KEYS)]),
    ],
    [
      'direct shape',
      (input) => ((input.pass1.executionShape = 'direct'), [input, facts(input, READ_KEYS)]),
    ],
  ];
  for (const [label, make] of ineligible) {
    const [input, verificationFacts] = make(
      routeInput({
        taskKind: 'lookup',
        impactRisk: 'medium',
        predicateIds: mediumPredicateIds(),
      }),
    );
    assert.equal(routingPolicy.defaultModelRequest(input, verificationFacts), undefined, label);
  }
  // A domain signal keeps the Astra assignment; an XHigh read alone is the elevated-read candidate above.
  for (const predicate of ['BE-01-concurrency-transaction', 'FE-05-browser-runtime']) {
    const input = routeInput({
      taskKind: 'lookup',
      impactRisk: 'medium',
      predicateIds: [...mediumPredicateIds(), predicate],
    });
    assert.equal(
      routingPolicy.defaultModelRequest(input, facts(input, READ_KEYS)),
      undefined,
      predicate,
    );
  }
  // An explicit request is the Parent's choice; the default never overrides it.
  const explicit = routeInput({
    taskKind: 'lookup',
    impactRisk: 'low',
    predicateIds: mediumPredicateIds(),
  });
  explicit.modelRequest = {
    profileId: 'standard-read',
    purpose: 'routine',
    verificationFacts: facts(explicit, READ_KEYS),
  };
  assert.throws(() => routingPolicy.defaultModelRequest(explicit, facts(explicit, READ_KEYS)), {
    name: 'TypeError',
    message: /explicit model request/u,
  });
});

test('model request is strict and cannot create children for deterministic work', () => {
  for (const [model, cohort] of [
    [UNLISTED_MODEL, 'bounded-read-only'],
    [UNLISTED_MODEL, 'bounded-extraction'],
  ]) {
    const keys =
      cohort === 'bounded-read-only'
        ? ['acceptance', 'independentCheck']
        : ['acceptance', 'fixedInput', 'outputSchema', 'singleStep', 'independentCheck'];
    assert.throws(
      () =>
        normalizeModelRequest({
          model,
          cohort,
          purpose: 'pilot',
          verificationFacts: Object.fromEntries(keys.map((k) => [k, 'fact-original'])),
        }),
      TypeError,
    );
  }
  const input = routeInput({ predicateIds: mediumPredicateIds() });
  const request = {
    profileId: 'standard-read',
    purpose: 'pilot',
    verificationFacts: modelVerification(input.pass2Evidence),
  };
  for (const patch of [
    { model: 'unknown-model' },
    // Raw models are never request input, whether or not the allowlist holds them.
    ...[UNLISTED_MODEL, ...ALLOWED_CHILD_MODELS].map((model) => ({ model })),
    { profileId: 'unknown-profile' },
    { cohort: 'bounded-read-only' },
    { pilot: true },
    { purpose: 'adopt' },
    { verificationFacts: {} },
  ]) {
    assert.throws(
      () => selectAgentRoute({ ...input, modelRequest: { ...request, ...patch } }),
      TypeError,
    );
  }
  const direct = selectAgentRoute({
    ...input,
    modelRequest: request,
    pass1: { ...input.pass1, executionShape: 'direct' },
  });
  assert.equal(direct.spawn, false);
});

test('keeps direct and missing-Pass-2 work child-free without claiming parent effort', () => {
  const direct = selectAgentRoute({
    pass1: pass1({ taskKind: 'lookup', executionShape: 'direct' }),
  });
  const missingPass2 = selectAgentRoute({ pass1: pass1() });

  assert.deepEqual(direct, {
    spawn: false,
    role: null,
    effort: null,
    execution: 'direct',
    reason: 'Pass 1 selected a direct path; repository child routing is not applied.',
    gaps: [],
  });
  assert.equal(missingPass2.spawn, false);
  assert.equal(missingPass2.execution, 'single-sequential');
  assert.equal(missingPass2.effort, null);
  assert.match(missingPass2.gaps.join(' '), /pass2-semantic-evidence-required/u);
  assert.equal('parentEffort' in missingPass2, false);
});

// Implementation is the Parent's own work (D-OSS-35): implementation, debugging and test never route to a child.
test('executor retirement: implementation, debugging and test stay with the Lead', () => {
  for (const taskKind of ['implementation', 'debugging', 'test']) {
    const route = selectAgentRoute(routeInput({ taskKind, predicateIds: mediumPredicateIds() }));
    assert.equal(route.spawn, false, taskKind);
    assert.equal(route.role, null, taskKind);
    assert.equal(route.effort, null, taskKind);
    assert.equal(route.execution, 'single-sequential', taskKind);
    assert.deepEqual(route.gaps, ['lead-task-kind'], taskKind);
    assert.match(route.reason, /Lead/u, taskKind);
    assert.equal(
      selectAgentRoute({ pass1: pass1({ taskKind, executionShape: 'direct' }) }).execution,
      'direct',
    );
    assert.equal(
      selectAgentRoute({ pass1: pass1({ taskKind, executionShape: 'leader-sequential' }) })
        .execution,
      'single-sequential',
    );
  }
  for (const [taskKind, role] of [
    ['lookup', 'knu_explorer_medium'],
    ['research', 'knu_researcher_medium'],
    ['review', 'knu_reviewer'],
  ]) {
    const route = selectAgentRoute(
      routeInput({ taskKind, impactRisk: 'low', predicateIds: mediumPredicateIds() }),
    );
    assert.equal(route.spawn, true, taskKind);
    assert.equal(route.role, role, taskKind);
  }
});

test('derives Medium only from complete positive boundedness evidence', () => {
  const result = selectAgentRoute(routeInput({ predicateIds: mediumPredicateIds() }));

  assert.equal(result.spawn, true);
  assert.equal(result.role, 'knu_explorer_medium');
  assert.equal(result.tier, 'medium');
  assert.equal(result.effort, 'medium');
  assert.equal(result.assessment.mediumEligibility, true);
  assert.equal(result.assessment.reasoningComplexity, 'bounded');
  assert.deepEqual(result.assessment.xhighSignals, []);

  const incomplete = selectAgentRoute(
    routeInput({ predicateIds: mediumPredicateIds().slice(0, -1) }),
  );
  assert.equal(incomplete.tier, 'high');
  assert.equal(incomplete.assessment.mediumEligibility, false);
  assert.equal(incomplete.assessment.reasoningComplexity, 'substantial');
});

test('selects XHigh from semantic concurrency evidence regardless of task label or impact risk', () => {
  for (const taskKind of ['lookup', 'analysis', 'research', 'verification', 'review']) {
    const result = selectAgentRoute(
      routeInput({
        taskKind,
        impactRisk: 'low',
        predicateIds: ['X-02', 'BE-01-concurrency-transaction'],
      }),
    );

    assert.equal(result.tier, 'xhigh', taskKind);
    assert.equal(result.assessment.reasoningComplexity, 'deep', taskKind);
    assert.equal(result.assessment.xhighSignals.includes('X-02'), true, taskKind);
  }

  const lexicalOnly = selectAgentRoute(
    routeInput({
      impactRisk: 'high',
      predicateIds: ['FE-05-browser-runtime'],
      statement: 'The request text mentions transaction migration critical xhigh.',
    }),
  );
  assert.equal(lexicalOnly.tier, 'high');
  assert.deepEqual(lexicalOnly.assessment.xhighSignals, []);
});

test('covers migration, lifecycle, auth, persisted contract, CI control-plane, and privacy XHigh signals', () => {
  const cases = [
    ['analysis', 'BE-02-migration-backfill'],
    ['lookup', 'BE-03-multi-lifecycle'],
    ['research', 'BE-06-auth-session'],
    ['architecture', 'BE-04-contract-persistence'],
    ['verification', 'INF-01-ci-control-plane'],
    ['review', 'SEC-02-sensitive-lifecycle'],
  ];

  for (const [taskKind, predicateId] of cases) {
    const result = selectAgentRoute(routeInput({ taskKind, predicateIds: [predicateId] }));
    assert.equal(result.tier, 'xhigh', `${taskKind}:${predicateId}`);
    assert.equal(result.assessment.xhighSignals.includes(predicateId), true, predicateId);
  }

  const broadVerificationOnly = selectAgentRoute(
    routeInput({
      claims: [claimSpec('INF-07-ci-performance', 'broad-verification')],
    }),
  );
  assert.equal(broadVerificationOnly.tier, 'high');
  assert.equal(broadVerificationOnly.assessment.deepComposite, false);
});

test('the same Pass 1 request can resolve to Medium, High, or XHigh from current evidence', () => {
  const common = { taskKind: 'analysis', impactRisk: 'medium' };
  const medium = selectAgentRoute(routeInput({ ...common, predicateIds: mediumPredicateIds() }));
  const high = selectAgentRoute(
    routeInput({ ...common, predicateIds: ['FE-08-performance-causal'] }),
  );
  const xhigh = selectAgentRoute(
    routeInput({ ...common, predicateIds: ['X-07', 'BE-01-concurrency-transaction'] }),
  );

  assert.deepEqual([medium.tier, high.tier, xhigh.tier], ['medium', 'high', 'xhigh']);
  assert.deepEqual([medium.effort, high.effort, xhigh.effort], ['medium', 'high', 'xhigh']);
  assert.deepEqual(
    [medium.impactRisk, high.impactRisk, xhigh.impactRisk],
    ['medium', 'medium', 'medium'],
  );
});

test('derives DeepComposite from unique fact/category assignments with a structural category', () => {
  const result = selectAgentRoute(
    routeInput({
      claims: [
        claimSpec('FE-01-public-contract-crossing', 'cross-owner'),
        claimSpec('SEC-05-disclosure', 'public-contract'),
        claimSpec('INF-05-environment-parity', 'external-provider/release'),
      ],
    }),
  );

  assert.equal(result.tier, 'xhigh');
  assert.equal(result.assessment.deepComposite, true);
  assert.deepEqual(result.assessment.compositeCategories, [
    'cross-owner',
    'external-provider/release',
    'public-contract',
  ]);
});

test('rejects duplicate-fact category amplification and stale or orphan evidence', () => {
  const duplicated = routeInput({
    claims: [
      claimSpec('FE-01-public-contract-crossing', 'cross-owner', 'shared'),
      claimSpec('SEC-05-disclosure', 'public-contract', 'shared'),
      claimSpec('INF-05-environment-parity', 'external-provider/release', 'shared'),
    ],
  });
  const duplicateResult = selectAgentRoute(duplicated);
  assert.equal(duplicateResult.spawn, false);
  assert.match(duplicateResult.gaps.join(' '), /duplicate-fact-composite-category/u);

  const stale = routeInput({ predicateIds: ['X-02'] });
  stale.contextPack.sources[0].freshness = '2026-01-01T00:00:00.000Z';
  const staleResult = selectAgentRoute(stale);
  assert.equal(staleResult.spawn, false);
  assert.match(staleResult.gaps.join(' '), /stale-source/u);

  const orphan = routeInput({ predicateIds: ['X-02'] });
  orphan.pass2Evidence.predicateClaims[0].factIds = ['fact-does-not-exist'];
  orphan.pass2Evidence.predicateClaims[0].evidenceId = createSemanticEvidenceId(
    orphan.pass2Evidence.predicateClaims[0],
  );
  const orphanResult = selectAgentRoute(orphan);
  assert.equal(orphanResult.spawn, false);
  assert.match(orphanResult.gaps.join(' '), /orphan-fact/u);
});

test('rejects malformed stable IDs, semantic mismatches, and caller-supplied conclusions', () => {
  const malformed = routeInput({ predicateIds: ['X-02'] });
  malformed.pass2Evidence.facts[0].factId = 'fact-caller-invented';
  const malformedResult = selectAgentRoute(malformed);
  assert.equal(malformedResult.spawn, false);
  assert.match(malformedResult.gaps.join(' '), /malformed-fact-id/u);

  const mismatch = routeInput({ predicateIds: ['X-02'] });
  mismatch.pass2Evidence.predicateClaims[0].semanticMatch.matches = false;
  const mismatchResult = selectAgentRoute(mismatch);
  assert.equal(mismatchResult.spawn, false);
  assert.match(mismatchResult.gaps.join(' '), /semantic-mismatch/u);

  const injected = routeInput({ predicateIds: ['X-02'] });
  injected.pass2Evidence.mediumEligibility = true;
  assert.throws(() => selectAgentRoute(injected), /Unsupported Pass 2 evidence field/u);
});

test('maps semantic task kinds to project roles without treating the role as runtime proof', () => {
  const expected = {
    lookup: 'knu_explorer',
    analysis: 'knu_explorer',
    implementation: null,
    debugging: null,
    test: null,
    research: 'knu_researcher',
    verification: 'knu_reviewer',
    architecture: 'knu_reviewer',
    review: 'knu_reviewer',
  };

  for (const taskKind of TASK_KINDS) {
    const result = selectAgentRoute(
      routeInput({ taskKind, predicateIds: ['FE-05-browser-runtime'] }),
    );
    assert.equal(result.role, expected[taskKind], taskKind);
    // Implementation, debugging and test stay with the Lead, so they take no role and no effort.
    if (expected[taskKind] === null) assert.equal(result.effort, null, taskKind);
    else assert.equal(['medium', 'high', 'xhigh'].includes(result.effort), true);
  }
});

test('keeps impact risk separate and rejects legacy critical/role-availability shortcuts', () => {
  const lowRisk = selectAgentRoute(
    routeInput({ impactRisk: 'low', predicateIds: mediumPredicateIds() }),
  );
  const highRisk = selectAgentRoute(
    routeInput({ impactRisk: 'high', predicateIds: mediumPredicateIds() }),
  );

  // Impact never changes the semantic tier; it selects the variant (a high-impact read is the xhigh explorer).
  assert.equal(lowRisk.tier, 'medium');
  assert.equal(highRisk.tier, 'medium');
  assert.equal(lowRisk.role, 'knu_explorer_medium');
  assert.equal(highRisk.role, 'knu_explorer_xhigh');
  assert.notEqual(lowRisk.impactRisk, highRisk.impactRisk);
  const architecture = selectAgentRoute(
    routeInput({ taskKind: 'architecture', predicateIds: ['FE-05-browser-runtime'] }),
  );
  assert.equal(architecture.tier, 'high');
  assert.equal(architecture.effort, 'xhigh');
  assert.throws(
    () => selectAgentRoute({ pass1: pass1({ impactRisk: 'critical' }) }),
    /Unsupported impact risk/u,
  );
  assert.throws(
    () => selectAgentRoute({ ...routeInput(), roleRoutingAvailable: true }),
    /Unsupported routing input field/u,
  );
  assert.throws(
    () => selectAgentRoute({ ...routeInput(), fileCount: 3, loc: 40 }),
    /Unsupported routing input field/u,
  );
});

function routeInput({
  taskKind = 'analysis',
  impactRisk = 'medium',
  predicateIds,
  claims,
  statement = 'Current repository evidence supports the bounded semantic predicate.',
} = {}) {
  const source = {
    path: 'apps/api/src/user/auth/auth.service.ts',
    kind: 'changed-file',
    freshness: 'current-working-tree',
    verifiedAt: null,
    conflictStatus: 'none',
    authorityLevel: 'repository-evidence',
  };
  const inspectedSource = {
    path: source.path,
    locator: 'AuthService',
    kind: source.kind,
    observedAt: source.freshness,
    contentDigest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  };
  inspectedSource.sourceId = createSemanticSourceId(inspectedSource);

  const claimInputs =
    claims ?? (predicateIds ?? ['FE-05-browser-runtime']).map((id) => claimSpec(id));
  const factsByKey = new Map();
  for (const { factKey = 'default' } of claimInputs) {
    if (!factsByKey.has(factKey)) {
      const factStatement = `${statement} (${factKey})`;
      factsByKey.set(factKey, {
        statement: factStatement,
        sourceIds: [inspectedSource.sourceId],
        confidence: 'high',
      });
    }
  }
  const facts = [...factsByKey.values()].map((fact) => ({
    ...fact,
    factId: createSemanticFactId(fact),
  }));
  const factIdByKey = new Map(
    [...factsByKey.keys()].map((key, index) => [key, facts[index].factId]),
  );
  const predicateClaims = claimInputs.map(({ predicateId, category, factKey = 'default' }) => {
    const claim = {
      predicateId,
      outcome: 'confirmed',
      factIds: [factIdByKey.get(factKey)],
      semanticMatch: {
        matches: true,
        rationale: `The current source supports ${predicateId}.`,
      },
      compositeCategory: category ?? null,
    };
    return { ...claim, evidenceId: createSemanticEvidenceId(claim) };
  });

  return {
    pass1: pass1({ taskKind, impactRisk }),
    contextPack: { sources: [source] },
    pass2Evidence: {
      sources: [inspectedSource],
      facts,
      predicateClaims,
      inferences: [],
      gaps: [],
      confidence: 'high',
    },
  };
}

function pass1({
  taskKind = 'analysis',
  executionShape = 'bounded-child',
  impactRisk = 'medium',
} = {}) {
  return {
    taskKind,
    executionShape,
    impactRisk,
    candidateRole: null,
    requiredEvidence: ['repo', 'test'],
    confidence: 'high',
  };
}

function claimSpec(predicateId, category = null, factKey = predicateId) {
  return { predicateId, category, factKey };
}

function mediumPredicateIds() {
  return Array.from({ length: 15 }, (_, index) => `M-${String(index + 1).padStart(2, '0')}`);
}

test('routes carry no transitional runtime placeholder', () => {
  // The project hook and completion check replace the leader-reported runtime confirmation this field deferred to.
  const result = selectAgentRoute(routeInput({ predicateIds: mediumPredicateIds() }));
  assert.equal(result.spawn, true);
  assert.equal('runtimeApplication' in result, false, 'runtimeApplication placeholder');
  assert.equal(
    result.gaps.includes('runtime-role-evidence-deferred'),
    false,
    'runtime evidence gap',
  );
});

function modelVerification(evidence) {
  const id = evidence.facts[0].factId;
  return { acceptance: id, independentCheck: id };
}

test('Luna extraction requires low-impact finite semantic work and never replaces shell or QA', () => {
  const make = (patch = {}) => {
    const input = routeInput({
      taskKind: 'lookup',
      impactRisk: 'low',
      predicateIds: mediumPredicateIds(),
      ...patch,
    });
    const ids = input.pass2Evidence.facts.map(({ factId }) => factId);
    input.modelRequest = {
      profileId: 'extract',
      purpose: 'routine',
      verificationFacts: Object.fromEntries(
        ['acceptance', 'fixedInput', 'outputSchema', 'singleStep', 'independentCheck'].map(
          (key, i) => [key, ids[i]],
        ),
      ),
    };
    return input;
  };
  const result = selectAgentRoute(make());
  assert.equal(result.modelRecommendation.recommendedModel, 'gpt-6-luna');
  assert.equal(result.role, 'knu_explorer_xhigh');
  assert.equal(result.tier, 'medium');
  assert.equal(result.effort, 'xhigh');
  assert.equal(result.modelRecommendation.profileBinding.resolvedEffort, 'xhigh');
  // A non-admitted request records the model of the route's assignment profile: Astra for reads, the 6.2 Sol
  // reviewer for review kinds (DA-026).
  for (const [patch, model] of [
    [{ impactRisk: 'medium' }, 'gpt-6-astra'],
    [{ impactRisk: 'high' }, 'gpt-6-astra'],
    [{ taskKind: 'research' }, 'gpt-6-astra'],
    ...['review', 'verification', 'architecture'].map((taskKind) => [{ taskKind }, 'gpt-6.2-sol']),
  ]) {
    const route = selectAgentRoute(make(patch));
    assert.equal(route.modelRecommendation.recommendedModel, model, JSON.stringify(patch));
    assert.equal(getModelProfile(route.profileId).model, model, JSON.stringify(patch));
  }
  for (const key of [
    'acceptance',
    'fixedInput',
    'outputSchema',
    'singleStep',
    'independentCheck',
  ]) {
    const missing = make();
    delete missing.modelRequest.verificationFacts[key];
    assert.throws(() => selectAgentRoute(missing), TypeError);
    const unknown = make();
    unknown.modelRequest.verificationFacts[key] = 'missing-fact';
    assert.equal(selectAgentRoute(unknown).modelRecommendation.status, 'baseline');
  }
  const uncertain = make();
  uncertain.pass2Evidence.gaps.push('incomplete input set');
  assert.equal(selectAgentRoute(uncertain).modelRecommendation.status, 'baseline');
  assert.equal(selectAgentRoute({ ...make(), childBenefit: false }).spawn, false);
});

test('researcher and explorer routine requests get the 6.2 Sol read profile like a pilot', () => {
  const input = routeInput({
    taskKind: 'research',
    impactRisk: 'low',
    predicateIds: mediumPredicateIds(),
  });
  input.modelRequest = {
    profileId: 'standard-read',
    purpose: 'routine',
    verificationFacts: modelVerification(input.pass2Evidence),
  };
  assert.equal(selectAgentRoute(input).modelRecommendation.status, 'candidate');
  assert.equal(selectAgentRoute(input).role, 'knu_researcher');
  const explorer = structuredClone(input);
  explorer.pass1.taskKind = 'lookup';
  assert.equal(selectAgentRoute(explorer).modelRecommendation.status, 'candidate');
  assert.equal(selectAgentRoute(explorer).role, 'knu_explorer');
  // Admission conditions still bind a routine request: an incomplete Medium falls back to the Astra assignment.
  const uncertain = structuredClone(input);
  uncertain.pass2Evidence.gaps.push('incomplete input set');
  assert.equal(selectAgentRoute(uncertain).modelRecommendation.status, 'baseline');
  assert.equal(selectAgentRoute(uncertain).profileId, 'astra-fallback');
});

// Effort structure: Pass 2 picks a role variant whose file pins effort, and a profile that names the model.
const HIGH_PREDICATES = mediumPredicateIds().slice(0, -1);
const XHIGH_PREDICATES = ['X-02'];

test('Pass 2 tier, task family and impact select the role variant, its pinned effort and the Astra profile', async () => {
  const { ROLE_EFFORTS } = await import('../../../agents/codex/model-profiles.mjs');
  // [taskKind, impactRisk, predicates, tier, role, profileId]
  for (const [taskKind, impactRisk, predicateIds, tier, role, profileId] of [
    ['lookup', 'low', mediumPredicateIds(), 'medium', 'knu_explorer_medium', 'astra-fallback'],
    ['research', 'medium', HIGH_PREDICATES, 'high', 'knu_researcher', 'astra-fallback'],
    ['analysis', 'low', XHIGH_PREDICATES, 'xhigh', 'knu_explorer_xhigh', 'astra-fallback'],
    ['lookup', 'high', mediumPredicateIds(), 'medium', 'knu_explorer_xhigh', 'astra-fallback'],
    ['analysis', 'high', XHIGH_PREDICATES, 'xhigh', 'knu_explorer_xhigh', 'astra-fallback'],
    ['review', 'low', mediumPredicateIds(), 'medium', 'knu_reviewer', 'review'],
    ['architecture', 'high', XHIGH_PREDICATES, 'xhigh', 'knu_reviewer', 'review'],
  ]) {
    const label = `${taskKind}/${impactRisk}/${tier}`;
    const result = selectAgentRoute(routeInput({ taskKind, impactRisk, predicateIds }));
    assert.equal(result.tier, tier, label);
    assert.equal(result.role, role, label);
    assert.equal(result.effort, ROLE_EFFORTS[role], label);
    assert.equal(result.profileId, profileId, label);
    assert.equal(result.modelRecommendation, undefined, label);
  }
});

test('6.2 Sol profiles admit pilot and routine requests on their own role variants', () => {
  for (const [taskKind, profileId, predicateIds, role] of [
    ['lookup', 'standard-read', mediumPredicateIds(), 'knu_explorer'],
    ['research', 'elevated-read', HIGH_PREDICATES, 'knu_researcher_xhigh'],
    ['analysis', 'elevated-read', XHIGH_PREDICATES, 'knu_explorer_xhigh'],
  ]) {
    const label = `${profileId}/${taskKind}`;
    const input = routeInput({ taskKind, impactRisk: 'low', predicateIds });
    const verificationFacts = modelVerification(input.pass2Evidence);
    for (const purpose of ['pilot', 'routine']) {
      const route = selectAgentRoute({
        ...input,
        modelRequest: { profileId, purpose, verificationFacts },
      });
      assert.equal(route.modelRecommendation.status, 'candidate', `${label}/${purpose}`);
      assert.equal(
        route.modelRecommendation.recommendedModel,
        'gpt-6.2-sol',
        `${label}/${purpose}`,
      );
      assert.equal(route.role, role, `${label}/${purpose}`);
      assert.equal(route.modelRecommendation.role, role, `${label}/${purpose}`);
      assert.equal(route.profileId, profileId, `${label}/${purpose}`);
    }
  }
});

test('elevated pilots keep the bounded quality conditions', () => {
  const pilot = (taskKind, impactRisk, predicateIds, profileId, mutate = () => {}) => {
    const input = routeInput({ taskKind, impactRisk, predicateIds });
    mutate(input);
    return selectAgentRoute({
      ...input,
      modelRequest: {
        profileId,
        purpose: 'pilot',
        verificationFacts: modelVerification(input.pass2Evidence),
      },
    });
  };
  assert.equal(
    pilot('lookup', 'high', mediumPredicateIds(), 'elevated-read').modelRecommendation.status,
    'candidate',
  );
  for (const result of [
    pilot('lookup', 'low', mediumPredicateIds(), 'elevated-read'),
    pilot('lookup', 'low', HIGH_PREDICATES, 'standard-read'),
    pilot('lookup', 'low', ['FE-08-performance-causal'], 'elevated-read'),
    pilot('lookup', 'low', HIGH_PREDICATES, 'elevated-read', (input) => {
      input.pass2Evidence.gaps = ['missing owner'];
    }),
  ])
    assert.equal(result.modelRecommendation.status, 'baseline');
});

test('Luna extraction stays routine on the xhigh explorer and model requests need a candidate profile', () => {
  const input = routeInput({
    taskKind: 'lookup',
    impactRisk: 'low',
    predicateIds: mediumPredicateIds(),
  });
  const id = input.pass2Evidence.facts[0].factId;
  const verificationFacts = {
    acceptance: id,
    fixedInput: id,
    outputSchema: id,
    singleStep: id,
    independentCheck: id,
  };
  const result = selectAgentRoute({
    ...input,
    modelRequest: { profileId: 'extract', purpose: 'routine', verificationFacts },
  });
  assert.equal(result.modelRecommendation.status, 'candidate');
  assert.equal(result.modelRecommendation.recommendedModel, 'gpt-6-luna');
  assert.equal(result.role, 'knu_explorer_xhigh');
  assert.equal(result.effort, 'xhigh');
  assert.equal(result.profileId, 'extract');
  for (const profileId of ['review', 'astra-fallback'])
    assert.throws(
      () => normalizeModelRequest({ profileId, purpose: 'pilot', verificationFacts: {} }),
      { name: 'TypeError', message: 'Model request needs a candidate profile.' },
    );
});

// #608 (KNU-CFG 목표 9, D-KC-15): every numbered predicate ID has one definition row in the effort routing reference,
// and the rows are exactly the ID sets the routing judges.
const EFFORT_ROUTING = resolve(
  import.meta.dirname,
  '../../../../docs/development/agent-workflows/adapters/codex-effort-routing.md',
);
test('the effort routing reference defines exactly the numbered predicate IDs the routing judges (#608)', () => {
  const { MEDIUM_PREDICATES, XHIGH_PREDICATES } = routingPolicy;
  assert.ok(MEDIUM_PREDICATES instanceof Set, 'routing-policy exports MEDIUM_PREDICATES');
  assert.ok(XHIGH_PREDICATES instanceof Set, 'routing-policy exports XHIGH_PREDICATES');
  const rows = readFileSync(EFFORT_ROUTING, 'utf8')
    .split('\n')
    .map((line) => /^\|\s*`?([MX]-\d{2})`?\s*\|(.*)\|\s*$/u.exec(line))
    .filter(Boolean);
  const ids = (prefix) =>
    rows
      .map(([, id]) => id)
      .filter((id) => id.startsWith(prefix))
      .sort();
  assert.deepEqual(ids('M-'), [...MEDIUM_PREDICATES].sort(), 'M table rows');
  assert.deepEqual(ids('X-'), [...XHIGH_PREDICATES].sort(), 'X table rows');
  // Each row gives a meaning and a confirmed criterion.
  for (const [, id, cells] of rows)
    assert.ok(
      cells.split('|').every((cell) => cell.trim()),
      `${id}: meaning and confirmed criterion`,
    );
});
