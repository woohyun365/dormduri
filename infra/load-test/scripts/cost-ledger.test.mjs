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

// 서버를 먼저 만든 회차. host는 서버만 켠 시간, full은 전체로 바꾼 뒤의 시간이다. full이 null이면 아직 서버만 있다.
const hostFirst = (host, full, open = false) => ({
  runId: 'h',
  hostCreatedAt: new Date(START).toISOString(),
  createdAt: full === null ? null : after(host).toISOString(),
  deletedAt: open ? null : after(host + (full ?? 0)).toISOString(),
});

test('the hours with only the host cost only the host', () => {
  const ledger = costLedger({ runs: [hostFirst(20, 2)] });
  assert.equal(ledger.rows[0].hostHours, 20);
  // 33시간에는 전체를 켠 시간만 든다.
  assert.equal(ledger.hours, 2);
  assert.equal(ledger.worst.toFixed(4), (20 * 0.03225 + 2 * worstRate).toFixed(4));
  assert.equal(ledger.base.toFixed(4), (20 * 0.03225 + 2 * baseRate).toFixed(4));
});

test('a host that is still alone keeps costing until it is deleted', () => {
  const alone = (hours) => costLedger({ runs: [hostFirst(0, null, true)] }, after(hours));
  assert.equal(alone(30.9).verdict, 'ok');
  assert.equal(alone(30.9).hours, 0);
  assert.match(alone(31).reasons.join(), /host of run h is on for 31 hours/u);
  // 잊고 지난 시간도 그대로 센다.
  assert.equal(alone(100).worst.toFixed(3), '3.225');
  assert.equal(costLedger({ runs: [hostFirst(40, null)] }).verdict, 'ok');
});

test('the full run and its host stop at their own hours', () => {
  const verdictAt = (hours, host) =>
    costLedger({ runs: [{ ...hostFirst(host, 0), deletedAt: null }] }, after(hours));
  assert.equal(verdictAt(30.9, 20).verdict, 'ok');
  assert.match(verdictAt(31, 20).reasons.join(), /run h is on for 11 hours/u);
  // 서버를 더 일찍 만들었으면 서버의 31시간이 먼저다.
  for (const host of [24, 30])
    assert.deepEqual(verdictAt(31, host).reasons, ['the host of run h is on for 31 hours']);
});

test('host times out of order are an error', () => {
  assert.throws(() =>
    costLedger({ runs: [{ ...hostFirst(2, 2), createdAt: after(-1).toISOString() }] }),
  );
  assert.throws(() =>
    costLedger({ runs: [{ ...hostFirst(2, null), deletedAt: after(-1).toISOString() }] }),
  );
  assert.throws(() => costLedger({ runs: [{ ...hostFirst(2, 2), hostCreatedAt: 'x' }] }));
});

test('the ledger names the hours with only the host', () => {
  const text = renderLedger(costLedger({ runs: [hostFirst(20, 2)] }));
  assert.match(text, /서버만 켠 시간: h 20\.00시간\(\$0\.65\)/u);
  assert.match(renderLedger(costLedger({ runs: [hostFirst(20, null)] })), /\| h \| 서버만 \|/u);
  assert.doesNotMatch(renderLedger(costLedger({ runs: [run('a', 2)] })), /서버만/u);
});

test('the ledger prints one row for each run and the verdict', () => {
  const text = renderLedger(costLedger({ runs: [run('a', 2)] }));
  assert.match(
    text,
    /\| a \| 2026-12-28T00:00:00\.000Z \| 2026-12-28T02:00:00\.000Z \| 2\.00 \| \$0\.30 \| \$0\.57 \|/u,
  );
  assert.match(text, /판정: ok/u);
});
