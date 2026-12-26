import assert from 'node:assert/strict';
import { test } from 'vitest';

import { accountEmail, connectionSettings, enoughMembers, send } from './seed-notifications.mjs';

const START = Date.parse('2026-12-25T03:00:00Z');
/** 기다린 만큼만 가는 시계. 쓰는 데 드는 시간은 write가 더한다. */
const clock = () => {
  let time = START;
  return {
    now: () => time,
    pause: async (ms) => {
      time += Math.max(0, ms);
    },
    pass: (ms) => {
      time += ms;
    },
  };
};
const members = (count) => Array.from({ length: count }, (_, index) => `member-${index}`);
const total = (written) => Object.values(written).reduce((sum, count) => sum + count, 0);

test('the command starts with one in a hundred members missing, as the account stage allows', () => {
  assert.equal(enoughMembers(237, 237), true);
  assert.equal(enoughMembers(235, 237), true);
  assert.equal(enoughMembers(234, 237), false);
  assert.equal(enoughMembers(2, 3), false);
  assert.equal(enoughMembers(0, 0), false);
});

test('every member gets one notification in each interval, spread evenly', async () => {
  const { now, pause } = clock();
  const calls = [];
  const { written, failed } = await send({
    ...{ now, pause, recipients: members(4), intervalSeconds: 120, seconds: 240 },
    write: async (recipient, at) => calls.push([recipient, (at.getTime() - START) / 1000]),
  });
  assert.deepEqual(calls, [
    ['member-0', 0],
    ['member-1', 30],
    ['member-2', 60],
    ['member-3', 90],
    ['member-0', 120],
    ['member-1', 150],
    ['member-2', 180],
    ['member-3', 210],
  ]);
  assert.equal(failed, 0);
  assert.equal(total(written), 8);
  assert.equal(written[START / 1000 + 30], 1);
});

test('notifications are counted by the second they were written, and a slow database is caught up', async () => {
  const { now, pause, pass } = clock();
  let first = true;
  const { written } = await send({
    ...{ now, pause, recipients: members(10), intervalSeconds: 10, seconds: 10 },
    write: async () => {
      pass(first ? 5_000 : 0);
      first = false;
    },
  });
  assert.equal(total(written), 10);
  // 처음 하나가 5초 걸렸고, 밀린 다섯은 바로 이어 쓴다.
  assert.equal(written[START / 1000], 1);
  assert.equal(written[START / 1000 + 5], 5);
});

test('a failed write is counted apart and the next one still goes', async () => {
  const { now, pause } = clock();
  let turn = 0;
  const { written, failed } = await send({
    ...{ now, pause, recipients: members(2), intervalSeconds: 4, seconds: 8 },
    write: async () => {
      turn += 1;
      if (turn === 2) throw new Error('refused');
    },
  });
  assert.equal(failed, 1);
  assert.equal(total(written), 3);
});

test('it ends when it is told to stop', async () => {
  const { now, pause } = clock();
  let count = 0;
  const { written } = await send({
    ...{ now, pause, recipients: members(2), intervalSeconds: 2, seconds: 100 },
    write: async () => {
      count += 1;
    },
    stopped: () => count === 3,
  });
  assert.equal(total(written), 3);
});

test('the recipient address is the one the account stage made', () => {
  assert.equal(
    accountEmail({ runId: 'run001', serial: '3', account: '799' }),
    'ltrun001-0300799@kangwon.ac.kr',
  );
});

test('the migration URL is read with the certificate and the host name checked', () => {
  const { connectionString } = connectionSettings(
    'postgresql://user:pass@db.example:5432/dormduri?sslmode=require&sslcert=/etc/ca.pem&sslaccept=strict',
  );
  const { searchParams, host } = new URL(connectionString);
  assert.equal(host, 'db.example:5432');
  assert.deepEqual(Object.fromEntries(searchParams), {
    sslmode: 'verify-full',
    sslrootcert: '/etc/ca.pem',
  });
});

test.each([
  'postgresql://user:pass@db.example/dormduri',
  'postgresql://user:pass@db.example/dormduri?sslmode=require',
  'postgresql://user:pass@db.example/dormduri?sslmode=require&sslcert=/etc/ca.pem',
])('a URL that would not check the server is refused without showing it (%#)', (url) => {
  assert.throws(
    () => connectionSettings(url),
    (error) => /certificate/u.test(error.message) && !error.message.includes('pass'),
  );
});
