import { describe, expect, it } from 'vitest';

import { afterLoss, arrivalDelay, joinFrame, readFrame } from './socket-frames.js';

const ID = '3f2b8c1e-0a4d-4e8e-9f0a-1b2c3d4e5f60';
const OCCURRED_AT = '2026-12-25T03:00:00.000Z';
const event = (body: unknown, name = 'notification.event') =>
  `42/notifications,${JSON.stringify([name, body])}`;
const arrival = (more = {}) => ({
  schemaVersion: 2,
  eventId: ID,
  eventType: 'notification.created',
  occurredAt: OCCURRED_AT,
  payload: { notification: { id: ID } },
  ...more,
});

describe('알림 연결의 글', () => {
  it('연결에 필요한 글을 읽고 쓴다', () => {
    expect(readFrame('0{"sid":"a","pingInterval":25000}')).toEqual({ type: 'open' });
    expect(readFrame('2')).toEqual({ type: 'ping' });
    expect(readFrame('40/notifications,{"sid":"b"}')).toEqual({ type: 'joined' });
    expect(readFrame('41/notifications,')).toEqual({ type: 'closed' });
    expect(readFrame('1')).toEqual({ type: 'closed' });
    expect(readFrame('44/notifications,{"message":"Invalid"}')).toEqual({ type: 'refused' });
    expect(joinFrame('secret')).toBe('40/notifications,{"ticket":"secret"}');
  });

  it('event는 이름과 내용을 준다', () => {
    expect(readFrame(event(arrival()))).toEqual({
      type: 'event',
      name: 'notification.event',
      body: arrival(),
    });
    expect(readFrame('42/notifications,7["realtime.error",{"code":"A"}]')).toEqual({
      type: 'event',
      name: 'realtime.error',
      body: { code: 'A' },
    });
  });

  it.each([
    ['깨진 JSON', '42/notifications,["notification.event",{'],
    ['배열이 아닌 event', '42/notifications,{"a":1}'],
    ['이름 없는 event', '42/notifications,[]'],
    ['다른 namespace의 event', '42/chat,["notification.event",{}]'],
    ['다른 namespace의 참가', '40/chat,{"sid":"b"}'],
    ['기본 namespace의 참가', '40{"sid":"b"}'],
    ['이름이 이 namespace로 시작하는 다른 namespace', '41/notifications-old,'],
    ['빈 글', ''],
    ['쉬는 글', '6'],
  ])('%s은 모르는 글이다', (_, data) => {
    expect(readFrame(data)).toEqual({ type: 'other' });
  });

  it('글이 아닌 것도 모르는 글이다', () => {
    expect(readFrame(new ArrayBuffer(2))).toEqual({ type: 'other' });
  });
});

describe('도착 지연', () => {
  const now = Date.parse(OCCURRED_AT) + 340;

  it('같은 알림은 id로 한 번만 센다', () => {
    const seen = new Set<string>();
    expect(arrivalDelay(arrival(), seen, now)).toBe(340);
    expect(arrivalDelay(arrival({ eventId: 'another' }), seen, now + 50)).toBeNull();
    const second = arrival({ payload: { notification: { id: 'second' } } });
    expect(arrivalDelay(second, seen, now)).toBe(340);
  });

  it.each([
    ['다른 판', { schemaVersion: 1 }],
    ['시각 없음', { occurredAt: undefined }],
    ['읽지 못하는 시각', { occurredAt: 'soon' }],
    ['알림 없음', { payload: {} }],
  ])('%s은 세지 않는다', (_, more) => {
    const seen = new Set<string>();
    expect(arrivalDelay(arrival(more), seen, now)).toBeNull();
    expect(seen.size).toBe(0);
  });
});

describe('끊긴 뒤', () => {
  const lost = { failures: 0, heldMs: null, reason: null, atLeastMs: 0, random: 0.5 };

  it('2·8·20·60초 뒤에 다시 붙고 네 번 실패하면 5분 쉰다', () => {
    const waits = [0, 1, 2, 3, 4].map((failures) => afterLoss({ ...lost, failures }));
    expect(waits).toEqual([
      { waitMs: 2_000, failures: 1, gaveUp: false },
      { waitMs: 8_000, failures: 2, gaveUp: false },
      { waitMs: 20_000, failures: 3, gaveUp: false },
      { waitMs: 60_000, failures: 4, gaveUp: false },
      { waitMs: 300_000, failures: 0, gaveUp: true },
    ]);
  });

  it('기다림은 절반에서 한 배 반까지 흩고, 서버가 정한 시간보다 짧지 않다', () => {
    expect(afterLoss({ ...lost, random: 0 })?.waitMs).toBe(1_000);
    expect(afterLoss({ ...lost, random: 1 })?.waitMs).toBe(3_000);
    expect(afterLoss({ ...lost, atLeastMs: 42_000 })?.waitMs).toBe(42_000);
  });

  it('60초 이어진 연결이 끊기면 첫 실패로 센다', () => {
    expect(afterLoss({ ...lost, failures: 3, heldMs: 60_000 })?.failures).toBe(1);
    expect(afterLoss({ ...lost, failures: 3, heldMs: 59_999 })?.failures).toBe(4);
  });

  it('session이 끝나면 바로 한 번 다시 붙고, 재동의·제한이면 붙지 않는다', () => {
    expect(afterLoss({ ...lost, heldMs: 100, reason: 'SESSION_ENDED' })).toEqual({
      waitMs: 0,
      failures: 0,
      gaveUp: false,
    });
    // 열리지 못한 연결의 session 끝은 보통 실패와 같다. 아니면 쉬지 않고 되풀이한다.
    expect(afterLoss({ ...lost, reason: 'SESSION_ENDED' })?.waitMs).toBe(2_000);
    for (const reason of ['RECONSENT_REQUIRED', 'ACCOUNT_RESTRICTED'])
      expect(afterLoss({ ...lost, heldMs: 100, reason })).toBeNull();
  });
});
