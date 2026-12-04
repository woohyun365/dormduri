import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import {
  createSemanticFactId,
  createSemanticSourceId,
} from '../../../agents/codex/routing-policy.mjs';
import {
  createReviewDispatch,
  readRegistration,
  registerDispatch,
  registryDirectory,
  runRegistryCommand,
} from '../../../agents/codex/task-registry.mjs';

// Loaded dynamically so a missing module fails each test with its own reason, not the whole file at import.
const delegateSpec = await import('../../../agents/codex/delegate-spec.mjs').catch(() => ({}));

const root = resolve(import.meta.dirname, '../../../..');
const TOKEN = 'n4bspec1';
const SOURCE = 'docs/policies/legal-basis.md';

// A spec the Parent writes by hand: indices instead of ids, `verifies` tags instead of a verificationFacts map.
function spec(patch = {}) {
  const facts = [
    {
      statement: 'The policy names the legal basis owner.',
      sources: [0],
      confidence: 'high',
      verifies: ['acceptance'],
    },
    {
      statement: 'The Parent checks the owner against the policy section.',
      sources: [0],
      confidence: 'high',
      verifies: ['independentCheck'],
    },
    {
      statement: 'The policy section is the only legal basis source.',
      sources: [0],
      confidence: 'high',
    },
  ];
  const claims = Array.from({ length: 15 }, (_, index) => ({
    predicateId: `M-${String(index + 1).padStart(2, '0')}`,
    outcome: 'confirmed',
    facts: [index % 3],
    rationale: 'The inspected policy section supports this boundedness predicate.',
  }));
  const lane = {
    id: 'legal-read',
    domain: 'legal-policy',
    taskKind: 'lookup',
    priority: 'medium',
    impactRisk: 'low',
    objective: 'Find the bounded legal basis owner.',
    question: 'Which policy section names the legal basis owner?',
    allowedEvidence: ['repo'],
    allowedTools: ['repository-read'],
    readScope: ['docs/policies'],
    dependencies: [],
    expectedOutputFields: ['owner', 'evidence'],
    verification: ['Cite the policy section.'],
    benefit: {
      kind: 'latency',
      rationale: 'The read lane has a bounded scope and no result dependency.',
    },
    delivery: {
      snapshot: 'current-source-snapshot',
      evidencePointers: [SOURCE],
      findings: ['The legal basis owner is named in the policy.'],
      failures: [],
    },
    evidence: {
      sources: [{ path: SOURCE, locator: 'legal basis section' }],
      facts,
      claims,
      confidence: 'high',
    },
    ...patch.lane,
  };
  if (patch.evidence) Object.assign(lane.evidence, patch.evidence);
  return {
    request: '법적 근거 owner를 분석해줘.',
    mode: 'fresh',
    repositoryEvidence: [{ path: SOURCE, kind: 'policy' }],
    dispatchToken: TOKEN,
    lanes: [lane],
    ...patch.top,
  };
}

test('an eligible lane without a request gets the routine candidate and a registrable dispatch', () => {
  const out = delegateSpec.buildDelegation(spec(), { root });
  assert.equal(out.schema, 'knu-codex-delegation/v1');
  assert.equal(out.dispatchToken, TOKEN);
  assert.deepEqual(out.lanes, [
    {
      laneId: 'legal-read',
      modelRequest: 'default',
      profileId: 'standard-read',
      role: 'knu_explorer',
      effort: 'high',
      model: 'gpt-6.2-sol',
    },
  ]);
  assert.equal(out.dispatches.length, 1);
  assert.deepEqual(out.dispatches[0].spawnArguments, {
    task_name: `legal_read_${TOKEN}`,
    agent_type: 'knu_explorer',
    model: 'gpt-6.2-sol',
    reasoning_effort: 'high',
    fork_turns: 'none',
  });
  // The computed request names the facts the spec tagged, by their stable ids.
  const request = out.dispatches[0].contract.routeRecommendation.modelRecommendation.request;
  assert.deepEqual(request.purpose, 'routine');
  assert.deepEqual(Object.keys(request.verificationFacts), ['acceptance', 'independentCheck']);
  // Recomputed here from the file bytes: the source digest and every id derived from it.
  const source = {
    path: SOURCE,
    locator: 'legal basis section',
    kind: 'policy',
    observedAt: 'current-working-tree',
    contentDigest: `sha256:${createHash('sha256')
      .update(readFileSync(resolve(root, SOURCE)))
      .digest('hex')}`,
  };
  const sourceIds = [createSemanticSourceId(source)];
  const [acceptance, independentCheck] = spec().lanes[0].evidence.facts.map(({ statement }) =>
    createSemanticFactId({ statement, sourceIds, confidence: 'high' }),
  );
  assert.deepEqual(request.verificationFacts, { acceptance, independentCheck });
  // The output file is what codex:register reads.
  const temp = mkdtempSync(join(tmpdir(), 'knu-delegate-'));
  try {
    const registered = registerDispatch({
      root: temp,
      sessionId: 'n4b-test',
      dispatch: out.dispatches[0],
    });
    assert.equal(registered.taskName, `legal_read_${TOKEN}`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('an ineligible or opted-out lane keeps the request omitted and goes to the Astra assignment', () => {
  for (const [label, patch, modelRequest] of [
    ['gap', { evidence: { gaps: ['unknown owner'] } }, 'omitted'],
    ['medium confidence', { evidence: { confidence: 'medium' } }, 'omitted'],
    [
      'untagged facts',
      { evidence: { facts: spec().lanes[0].evidence.facts.map(({ verifies, ...fact }) => fact) } },
      'omitted',
    ],
    ['opt-out', { lane: { modelRequest: false } }, 'astra'],
  ]) {
    const out = delegateSpec.buildDelegation(spec(patch), { root });
    const [lane] = out.lanes;
    assert.equal(lane.modelRequest, modelRequest, label);
    assert.equal(lane.model, 'gpt-6-astra', label);
    assert.equal(out.dispatches[0].spawnArguments.model, 'gpt-6-astra', label);
    assert.equal(
      out.dispatches[0].contract.routeRecommendation.modelRecommendation,
      undefined,
      label,
    );
  }
});

test('a candidate without a scoped packet is deferred with the context gap', () => {
  const out = delegateSpec.buildDelegation(spec({ lane: { delivery: undefined } }), { root });
  assert.equal(out.dispatches.length, 0);
  assert.equal(out.lanes[0].modelRequest, 'default');
  assert.equal(out.lanes[0].deferred.stage, 'dispatch');
  assert.ok(
    out.lanes[0].deferred.gaps.includes('model-context-incompatible'),
    JSON.stringify(out.lanes[0]),
  );
});

// Live N4b: a lane without a confirmed claim beside a dispatched lane showed the dispatch-wide reason and no gap.
test('a lane the delegation defers names its own reason, not the dispatch of the other lanes', () => {
  const ready = spec().lanes[0];
  const bare = {
    ...ready,
    id: 'bare-lane',
    evidence: { ...ready.evidence, claims: [] },
  };
  const out = delegateSpec.buildDelegation(spec({ top: { lanes: [ready, bare] } }), { root });
  assert.deepEqual(
    out.dispatches.map(({ laneId }) => laneId),
    ['legal-read'],
  );
  const deferred = out.lanes.find(({ laneId }) => laneId === 'bare-lane').deferred;
  assert.equal(deferred.stage, 'delegation', JSON.stringify(deferred));
  assert.ok(
    deferred.reasons.some((reason) => /Pass 2 evidence is incomplete/u.test(reason)),
    JSON.stringify(deferred),
  );
});

test('an explicit request is kept as the Parent wrote it, with facts from the tags', () => {
  const out = delegateSpec.buildDelegation(
    spec({ lane: { modelRequest: { profileId: 'standard-read', purpose: 'pilot' } } }),
    { root },
  );
  assert.equal(out.lanes[0].modelRequest, 'explicit');
  const { request } = out.dispatches[0].contract.routeRecommendation.modelRecommendation;
  assert.equal(request.purpose, 'pilot');
  assert.equal(out.lanes[0].model, 'gpt-6.2-sol');
});

test('the spec is strict and refuses evidence the context pack cannot bind', () => {
  for (const [label, value, message] of [
    [
      'unknown top field',
      spec({ top: { laneCandidates: [] } }),
      /Unsupported delegation spec field: laneCandidates/u,
    ],
    [
      'unknown evidence field',
      spec({ evidence: { predicateClaims: [] } }),
      /Unsupported lane evidence field: predicateClaims/u,
    ],
    [
      'source outside the pack',
      spec({ evidence: { sources: [{ path: 'docs/README.md', locator: 'x' }] } }),
      /not in the context pack: docs\/README\.md/u,
    ],
    [
      'fact source index',
      spec({ evidence: { facts: [{ statement: 's', sources: [3], confidence: 'high' }] } }),
      /fact 0 names source 3/u,
    ],
    [
      'claim fact index',
      spec({
        evidence: {
          claims: [{ predicateId: 'M-01', outcome: 'confirmed', facts: [9], rationale: 'r' }],
        },
      }),
      /claim 0 names fact 9/u,
    ],
    [
      'verification key',
      spec({
        evidence: {
          facts: [{ statement: 's', sources: [0], confidence: 'high', verifies: ['oracle'] }],
        },
      }),
      /unknown verification key: oracle/u,
    ],
    ['bad token', spec({ top: { dispatchToken: 'Bad' } }), /dispatchToken/u],
  ])
    assert.throws(
      () => delegateSpec.buildDelegation(value, { root }),
      { name: 'TypeError', message },
      label,
    );
});

test('the CLI writes the delegation and the review dispatch files codex:register reads', () => {
  const temp = mkdtempSync(join(tmpdir(), 'knu-delegate-cli-'));
  try {
    const specPath = join(temp, 'spec.json');
    const outPath = join(temp, 'delegation.json');
    writeFileSync(specPath, `${JSON.stringify(spec(), null, 2)}\n`);
    const lanes = delegateSpec.runDelegateCommand(['lanes', '--spec', specPath, '--out', outPath], {
      root,
    });
    assert.equal(lanes.exitCode, 0);
    const written = JSON.parse(readFileSync(outPath, 'utf8'));
    assert.equal(written.dispatches[0].spawnArguments.task_name, `legal_read_${TOKEN}`);
    assert.deepEqual(JSON.parse(lanes.stdout).lanes, written.lanes);

    const reviewPath = join(temp, 'review.json');
    const review = delegateSpec.runDelegateCommand(
      ['review', '--lanes', 'legal-read', '--token', TOKEN, '--round', '2', '--out', reviewPath],
      { root },
    );
    assert.equal(review.exitCode, 0);
    assert.deepEqual(
      JSON.parse(readFileSync(reviewPath, 'utf8')),
      createReviewDispatch({ laneIds: ['legal-read'], dispatchToken: TOKEN, round: 2 }),
    );
    // Both written files go through the codex:register command as they are.
    const registryRoot = join(temp, 'registry-root');
    for (const [file, taskName] of [
      [outPath, `legal_read_${TOKEN}`],
      [reviewPath, `review_${TOKEN}_2`],
    ]) {
      const registered = runRegistryCommand(
        ['register', '--dispatch', file, '--session', 'n4b-cli'],
        {
          root: registryRoot,
        },
      );
      assert.equal(registered.exitCode, 0);
      assert.deepEqual(
        JSON.parse(registered.stdout).registered.map((entry) => entry.taskName),
        [taskName],
      );
    }
    for (const argv of [
      ['lanes', '--spec', specPath],
      ['review', '--lanes', 'legal-read', '--token', TOKEN, '--out', reviewPath, '--model', 'x'],
      ['delegate'],
    ])
      assert.throws(
        () => delegateSpec.runDelegateCommand(argv, { root }),
        { name: 'TypeError' },
        argv.join(' '),
      );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

// review-run: the criteria choice, the context inputs and the registration of one review round in one command, with
// the spawn arguments in a file and one summary line on stdout (OSS-RL P2 RED 1).
test('review-run selects criteria, saves the context inputs, registers and writes the spawn arguments', () => {
  const registryRoot = mkdtempSync(join(tmpdir(), 'knu-review-run-'));
  const out = join(registryRoot, 'out');
  const session = 'rl-p2-review-run';
  try {
    let run;
    assert.doesNotThrow(() => {
      run = delegateSpec.runDelegateCommand(
        [
          'review-run',
          '--lanes',
          'legal-read',
          '--token',
          TOKEN,
          '--round',
          '2',
          '--session',
          session,
          '--out',
          out,
          '--paths',
          SOURCE,
        ],
        { root, registryRoot },
      );
    }, 'review-run is a delegate command');
    assert.equal(run.exitCode, 0);
    assert.equal(run.stdout.split('\n').filter(Boolean).length, 1, run.stdout);
    assert.match(run.stdout, /^review-run ok /u);
    const record = JSON.parse(readFileSync(join(out, 'review-run.json'), 'utf8'));
    const dispatch = createReviewDispatch({
      laneIds: ['legal-read'],
      dispatchToken: TOKEN,
      round: 2,
    });
    assert.equal(record.taskName, `review_${TOKEN}_2`);
    assert.deepEqual(record.spawnArguments, dispatch.spawnArguments);
    assert.deepEqual(
      JSON.parse(readFileSync(join(out, 'spawn-arguments.json'), 'utf8')),
      dispatch.spawnArguments,
    );
    // Registered under the session, with the criteria and context records beside the registration.
    const registration = readRegistration({
      root: registryRoot,
      sessionId: session,
      taskName: record.taskName,
    });
    assert.equal(registration.digest, record.digest);
    const directory = registryDirectory(registryRoot, session);
    const criteria = JSON.parse(
      readFileSync(join(directory, `${record.reviewId}.criteria.json`), 'utf8'),
    );
    assert.ok(criteria.documentCount >= 1);
    assert.deepEqual(
      record.criteria.documents,
      criteria.documents.map((document) => document.id),
    );
    const context = JSON.parse(
      readFileSync(join(directory, `${record.reviewId}.context.json`), 'utf8'),
    );
    assert.ok(Array.isArray(context.inputs));
    assert.deepEqual(
      record.contextInputs,
      context.inputs.map((input) => input.path),
    );
  } finally {
    rmSync(registryRoot, { recursive: true, force: true });
  }
});

test('review-run registers nothing when the criteria choice fails', () => {
  const registryRoot = mkdtempSync(join(tmpdir(), 'knu-review-run-'));
  const session = 'rl-p2-review-run';
  try {
    let run;
    assert.doesNotThrow(() => {
      run = delegateSpec.runDelegateCommand(
        [
          'review-run',
          '--lanes',
          'legal-read',
          '--token',
          TOKEN,
          '--session',
          session,
          '--out',
          join(registryRoot, 'out'),
          '--criteria',
          'no-such-criteria',
          '--paths',
          SOURCE,
        ],
        { root, registryRoot },
      );
    }, 'review-run reports a failed check as a result');
    assert.equal(run.exitCode, 1);
    assert.match(run.stdout, /^review-run failed /u);
    assert.equal(existsSync(registryDirectory(registryRoot, session)), false);
  } finally {
    rmSync(registryRoot, { recursive: true, force: true });
  }
});

test('review-run refuses an --out inside the repository that Git does not ignore', () => {
  const registryRoot = mkdtempSync(join(tmpdir(), 'knu-review-run-'));
  const session = 'rl-p2-review-run';
  // Result files there would be new working-tree files beside the subject under review.
  const out = join(root, 'review-run-out-not-ignored');
  try {
    const run = delegateSpec.runDelegateCommand(
      [
        'review-run',
        '--lanes',
        'legal-read',
        '--token',
        TOKEN,
        '--session',
        session,
        '--out',
        out,
        '--paths',
        SOURCE,
      ],
      { root, registryRoot },
    );
    assert.equal(run.exitCode, 1);
    assert.equal(run.stdout.split('\n').filter(Boolean).length, 1, run.stdout);
    assert.match(run.stdout, /^review-run failed out-directory-not-ignored: /u);
    assert.equal(existsSync(out), false);
    assert.equal(existsSync(registryDirectory(registryRoot, session)), false);
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(registryRoot, { recursive: true, force: true });
  }
});

test('review-run accepts an --out inside the repository that Git ignores', () => {
  const registryRoot = mkdtempSync(join(tmpdir(), 'knu-review-run-'));
  const session = 'rl-p2-review-run';
  // The place the skill names for the run: an ignored directory of the checkout.
  const base = join(root, '.artifacts/tools/test');
  mkdirSync(base, { recursive: true });
  const out = mkdtempSync(join(base, 'codex-review-run-out-'));
  try {
    const run = delegateSpec.runDelegateCommand(
      [
        'review-run',
        '--lanes',
        'legal-read',
        '--token',
        TOKEN,
        '--session',
        session,
        '--out',
        out,
        '--paths',
        SOURCE,
      ],
      { root, registryRoot },
    );
    assert.equal(run.exitCode, 0, run.stdout);
    assert.match(run.stdout, /^review-run ok /u);
    assert.ok(existsSync(join(out, 'review-run.json')));
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(registryRoot, { recursive: true, force: true });
  }
});

test('review-run reports a round that is already registered as a failed run', () => {
  const registryRoot = mkdtempSync(join(tmpdir(), 'knu-review-run-'));
  const session = 'rl-p2-review-run';
  const run = (out) =>
    delegateSpec.runDelegateCommand(
      [
        'review-run',
        '--lanes',
        'legal-read',
        '--token',
        TOKEN,
        '--session',
        session,
        '--out',
        join(registryRoot, out),
        '--paths',
        SOURCE,
      ],
      { root, registryRoot },
    );
  try {
    assert.equal(run('first').exitCode, 0);
    const again = run('again');
    assert.equal(again.exitCode, 1);
    assert.equal(again.stdout.split('\n').filter(Boolean).length, 1, again.stdout);
    assert.match(again.stdout, /^review-run failed task already registered: /u);
    const record = JSON.parse(readFileSync(join(registryRoot, 'again/review-run.json'), 'utf8'));
    assert.equal(record.ok, false);
    assert.match(record.error, /task already registered/u);
    assert.equal(existsSync(join(registryRoot, 'again/spawn-arguments.json')), false);
  } finally {
    rmSync(registryRoot, { recursive: true, force: true });
  }
});

// Quality stop gate (OSS-RL P6 contract 4 (c)·(d), decision table G12·G13·G25): Codex keeps no reviewer result, so from
// round 4 review and review-run take a table file of the token's adjudication records (`review_<token>_<round>` tasks)
// as the judgment input and want the three cells only when that table is a quality stop.
const stopModule = await import('../../../agents/common/review-stop-analysis.mjs').catch(
  () => null,
);
const STOP_CELLS = {
  root: '같은 결속을 모양을 다 세지 않은 식별자의 같음으로 대조함',
  guarantee: '판정은 표의 다시 만든 값',
  options: [
    { label: '보장 수단 바꾸기', kind: 'change-guarantee' },
    { label: '범위 빼기', kind: 'drop-scope' },
  ],
  recommended: 2,
  closure: [],
};
function codexHistory(
  dir,
  token,
  verdicts,
  { taskOf = (round) => `review_${token}_${round}` } = {},
) {
  mkdirSync(dir, { recursive: true });
  return verdicts.map((verdict, index) => {
    const round = index + 1;
    const findings = verdict === 'PASS' ? [] : [{ id: `F${round}`, severity: 'medium' }];
    const resultPath = join(dir, `r${round}-result.json`);
    writeFileSync(resultPath, JSON.stringify({ verdict, findings }));
    const path = join(dir, `r${round}-adjudication.json`);
    writeFileSync(
      path,
      JSON.stringify({
        schema: 'review-adjudication/v1',
        subject: `codex:${token}`,
        round,
        reviews: [{ taskId: taskOf(round), resultPath }],
        findings: findings.map(({ id }) => ({
          id,
          severity: 'medium',
          disposition: 'fixed',
          fixRef: 'x',
          ...(round >= 2 ? { origin: 'fix-induced' } : {}),
        })),
      }),
    );
    return path;
  });
}
function codexTable(dir, paths, cells = {}, name = 'r3-stop-analysis.json') {
  if (!stopModule) assert.fail('review-stop-analysis module is missing');
  // The records sit outside the repository root, so the table keeps their absolute paths and reads the same from the
  // repository root (dispatch creation) and the registry root (registration).
  const built = stopModule.buildStopAnalysis(paths, { root });
  assert.deepEqual(built.issues, []);
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify({ ...built.table, ...cells }));
  return path;
}
const reviewArgs = (token, round, out, extra = []) => [
  'review',
  '--lanes',
  'legal-read',
  '--token',
  token,
  '--round',
  String(round),
  '--out',
  out,
  ...extra,
];
const refusal = (run) => {
  try {
    run();
  } catch (error) {
    return error.message;
  }
  return 'written';
};

test('G12·G13: Codex review from round 4 wants the table file and carries its path and digest in the dispatch (P6 RED 8)', () => {
  const temp = mkdtempSync(join(tmpdir(), 'knu-stop-review-'));
  try {
    const token = 'stopaaa1';
    const out = join(temp, 'review.json');
    assert.match(
      refusal(() => delegateSpec.runDelegateCommand(reviewArgs(token, 4, out), { root })),
      /stop-analysis-required/u,
    );
    // Rounds 1 to 3 never read the file and keep the dispatch as it was.
    const garbage = join(temp, 'garbage.json');
    writeFileSync(garbage, 'not json');
    delegateSpec.runDelegateCommand(reviewArgs(token, 3, out, ['--stop-analysis', garbage]), {
      root,
    });
    assert.deepEqual(
      JSON.parse(readFileSync(out, 'utf8')),
      createReviewDispatch({ laneIds: ['legal-read'], dispatchToken: token, round: 3 }),
    );
    // PASS, FAIL, FAIL: no quality stop, so no cells.
    const passed = codexHistory(join(temp, 'p'), token, ['PASS', 'FAIL', 'FAIL']);
    const table = codexTable(join(temp, 'p'), passed);
    delegateSpec.runDelegateCommand(reviewArgs(token, 4, out, ['--stop-analysis', table]), {
      root,
    });
    const written = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual(written.stopAnalysis, {
      path: table,
      digest: `sha256:${createHash('sha256').update(readFileSync(table)).digest('hex')}`,
    });
    assert.deepEqual(
      written.spawnArguments,
      createReviewDispatch({ laneIds: ['legal-read'], dispatchToken: token, round: 4 })
        .spawnArguments,
    );
    // Three non-PASS rounds: the cells are required.
    const stopped = codexHistory(join(temp, 's'), token, ['FAIL', 'FAIL', 'FAIL']);
    assert.match(
      refusal(() =>
        delegateSpec.runDelegateCommand(
          reviewArgs(token, 4, out, ['--stop-analysis', codexTable(join(temp, 's'), stopped)]),
          { root },
        ),
      ),
      /stop-analysis-cells-missing/u,
    );
    const filled = codexTable(join(temp, 's'), stopped, STOP_CELLS, 'filled.json');
    assert.equal(
      refusal(() =>
        delegateSpec.runDelegateCommand(reviewArgs(token, 4, out, ['--stop-analysis', filled]), {
          root,
        }),
      ),
      'written',
    );
    // The records of another dispatch token, two records in a round or a table that ends before round 3.
    const foreign = codexHistory(join(temp, 'f'), token, ['FAIL', 'FAIL', 'FAIL'], {
      taskOf: (round) => `review_otherto1_${round}`,
    });
    const twice = codexHistory(join(temp, 't'), token, ['FAIL', 'FAIL', 'FAIL']);
    const extra = codexHistory(join(temp, 'x'), token, ['FAIL', 'FAIL', 'FAIL']);
    for (const [name, file] of [
      ['another token', codexTable(join(temp, 'f'), foreign, STOP_CELLS)],
      ['two records in round 3', codexTable(join(temp, 't'), [...twice, extra[2]], STOP_CELLS)],
      ['ends at round 2', codexTable(join(temp, 'x'), extra.slice(0, 2), STOP_CELLS, 'short.json')],
    ])
      assert.match(
        refusal(() =>
          delegateSpec.runDelegateCommand(reviewArgs(token, 4, out, ['--stop-analysis', file]), {
            root,
          }),
        ),
        /stop-analysis-invalid/u,
        name,
      );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('G12·G25: Codex review-run from round 4 refuses without the table and writes the judgment record when it registers (P6 RED 8·12)', () => {
  const registryRoot = mkdtempSync(join(tmpdir(), 'knu-stop-review-run-'));
  const session = 'rl-p6-review-run';
  const token = 'stopbbb2';
  const run = (out, extra = []) =>
    delegateSpec.runDelegateCommand(
      [
        'review-run',
        '--lanes',
        'legal-read',
        '--token',
        token,
        '--round',
        '4',
        '--session',
        session,
        '--out',
        join(registryRoot, out),
        '--paths',
        SOURCE,
        ...extra,
      ],
      { root, registryRoot },
    );
  try {
    const refused = run('none');
    assert.match(refused.stdout, /^review-run failed stop-analysis-required/u);
    assert.equal(refused.exitCode, 1);
    const directory = registryDirectory(registryRoot, session);
    assert.equal(existsSync(join(directory, `review_${token}_4.json`)), false);
    const records = codexHistory(join(registryRoot, 'h'), token, ['FAIL', 'FAIL', 'FAIL']);
    const table = codexTable(join(registryRoot, 'h'), records, STOP_CELLS);
    const ok = run('ok', ['--stop-analysis', table]);
    assert.equal(ok.exitCode, 0, ok.stdout);
    const judgment = JSON.parse(
      readFileSync(join(directory, `review-${token}-4.stop-analysis.json`), 'utf8'),
    );
    assert.deepEqual(
      [
        judgment.round,
        judgment.chain,
        judgment.qualityStop,
        judgment.cells,
        judgment.stopAnalysis.path,
      ],
      [4, 'codex', true, 'complete', table],
    );
  } finally {
    rmSync(registryRoot, { recursive: true, force: true });
  }
});

// Positive control of the Codex record binding (OSS-RL P6 operator sweep survivor): a round record whose reviews hold the
// task of this dispatch and one more reviewer is not a Codex round.
test('G13: a Codex round record with a second review is stop-analysis-invalid even when its first task is this dispatch (P6 positive control)', () => {
  const temp = mkdtempSync(join(tmpdir(), 'knu-stop-two-reviews-'));
  try {
    const token = 'stopddd4';
    const records = codexHistory(join(temp, 'h'), token, ['FAIL', 'FAIL', 'FAIL']);
    const extra = join(temp, 'h', 'r3-extra-result.json');
    writeFileSync(extra, JSON.stringify({ verdict: 'PASS', findings: [] }));
    const third = JSON.parse(readFileSync(records[2], 'utf8'));
    third.reviews.push({ taskId: `review_${token}_3_other`, resultPath: extra });
    writeFileSync(records[2], JSON.stringify(third));
    const table = codexTable(join(temp, 'h'), records, STOP_CELLS);
    assert.match(
      refusal(() =>
        delegateSpec.runDelegateCommand(
          reviewArgs(token, 4, join(temp, 'review.json'), ['--stop-analysis', table]),
          { root },
        ),
      ),
      /stop-analysis-invalid: the round 3 record reviews review_stopddd4_3, review_stopddd4_3_other/u,
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

// OSS-RL P7 ② goal 8 (plan 3.8 "② 기본값 전환 PR contract", RED R5; owner decision 1.1 of the PR): review-run takes the
// runner evidence, writes the shared evidence summary under --out and names its path and sha256 in review-run.json and
// the stdout line. The spawn arguments stay the five sealed keys the spawn tool takes as they are.
test('review-run --runner-evidence writes the evidence summary and names its path and digest (P7② RED R5)', () => {
  const registryRoot = mkdtempSync(join(tmpdir(), 'knu-review-run-'));
  const session = 'rl-p7-review-run';
  const base = join(root, '.artifacts/tools/test');
  mkdirSync(base, { recursive: true });
  const work = mkdtempSync(join(base, 'codex-runner-evidence-'));
  const relativeWork = work.slice(root.length + 1);
  const log = `${relativeWork}/tests.log`;
  writeFileSync(join(root, log), 'ℹ tests 3\nℹ pass 3\nℹ fail 0\nexit=0\n');
  const evidence = join(work, 'evidence.json');
  writeFileSync(
    evidence,
    JSON.stringify({
      runner: 'codex-runner',
      records: [
        { command: 'node --test x', exit: 0, observedResult: 'pass 3', outputPaths: [log] },
        {
          command: 'node --test y',
          label: 'policy',
          exit: 0,
          observedResult: 'pass 3',
          outputPaths: [log],
        },
      ],
      gaps: [{ check: 't/b.test.mjs', reason: 'past the local limit', receiver: 'ci' }],
    }),
  );
  const out = join(work, 'out');
  const args = (extra) => [
    'review-run',
    '--lanes',
    'legal-read',
    '--token',
    TOKEN,
    '--session',
    session,
    '--out',
    out,
    '--paths',
    SOURCE,
    ...extra,
  ];
  try {
    let run;
    assert.doesNotThrow(() => {
      run = delegateSpec.runDelegateCommand(args(['--runner-evidence', evidence]), {
        root,
        registryRoot,
      });
    }, 'P7② R5: review-run takes --runner-evidence');
    assert.equal(run.exitCode, 0, run.stdout);
    const record = JSON.parse(readFileSync(join(out, 'review-run.json'), 'utf8'));
    const summaryPath = `${relativeWork}/out/evidence-summary.json`;
    const bytes = readFileSync(join(root, summaryPath));
    const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
    assert.deepEqual(record.evidenceSummary, {
      path: summaryPath,
      digest,
      records: 2,
      exitNotZero: 0,
      gaps: 1,
    });
    const summary = JSON.parse(bytes);
    assert.equal(summary.schema, 'review-evidence-summary/v1');
    assert.equal(summary.reviewId, record.reviewId);
    assert.deepEqual(summary.gaps, [
      { check: 't/b.test.mjs', reason: 'past the local limit', receiver: 'ci' },
    ]);
    assert.equal(summary.records[0].outputs[0].format, 'node-test');
    // A record is named by its command, with its label when it has one.
    assert.deepEqual(
      summary.records.map((row) => row.name),
      ['node --test x', 'node --test y (policy)'],
    );
    assert.match(
      run.stdout,
      new RegExp(`^review-run ok .* evidence=${summaryPath} ${digest} out=`, 'u'),
    );
    // The spawn tool takes the spawn arguments as they are: the five keys the registration seals.
    assert.deepEqual(
      Object.keys(JSON.parse(readFileSync(join(out, 'spawn-arguments.json'), 'utf8'))).sort(),
      ['agent_type', 'fork_turns', 'model', 'reasoning_effort', 'task_name'],
    );
    // A summary written outside the repository is named by its absolute path (P7② operator sweep).
    const farOut = join(registryRoot, 'far-out');
    const far = delegateSpec.runDelegateCommand(
      [
        'review-run',
        '--lanes',
        'legal-read',
        '--token',
        TOKEN,
        '--session',
        `${session}-far`,
        '--out',
        farOut,
        '--paths',
        SOURCE,
        '--runner-evidence',
        evidence,
      ],
      { root, registryRoot },
    );
    assert.equal(far.exitCode, 0, far.stdout);
    assert.equal(
      JSON.parse(readFileSync(join(farOut, 'review-run.json'), 'utf8')).evidenceSummary.path,
      join(farOut, 'evidence-summary.json'),
    );
    // Evidence that cannot be read, or that breaks a record rule, or a gap without a reason, registers nothing and names
    // the rule it broke (P7② review r1 m1-F1: every refusal branch of the runner evidence check).
    const valid = { command: 'x', exit: 0, observedResult: 'x', outputPaths: [log] };
    const evidenceOf = (records, more = {}) =>
      JSON.stringify({ runner: 'codex-runner', records, ...more });
    for (const [name, content, reason] of [
      ['unreadable.json', null, /is not a readable JSON file/u],
      ['broken.json', '{', /is not a readable JSON file/u],
      ['array.json', '[]', /an object of records and optional runner and gaps is required/u],
      ['null.json', 'null', /an object of records and optional runner and gaps is required/u],
      ['number.json', '5', /an object of records and optional runner and gaps is required/u],
      [
        'no-reason.json',
        evidenceOf([valid], { gaps: [{ check: 'x', reason: '', receiver: 'ci' }] }),
        /gaps\[0\]/u,
      ],
      ['no-records.json', evidenceOf([]), /at least one record/u],
      ['blank-runner.json', evidenceOf([valid], { runner: ' ' }), /runner text/u],
      ['record-not-object.json', evidenceOf([1]), /records\[0\] must be an object/u],
      // A record after a non-object one is still checked.
      [
        'later-record.json',
        evidenceOf([1, { ...valid, exit: '0' }]),
        /records\[0\] must be an object; records\[1\]\.exit integer/u,
      ],
      [
        'blank-command.json',
        evidenceOf([{ ...valid, command: ' ' }]),
        /records\[0\]\.command text/u,
      ],
      ['text-exit.json', evidenceOf([{ ...valid, exit: '0' }]), /records\[0\]\.exit integer/u],
      ['fraction-exit.json', evidenceOf([{ ...valid, exit: 1.5 }]), /records\[0\]\.exit integer/u],
      ...[
        ['absolute', ['/tmp/x.log']],
        ['parent', ['../x.log']],
        ['empty-part', ['a//b.log']],
        ['empty', ['']],
        ['missing', undefined],
        ['one-of-two', [log, '/tmp/x.log']],
      ].map(([label, outputPaths]) => [
        `output-${label}.json`,
        evidenceOf([{ ...valid, outputPaths }]),
        /records\[0\]\.outputPaths are repository-relative paths/u,
      ]),
    ]) {
      const file = join(work, name);
      if (content !== null) writeFileSync(file, content);
      const refusedOut = join(work, `out-${name}`);
      const refused = delegateSpec.runDelegateCommand(
        [
          'review-run',
          '--lanes',
          'legal-read',
          '--token',
          TOKEN,
          '--round',
          '2',
          '--session',
          `${session}-refused`,
          '--out',
          refusedOut,
          '--paths',
          SOURCE,
          '--runner-evidence',
          file,
        ],
        { root, registryRoot },
      );
      assert.equal(refused.exitCode, 1, name);
      assert.match(
        refused.stdout,
        /^review-run failed runner-evidence-invalid: .* registered=0 /u,
        name,
      );
      assert.match(refused.stdout.split(' registered=0 ')[0], reason, name);
      assert.equal(
        readRegistration({
          root: registryRoot,
          sessionId: `${session}-refused`,
          taskName: `review_${TOKEN}_2`,
        }),
        null,
        name,
      );
      assert.equal(existsSync(join(refusedOut, 'evidence-summary.json')), false, name);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
    rmSync(registryRoot, { recursive: true, force: true });
  }
});
