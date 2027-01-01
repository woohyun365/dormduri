import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'vitest';

import { readSources } from './ssm-document.mjs';
import {
  gapOf,
  INGRESS_REPLACE_LIMIT_MS,
  judgeStep,
  STEPS,
  webRolloutScript,
} from './web-rollout-smoke.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const container = (id) => ({ id, startedAt: 't0', status: 'running' });
const failedOver = (ms) => [
  { from: 1_000, to: 1_050, status: 0 },
  { from: 1_000 + ms - 50, to: 1_000 + ms, status: 502 },
];
// What a passing run of a step hands the judgment.
const passing = (name) => {
  const expected = STEPS[name];
  return {
    deploy: {
      exit: expected.exit,
      result: `${expected.result} web=x`,
      output: 'ROLLOUT order=rolling orderReason=none\n',
    },
    traffic: {
      sent: 300,
      failed: [],
      versions: expected.versions,
      socket: { opened: expected.opened, closed: expected.opened - 1 },
    },
    before: { web: [container('w1')], ingress: [container('i1')] },
    after: {
      web: [container(expected.kept.includes('web') ? 'w1' : 'w2')],
      ingress: [container(expected.kept.includes('ingress') ? 'i1' : 'i2')],
    },
  };
};
const judge = (name, change = {}) =>
  judgeStep(name, { ...passing(name), ...change }, STEPS[name]).join('\n');

test('each step accepts what its own passing run shows', () => {
  for (const name of Object.keys(STEPS)) assert.equal(judge(name), '', name);
});

test('the judgment fails closed on a cut, the stop-first order, a lost socket or a replaced container', () => {
  const { traffic, deploy, before, after } = passing('same');
  for (const [change, expected] of [
    [{ traffic: { ...traffic, failed: failedOver(200) } }, /2 of 300 requests failed over 200 ms/u],
    [{ traffic: { ...traffic, sent: 3 } }, /only 3 requests/u],
    [{ traffic: { ...traffic, versions: ['v2'] } }, /answering versions v2/u],
    [{ traffic: { ...traffic, socket: { opened: 2, closed: 1 } } }, /socket opened 2/u],
    [
      { deploy: { ...deploy, output: 'ROLLOUT order=stop-first orderReason=low-memory\n' } },
      /not switched side by side/u,
    ],
    [{ deploy: { ...deploy, exit: 1 } }, /exit 1/u],
    [{ after: { ...after, ingress: [container('i9')] } }, /ingress container was replaced/u],
    [{ after: { ...after, web: [...before.web, ...after.web] } }, /web containers left/u],
  ])
    assert.match(judge('same', change), expected);
});

// The defect this check is for: an ingress that waits for open sockets holds the ports for its whole grace period.
test('a changed ingress may cut shortly, but not for its grace period', () => {
  const { traffic } = passing('changed');
  const over = (ms) => judge('changed', { traffic: { ...traffic, failed: failedOver(ms) } });
  assert.equal(over(300), '');
  assert.match(over(15_000), /failed over 15000 ms \(limit 5000\)/u);
  assert.ok(INGRESS_REPLACE_LIMIT_MS < 15_000);
  assert.equal(gapOf([]), 0);
});

// The smoke has to run the deploy document's own code, not a copy of it.
test('the smoke script carries the rollout functions and the action case of the document unchanged', () => {
  const sources = readSources(repoRoot);
  const host = { root: '/tmp/smoke', project: 'smoke', port: 1 };
  const script = webRolloutScript(sources, host);
  assert.ok(script.includes(sources.rollout.replace('/proc/meminfo', '/tmp/smoke/meminfo')));
  assert.ok(
    script.includes(sources.script.slice(sources.script.lastIndexOf('\ncase "${action}"'))),
  );
  assert.doesNotMatch(script, /^#__WEB_ROLLOUT__$/mu);
  assert.throws(() => webRolloutScript({ ...sources, script: 'echo' }, host), /deploy\.sh lost/u);
});
