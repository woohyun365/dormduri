// 알림 연결의 글(Engine.IO 4 위의 Socket.IO 5, websocket만)과 끊긴 뒤의 차례. k6 module을 import하지 않아 unit test가 그대로 부른다.
// 차례와 시간은 Web의 apps/web/src/realtime/realtimeConnection.ts와 같다.

const NAMESPACE = '/notifications';
export const NOTIFICATION_EVENT = 'notification.event';
export const PONG = '3';
/** 서버는 연결을 연 바로 뒤에 거절할 수 있다. Web은 이만큼 이어진 뒤에 열린 것으로 본다. */
export const SETTLE_MS = 1_000;
export const CONNECT_TIMEOUT_MS = 10_000;
const STEADY_MS = 60_000;
const RETRY_DELAYS_MS = [2_000, 8_000, 20_000, 60_000];
const REST_MS = 5 * 60_000;

export const joinFrame = (ticket) => `40${NAMESPACE},${JSON.stringify({ ticket })}`;

const OTHER = Object.freeze({ type: 'other' });
const NAMESPACE_FRAMES = { 40: 'joined', 41: 'closed', 44: 'refused' };

/** 받은 글 하나의 뜻. 깨진 글, 다른 namespace의 글, 이 도구가 쓰지 않는 글은 모두 'other'다. */
export function readFrame(data) {
  if (typeof data !== 'string') return OTHER;
  if (data === '2') return { type: 'ping' };
  if (data === '1') return { type: 'closed' };
  if (data.startsWith('0{')) return { type: 'open' };
  const kind = data.slice(0, 2);
  const target = `${NAMESPACE},`;
  if (data.slice(2, 2 + target.length) !== target) return OTHER;
  if (NAMESPACE_FRAMES[kind]) return { type: NAMESPACE_FRAMES[kind] };
  return kind === '42' ? readEvent(data.slice(2 + target.length).replace(/^\d+/u, '')) : OTHER;
}

function readEvent(text) {
  try {
    const [name, body] = JSON.parse(text);
    return typeof name === 'string' ? { type: 'event', name, body } : OTHER;
  } catch {
    return OTHER;
  }
}

/** 처음 보는 알림이면 쓴 때부터 지금까지의 시간(ms)을 주고 id를 seen에 남긴다. 이미 본 알림과 모양이 다른 event는 null이다. */
export function arrivalDelay(event, seen, now) {
  const id = event?.payload?.notification?.id;
  const occurredAt = Date.parse(event?.occurredAt);
  if (event?.schemaVersion !== 2 || typeof id !== 'string' || Number.isNaN(occurredAt)) return null;
  if (seen.has(id)) return null;
  seen.add(id);
  return now - occurredAt;
}

/**
 * 연결이 끊기거나 붙지 못한 뒤 얼마나 기다렸다 다시 붙는지. 다시 붙지 않으면 null이다. heldMs는 연결이 열려 있던 시간(열리지 못했으면
 * null), reason은 서버가 알린 이유, atLeastMs는 서버가 정한 기다림이다.
 */
export function afterLoss({ failures, heldMs, reason, atLeastMs, random }) {
  if (reason === 'RECONSENT_REQUIRED' || reason === 'ACCOUNT_RESTRICTED') return null;
  const before = heldMs !== null && heldMs >= STEADY_MS ? 0 : failures;
  if (reason === 'SESSION_ENDED' && heldMs !== null)
    return { waitMs: 0, failures: before, gaveUp: false };
  const delay = RETRY_DELAYS_MS[before];
  if (delay === undefined) return { waitMs: REST_MS, failures: 0, gaveUp: true };
  return {
    waitMs: Math.max(delay * (0.5 + random), atLeastMs),
    failures: before + 1,
    gaveUp: false,
  };
}
