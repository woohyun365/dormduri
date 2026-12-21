import assert from 'node:assert/strict';
import { test } from 'vitest';

import { baseRate, costLedger, costStep, renderLedger, worstRate } from './cost-ledger.mjs';

const START = Date.parse('2026-12-28T00:00:00Z');
const run = (runId, hours, open = false) => ({
  runId,
  createdAt: new Date(START).toISOString(),
  deletedAt: open ? null : new Date(START + hours * 3_600_000).toISOString(),
});
const after = (hours) => new Date(START + hours * 3_600_000);

test('the hourly rates stay near the agreed calculation', () => {
  assert.equal(baseRate.toFixed(3), '0.152');
  assert.equal(worstRate.toFixed(3), '0.287');
  // 두 회차 12시간과 재시도 9시간이 상한 안이다.
  assert.equal((33 * worstRate).toFixed(2), '9.46');
});

test('the verdict changes at 8 and at 10 dollars', () => {
  const hoursFor = (usd) => usd / worstRate;
  const verdict = (usd) =>
    costLedger({ runs: [run('a', hoursFor(usd) / 2), run('b', hoursFor(usd) / 2)] }).verdict;
  assert.equal(verdict(7.99), 'ok');
  assert.equal(verdict(8.001), 'ask');
  assert.equal(verdict(9.4), 'ask');
  assert.equal(verdict(10.001), 'stop');
});

test('the exact limit counts as reached', () => {
  assert.deepEqual([7.99, 8, 9.99, 10].map(costStep), ['ok', 'ask', 'ask', 'stop']);
});

test('a run that stays on is counted until now and stops at eleven hours', () => {
  const ledger = (hours) => costLedger({ runs: [run('a', 0, true)] }, after(hours));
  assert.equal(ledger(10.9).verdict, 'ok');
  assert.equal(ledger(11).verdict, 'stop');
  assert.equal(ledger(5).hours, 5);
  // 지운 회차는 11시간을 넘었어도 멈춤 사유가 아니다.
  assert.equal(costLedger({ runs: [run('a', 11.5)] }).verdict, 'ok');
});

test('thirty three hours in total stop the test', () => {
  assert.match(costLedger({ runs: [run('a', 33)] }).reasons.join(), /33 hours/u);
});

test('a missing or reversed time is an error, not zero', () => {
  assert.throws(() => costLedger({ runs: [run('a', -1)] }));
  assert.throws(() => costLedger({ runs: [{ runId: 'a', deletedAt: null }] }));
});

test('the ledger prints one row for each run and the verdict', () => {
  const text = renderLedger(costLedger({ runs: [run('a', 2)] }));
  assert.match(
    text,
    /\| a \| 2026-12-28T00:00:00\.000Z \| 2026-12-28T02:00:00\.000Z \| 2\.00 \| \$0\.30 \| \$0\.57 \|/u,
  );
  assert.match(text, /판정: ok/u);
});
