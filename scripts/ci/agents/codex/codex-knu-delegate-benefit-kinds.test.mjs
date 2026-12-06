import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { assessLaneIndependence } from '../../../agents/codex/child-task-contract.mjs';
import { buildTaskEnvelope } from '../../../agents/common/intake-policy.mjs';

// The Codex knu-delegate skill names the `benefit.kind` values a delegate spec lane may use. The values are read from
// the skill, and the delegation contract (scripts/agents/codex/child-task-contract.mjs) must accept each one and refuse
// a value outside the list. A value the contract adds without the skill is not caught here.
const root = resolve(import.meta.dirname, '../../../..');
const SKILL = '.agents/skills/knu-delegate/SKILL.md';
const OUTSIDE = 'not-a-benefit-kind';

function skillKinds() {
  const skill = readFileSync(resolve(root, SKILL), 'utf8');
  const bullet = skill.match(/^- `benefit\.kind`는 (.+?) 중 하나입니다/mu);
  assert.ok(bullet, `${SKILL} has the benefit.kind bullet`);
  return [...bullet[1].matchAll(/`([^`]+)`/gu)].map(([, kind]) => kind);
}

function lane(kind) {
  return {
    id: 'benefit-kind-lane',
    domain: 'legal-policy',
    taskKind: 'analysis',
    priority: 'medium',
    objective: 'Map the current Legal policy owners.',
    question: 'Which repository documents own the Legal policy?',
    allowedEvidence: ['repo'],
    allowedTools: ['repository-read'],
    readScope: ['docs/policies'],
    writeOwnership: [],
    dependencies: [],
    expectedOutputFields: ['owners'],
    verification: ['Every claimed owner cites a current repository path.'],
    benefit: { kind, rationale: 'A bounded read lane.' },
  };
}

test('the Codex knu-delegate skill lists the benefit.kind values once each (14② goal 6)', () => {
  const kinds = skillKinds();
  assert.ok(kinds.length > 0, 'at least one benefit.kind value');
  assert.equal(new Set(kinds).size, kinds.length, 'no repeated value');
  assert.ok(!kinds.includes(OUTSIDE));
});

test('the delegation contract accepts every skill value and refuses one outside the list (14② goal 6)', () => {
  const envelope = buildTaskEnvelope({ request: 'Legal 개선 지점 분석해줘.' });
  for (const kind of skillKinds()) {
    const result = assessLaneIndependence({ lane: lane(kind), envelope });
    assert.equal(result.lane.benefit.kind, kind, kind);
  }
  assert.throws(() => assessLaneIndependence({ lane: lane(OUTSIDE), envelope }), {
    name: 'TypeError',
    message: `Unsupported benefit kind: ${OUTSIDE}`,
  });
});
