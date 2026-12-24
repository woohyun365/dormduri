import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'vitest';

import { judgeFailure, judgeSwitches, rolloutScript } from './api-rollout-smoke.mjs';
import { readApiSources, readSources } from './ssm-document.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const succeeded = {
  exit: 0,
  result: 'RESULT=succeeded action=deploy order=rolling orderReason=none',
};
const container = { id: 'a', startedAt: 't0', restarts: 0 };
const switches = {
  deploys: [succeeded, succeeded],
  traffic: {
    sent: 900,
    failed: [],
    versions: ['v1', 'v2', 'v3'],
    last: 'v3',
    socket: { opened: 3, closed: 2, refused: 0 },
  },
  containers: [container],
};
const failure = {
  deploy: {
    exit: 1,
    result: 'RESULT=failed action=deploy reason=rolled-back-to-current order=rolling',
    output: 'ROLLOUT step=hand-over ok\nROLLOUT step=switch ok\n',
  },
  traffic: { sent: 300, failed: [], versions: ['v3', 'v4'], last: 'v3' },
  before: [container],
  after: [container],
  restarted: [{ ...container, startedAt: 't1', restarts: 1 }],
};

test('the switch judgment fails closed on a failed request, the stop-first order, a lost socket or a left container', () => {
  assert.deepEqual(judgeSwitches(switches), []);
  const { traffic } = switches;
  for (const [change, expected] of [
    [{ traffic: { ...traffic, failed: [{ status: 503 }] } }, /1 failed requests/u],
    [{ traffic: { ...traffic, sent: 3 } }, /only 3 requests/u],
    [{ traffic: { ...traffic, versions: ['v1', 'v3'] } }, /answering versions v1,v3/u],
    [{ traffic: { ...traffic, last: 'v2' } }, /last v2/u],
    [{ traffic: { ...traffic, socket: { opened: 2, closed: 2, refused: 9 } } }, /refused 9/u],
    [{ containers: [container, container] }, /2 API containers left/u],
    [
      {
        deploys: [
          succeeded,
          { exit: 0, result: 'RESULT=succeeded order=stop-first orderReason=low-memory' },
        ],
      },
      /deploy 2: exit 0/u,
    ],
  ])
    assert.match(judgeSwitches({ ...switches, ...change }).join('\n'), expected);
});

test('the failure judgment fails closed on a touched old container, an early failure or a lost restart policy', () => {
  assert.deepEqual(judgeFailure(failure), []);
  for (const [change, expected] of [
    [{ after: [{ ...container, startedAt: 't9' }] }, /the old container changed/u],
    [{ after: [] }, /the old container changed/u],
    [{ restarted: [container] }, /restart policy/u],
    [
      { deploy: { ...failure.deploy, output: 'ROLLOUT step=hand-over failed' } },
      /before the switch/u,
    ],
    [{ deploy: succeeded }, /exit 0/u],
    [{ traffic: { ...failure.traffic, failed: [{ status: 503 }] } }, /1 failed requests/u],
    [{ traffic: { ...failure.traffic, last: 'v4' } }, /last version v4/u],
  ])
    assert.match(judgeFailure({ ...failure, ...change }).join('\n'), expected);
});

// The smoke has to run the deploy document's own code, not a copy of it.
test('the smoke script carries the rollout functions and the action case of the document unchanged', () => {
  const sources = { ...readApiSources(repoRoot), lib: readSources(repoRoot).lib };
  const script = rolloutScript(sources, { root: '/tmp/smoke', project: 'smoke' });
  assert.ok(script.includes(sources.rollout.replace('/proc/meminfo', '/tmp/smoke/meminfo')));
  assert.ok(
    script.includes(sources.script.slice(sources.script.lastIndexOf('\ncase "${action}"'))),
  );
  assert.doesNotMatch(script, /^#__API_ROLLOUT__$/mu);
  assert.throws(
    () => rolloutScript({ ...sources, script: 'echo' }, { root: '/tmp/smoke', project: 'smoke' }),
    /deploy-api\.sh lost/u,
  );
});
