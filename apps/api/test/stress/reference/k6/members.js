// 섞음의 회원 한 명. 로그인해 알림 연결을 쥐고, 화면을 읽고, 끊기면 Web과 같은 차례로 다시 붙는다. 연결을 쥔 가상 사용자가 sleep()이나
// 기다리는 요청을 부르면 ping에 답하지 못해 서버가 끊으므로, 여기서는 timer와 ask만 쓴다.
import { Counter, Trend } from 'k6/metrics';
import { WebSocket } from 'k6/websockets';
import exec from 'k6/execution';

import {
  CONNECT_TIMEOUT_MS,
  NOTIFICATION_EVENT,
  PONG,
  SETTLE_MS,
  afterLoss,
  arrivalDelay,
  joinFrame,
  readFrame,
} from '../socket-frames.js';
import { memberAccount, paceOf } from '../stages.js';
import { ORIGIN, SOCKET_URL, ask, dropAccessCookie, poolMember, run } from './client.js';

/** 알림을 쓴 때부터 회원이 받은 때까지. 받은 시각에서 이 값을 빼면 쓴 시각이다. */
const arrivals = new Trend('arrival_ms', true);
/** 연결의 사건: attempt, opened, failed(열리기 전), lost(열린 뒤), gave-up(네 번 실패), ended(다시 붙지 않음). */
const connections = new Counter('connection');

const RENEW_MS = 10 * 60_000;
const LOGIN_RETRY_MS = 10_000;
/** 서버의 ping 간격 25초와 답을 기다리는 20초. 이만큼 아무 글이 없으면 끊긴 것으로 본다. */
const SILENCE_MS = 45_000;
const pace = paceOf(run);

const readList = (request) =>
  request(() => ask('GET', '/api/notifications?filter=ALL', 'member-notifications'));
const readUnread = (request) =>
  request(() => ask('GET', '/api/notifications/unread-count', 'member-unread'));
const SCREENS = [
  readList,
  (request) => request(() => ask('GET', '/api/notices?limit=20', 'member-notices')),
  (request) => request(() => ask('GET', '/api/notices/banner', 'member-notice-banner')),
  (request) => request(() => ask('GET', '/api/users/me', 'member-profile')),
  (request) => request(() => ask('GET', '/api/support/tickets', 'member-inquiries')),
];

/** index(0부터)번째 회원으로 단계가 끝날 때까지 산다. */
export async function member(index) {
  const until = exec.scenario.startTime + run.seconds * 1_000;
  const left = () => until - Date.now();
  const pause = (ms) => new Promise((done) => setTimeout(done, Math.max(0, Math.min(ms, left()))));
  // 한 회원의 요청은 차례로 보낸다. session을 갱신하는 동안 다른 요청이 옛 cookie로 나가지 않는다.
  let last = Promise.resolve();
  const request = (send) => (last = last.then(send, send));
  const seen = new Set();
  let connection = 0;
  const count = (event, reason = '') =>
    connections.add(1, {
      event,
      reason,
      member: String(index),
      connection: String(connection),
    });

  await pause((index / pace.loginsPerSecond) * 1_000);
  if (!(await enter())) return;
  await Promise.all([stayConnected(), readScreens(), renewSession()]);

  async function enter() {
    const { email, password } = poolMember(memberAccount(index));
    while (left() > 0) {
      const { outcome } = await request(() =>
        ask('POST', '/api/auth/login', 'prepare-login', { email, password, rememberMe: false }),
      );
      if (outcome === 'ok') return true;
      await pause(LOGIN_RETRY_MS);
    }
    return false;
  }

  async function readScreens() {
    const gap = (pace.roundSeconds / pace.screens) * 1_000;
    const startedAt = Date.now();
    for (let turn = 1; ; turn += 1) {
      await pause(startedAt + turn * gap - Date.now());
      if (left() <= 0) return;
      void SCREENS[(turn - 1) % pace.screens](request);
      if (pace.unreadPerScreen) void readUnread(request);
    }
  }

  async function renewSession() {
    for (;;) {
      await pause(RENEW_MS);
      if (left() <= 0) return;
      await request(() => {
        dropAccessCookie();
        return ask('POST', '/api/auth/session/resolve', 'member-renew');
      });
    }
  }

  async function stayConnected() {
    let failures = 0;
    while (left() > 0) {
      const loss = await connectOnce();
      if (left() <= 0) return;
      const next = loss && afterLoss({ ...loss, failures, random: Math.random() });
      if (!next) return count('ended');
      if (next.gaveUp) count('gave-up');
      failures = next.failures;
      await pause(next.waitMs);
    }
  }

  /** ticket을 받아 연결 하나를 열고, 끊길 때까지 쥔다. 로그인하지 않은 것으로 답하면 null이다. */
  async function connectOnce() {
    const answer = await request(() => ask('POST', '/api/realtime/tickets', 'member-ticket'));
    if (answer.outcome === 'ok') return hold(answer.body.ticket);
    if (answer.status === 401 || answer.status === 403) return null;
    const atLeastMs = (Number(answer.headers['Retry-After']) || 0) * 1_000;
    return { heldMs: null, reason: null, atLeastMs };
  }

  function hold(ticket) {
    connection += 1;
    count('attempt');
    return new Promise((done) => {
      const socket = new WebSocket(SOCKET_URL, null, {
        headers: { Origin: ORIGIN },
        tags: { name: 'member-socket' },
      });
      let openedAt = null;
      let frameAt = Date.now();
      let refusal = null;
      let notice = null;
      let atLeastMs = 0;
      let settling = null;
      let finished = false;
      const limit = setTimeout(() => finish('connect-timeout'), CONNECT_TIMEOUT_MS);
      const ending = setTimeout(() => finish('stage-end'), Math.max(0, left()));
      const silence = setInterval(() => {
        if (Date.now() - frameAt > SILENCE_MS) finish('silence');
      }, 5_000);

      function finish(how) {
        if (finished) return;
        finished = true;
        for (const timer of [limit, ending, settling]) clearTimeout(timer);
        clearInterval(silence);
        socket.close();
        if (left() > 0) count(openedAt === null ? 'failed' : 'lost', notice ?? refusal ?? how);
        done({
          heldMs: openedAt === null ? null : Date.now() - openedAt,
          reason: notice,
          atLeastMs,
        });
      }

      function settled() {
        openedAt = Date.now();
        count('opened');
        void readUnread(request);
        void readList(request);
      }

      function take({ name, body }) {
        if (name === NOTIFICATION_EVENT) {
          const delay = arrivalDelay(body, seen, Date.now());
          if (delay !== null)
            arrivals.add(delay, { member: String(index), connection: String(connection) });
          void readUnread(request);
        } else if (name === 'realtime.error') {
          refusal = body?.code ?? 'realtime-error';
          atLeastMs = (Number(body?.retryAfterSeconds) || 0) * 1_000;
        } else if (name === 'realtime.disconnect') notice = body?.reason ?? null;
      }

      socket.onmessage = ({ data }) => {
        if (finished) return;
        frameAt = Date.now();
        const frame = readFrame(data);
        if (frame.type === 'ping') socket.send(PONG);
        else if (frame.type === 'open') socket.send(joinFrame(ticket));
        else if (frame.type === 'joined') {
          clearTimeout(limit);
          settling = setTimeout(settled, SETTLE_MS);
        } else if (frame.type === 'event') take(frame);
        else if (frame.type === 'refused' || frame.type === 'closed') finish(frame.type);
      };
      socket.onerror = () => finish('socket-error');
      socket.onclose = () => finish('socket-closed');
    });
  }
}
