import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../../../..');
const codexOwners = [
  'model-profiles',
  'routing-policy',
  'child-task-contract',
  'orchestration-policy',
  'review-ledger-source',
];
// Callerless advisory modules stay removed; hook records and the package CLIs carry their observations.
const removedCodexModules = ['fresh-session-smoke', 'model-run-evidence'];

test('common facade exposes only host-neutral intake, decision, readiness and QA', async () => {
  const common = await import('../../../agents/common/index.mjs');
  const expected = [
    'buildTaskEnvelope',
    'validateTaskEnvelope',
    'discoverContextPack',
    'assessPlanReadiness',
    'validateCrossModelPacket',
    'validateCrossModelResult',
    'validateCrossModelExchange',
    'resolveWorkflowEntry',
    'readPlan',
    'validateAdapterDescriptor',
    'validateBoundedLanes',
  ];
  for (const name of expected) assert.equal(typeof common[name], 'function', name);
  for (const name of [
    'getModelProfile',
    'selectAgentRoute',
    'recommendDelegation',
    'createDispatchRecommendation',
  ]) {
    assert.equal(common[name], undefined, `${name} must remain Codex-owned`);
  }

  const envelope = common.buildTaskEnvelope({ request: '저장소 workflow 경계 변경을 구현해줘.' });
  assert.equal(common.validateTaskEnvelope(envelope).valid, true);
  assert.equal(common.validateTaskEnvelope({ ...envelope, modelRequest: {} }).valid, false);
  assert.equal(common.validateTaskEnvelope({ ...envelope, reasoning_effort: 'low' }).valid, false);
  assert.equal(common.validateTaskEnvelope({ ...envelope, nativeDispatch: true }).valid, false);
  assert.ok(
    ['direct', 'sequential', 'clarify', 'oq-handoff', 'bounded-lanes'].includes(
      envelope.recommendedPath,
    ),
  );
});

test('common QA packet cannot grant Claude runtime or accept Codex-only defaults', async () => {
  const common = await import('../../../agents/common/index.mjs');
  const { basePacket, baseResult } = JSON.parse(
    readFileSync(
      resolve(root, 'scripts/ci/agents/common/fixtures/cross-model-handoff-cases.json'),
      'utf8',
    ),
  );
  const packet = structuredClone(basePacket);
  const result = structuredClone(baseResult);
  const validation = common.validateCrossModelExchange({
    packet,
    result,
    currentSnapshot: packet.snapshot,
  });
  assert.equal(validation.decision, 'accept');
  assert.equal(validation.verificationClass, 'runner-live-required');
  packet.modelRequest = { profileId: 'standard-read' };
  assert.equal(common.validateCrossModelPacket(packet).decision, 'reject');
});

test('Claude extension retains fail-closed runtime readiness alongside static model policy', async () => {
  const { CLAUDE_ADAPTER_READINESS } = await import('../../../agents/claude/index.mjs');
  assert.deepEqual(CLAUDE_ADAPTER_READINESS, {
    host: 'claude-code',
    admission: 'mode-specific',
    mode: 'interactive-auto',
    enforcement: 'healthy-hook-request-check',
    runtimeSupport: 'per-run-observation-required',
    applied: false,
  });
  assert.equal(Object.isFrozen(CLAUDE_ADAPTER_READINESS), true);
});

test('Codex implementations have one owner and no root compatibility imports remain', async () => {
  for (const name of codexOwners) {
    const owner = await import(`../../../agents/codex/${name}.mjs`);
    assert.ok(Object.keys(owner).length > 0, name);
    assert.equal(existsSync(resolve(root, `scripts/agents/${name}.mjs`)), false, name);
  }
  assert.equal(existsSync(resolve(root, 'scripts/agents/session-preflight.mjs')), false);
  for (const name of removedCodexModules)
    assert.equal(existsSync(resolve(root, `scripts/agents/codex/${name}.mjs`)), false, name);
  const cli = resolve(root, 'scripts/agents/codex/session-preflight.mjs');
  assert.notEqual(statSync(cli).mode & 0o111, 0, 'direct preflight CLI stays executable');
  const manifest = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  // The alias calls the dispatcher by name; the dispatcher table names the module.
  assert.equal(manifest.scripts['codex:preflight'], 'node scripts/htyc.mjs codex:preflight');
  const { SUBCOMMANDS } = await import('../../../htyc.mjs');
  assert.match(
    SUBCOMMANDS['codex:preflight'].module,
    /^scripts\/agents\/codex\/session-preflight\.mjs$/u,
  );
});

test('common import graph cannot acquire Codex, Claude or model policy', () => {
  const neutralFiles = [
    'common/index.mjs',
    'common/workflow-entry.mjs',
    'common/plan-store.mjs',
    'common/adapter-contract.mjs',
    'common/intake-policy.mjs',
    'common/domain-guide-registry.mjs',
    'common/plan-readiness-policy.mjs',
    'common/cross-model-handoff.mjs',
    'common/review-criteria-selection.mjs',
    'common/review-context-inputs.mjs',
    'common/discovery-questions.mjs',
    'common/edit-sensors.mjs',
    'common/review-prejudgment-phrases.mjs',
    'common/review-adjudication.mjs',
    'common/review-ledger.mjs',
    'common/review-stop-analysis.mjs',
  ];
  for (const file of neutralFiles) {
    assert.ok(existsSync(resolve(root, 'scripts/agents', file)), `${file} is missing`);
    const source = readFileSync(resolve(root, 'scripts/agents', file), 'utf8');
    assert.doesNotMatch(
      source,
      /(?:from|import)\s*['"][^'"]*(?:\/codex\/|\/claude\/|model-profiles|routing-policy|child-task-contract|orchestration-policy|session-preflight)/u,
      file,
    );
    assert.doesNotMatch(source, /gpt-\d|reasoning_effort/iu, file);
  }
});

// P6 ② RED 5: each host has its own review ledger reader over the same common record and ledger modules, and neither
// reader imports the other host.
test('each host review ledger reader imports the common modules and no other host', () => {
  for (const [file, other] of [
    ['claude/review-ledger-source.mjs', '/codex/'],
    ['codex/review-ledger-source.mjs', '/claude/'],
  ]) {
    assert.ok(existsSync(resolve(root, 'scripts/agents', file)), `${file} is missing`);
    const source = readFileSync(resolve(root, 'scripts/agents', file), 'utf8');
    for (const common of ['review-adjudication', 'review-ledger'])
      assert.match(
        source,
        new RegExp(`from '\\.\\./common/${common}\\.mjs'`, 'u'),
        `${file}: ${common}`,
      );
    assert.doesNotMatch(source, new RegExp(`from '[^']*${other}`, 'u'), `${file} imports ${other}`);
  }
});

test('common delegation guidance links to host policy without inheriting Codex defaults', () => {
  const common = readFileSync(
    resolve(root, 'docs/development/agent-workflows/request-intake/delegation.md'),
    'utf8',
  );
  const codex = readFileSync(
    resolve(root, 'docs/development/agent-workflows/adapters/codex-delegation.md'),
    'utf8',
  );
  assert.match(common, /codex-delegation\.md#model-recommendation/u);
  assert.doesNotMatch(common, /gpt-\d|reasoning_effort|profileBinding|spawnArguments/iu);
  assert.match(codex, /modelRequest/u);
  assert.match(codex, /profileBinding/u);
  assert.match(codex, /applied=false/u);
});
