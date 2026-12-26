// Realtime 연결 smoke helper: 실제 HTTP upgrade를 하는 작은 server를 띄워 허용 Origin의 101(과 namespace 입장)과 허용 밖 Origin의
// 400을 짝으로 본다. 실제 API의 400 본문은 apps/api의 realtime-proxy-boundary.spec.ts가 지킨다.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { afterEach, test } from 'vitest';

import {
  checkRealtimeConnection,
  FOREIGN_ORIGIN,
  openRealtimeNamespace,
  requestRealtimeUpgrade,
} from './realtime-smoke.mjs';

const WEB_ORIGIN = 'https://web.example';
const NAMESPACE = '/notifications';
const TICKET = 'T'.repeat(43);
const SETTLE_MS = 100;
const servers = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    // closeAllConnections() leaves upgraded sockets open, so close() would wait for them.
    for (const socket of server.upgraded) socket.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

// 짧은 text frame만 쓴다: server → client는 mask가 없고 client → server는 4 byte mask가 있다.
const frame = (text) =>
  Buffer.concat([Buffer.from([0x81, Buffer.byteLength(text)]), Buffer.from(text)]);
function unmask(data) {
  const length = data[1] & 0x7f;
  assert.ok(length < 126, 'the test server reads short frames only');
  const mask = data.subarray(2, 6);
  return Buffer.from(data.subarray(6, 6 + length).map((byte, i) => byte ^ mask[i % 4])).toString();
}

// late: 실제 server처럼 namespace 연결에 먼저 답하고 그 뒤에 ticket을 확인한다. 값은 거부할 때 보내는 packet이고, 빈 값이면 말없이
// 끊는다.
async function startServer({ allowed = [WEB_ORIGIN], silent = false, late } = {}) {
  const seen = [];
  const server = createServer((_request, response) => response.writeHead(404).end());
  server.upgraded = new Set();
  server.on('upgrade', (request, socket) => {
    server.upgraded.add(socket);
    seen.push({
      origin: request.headers.origin,
      url: request.url,
      cookie: request.headers.cookie,
    });
    if (silent) return;
    if (!allowed.includes(request.headers.origin)) {
      socket.end(
        'HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 9\r\n\r\nForbidden',
      );
      return;
    }
    const accept = createHash('sha1')
      .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest('base64');
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    socket.on('error', () => undefined);
    socket.write(frame('0{"sid":"engine"}'));
    socket.once('data', (data) => {
      const connect = unmask(data);
      const admitted = connect === `40${NAMESPACE},{"ticket":"${TICKET}"}`;
      if (late !== undefined) {
        socket.write(frame(`40${NAMESPACE},{"sid":"s"}`));
        if (admitted) return;
        if (late) socket.write(frame(late));
        setTimeout(() => socket.end(), 10);
        return;
      }
      socket.write(
        frame(
          admitted ? `40${NAMESPACE},{"sid":"s"}` : `44${NAMESPACE},{"message":"UNAUTHORIZED"}`,
        ),
      );
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { seen, socketOrigin: `http://127.0.0.1:${server.address().port}` };
}

test('an allowed Origin opens the socket and its ticket enters the namespace', async () => {
  const { seen, socketOrigin } = await startServer();
  const base = { socketOrigin, webOrigin: WEB_ORIGIN, namespace: NAMESPACE, settleMs: SETTLE_MS };

  assert.equal(await openRealtimeNamespace({ ...base, ticket: TICKET }), 'admitted');
  assert.equal(await openRealtimeNamespace({ ...base, ticket: 'X'.repeat(43) }), 'refused');
  assert.deepEqual(
    seen.map(({ origin, url, cookie }) => ({ origin, url, cookie })),
    Array.from({ length: 2 }, () => ({
      origin: WEB_ORIGIN,
      url: '/socket.io/?EIO=4&transport=websocket',
      cookie: undefined,
    })),
  );
});

// server는 40으로 답한 뒤에 ticket을 확인한다(apps/api의 realtime-gateway.base.ts). 40만 보고 입장으로 세면 틀린 ticket도 통과한다.
test.each([
  ['an error event', `42${NAMESPACE},["realtime.error",{"code":"UNAUTHORIZED"}]`],
  ['a namespace disconnect', `41${NAMESPACE},`],
  ['a dropped socket', ''],
])('a ticket refused after the namespace answer, by %s, is not an admission', async (_by, late) => {
  const { socketOrigin } = await startServer({ late });
  const base = { socketOrigin, webOrigin: WEB_ORIGIN, namespace: NAMESPACE, settleMs: SETTLE_MS };

  assert.equal(await openRealtimeNamespace({ ...base, ticket: 'X'.repeat(43) }), 'refused');
  assert.equal(await openRealtimeNamespace({ ...base, ticket: TICKET }), 'admitted');
});

test('a refused Origin is read as its status and body, and the same request with an allowed Origin answers 101', async () => {
  const { socketOrigin } = await startServer();

  assert.deepEqual(await requestRealtimeUpgrade({ socketOrigin, webOrigin: FOREIGN_ORIGIN }), {
    status: 400,
    body: 'Forbidden',
  });
  assert.deepEqual(await requestRealtimeUpgrade({ socketOrigin, webOrigin: WEB_ORIGIN }), {
    status: 101,
    body: '',
  });
  assert.equal(
    await openRealtimeNamespace({
      socketOrigin,
      webOrigin: FOREIGN_ORIGIN,
      namespace: NAMESPACE,
      ticket: TICKET,
    }),
    'closed',
  );
});

test('the pair passes only when the Web origin is let in and another origin is not', async () => {
  const check = (server) =>
    checkRealtimeConnection({
      socketOrigin: server.socketOrigin,
      webOrigin: WEB_ORIGIN,
      namespace: NAMESPACE,
      ticket: TICKET,
      timeoutMs: 1000,
      settleMs: SETTLE_MS,
    });
  assert.deepEqual(await check(await startServer()), [
    { step: 'allowed-origin', problem: null },
    { step: 'foreign-origin', problem: null },
  ]);
  assert.deepEqual(await check(await startServer({ allowed: [] })), [
    { step: 'allowed-origin', problem: 'closed' },
    { step: 'foreign-origin', problem: null },
  ]);
  assert.deepEqual(await check(await startServer({ allowed: [WEB_ORIGIN, FOREIGN_ORIGIN] })), [
    { step: 'allowed-origin', problem: null },
    { step: 'foreign-origin', problem: 'status 101' },
  ]);
});

test('no answer ends at the timeout, and a result carries neither the ticket nor an address', async () => {
  const server = await startServer({ silent: true });
  const results = await checkRealtimeConnection({
    socketOrigin: server.socketOrigin,
    webOrigin: WEB_ORIGIN,
    namespace: NAMESPACE,
    ticket: TICKET,
    timeoutMs: 200,
  });
  assert.deepEqual(results, [
    { step: 'allowed-origin', problem: 'timeout' },
    { step: 'foreign-origin', problem: 'timeout' },
  ]);

  const unreachable = await checkRealtimeConnection({
    socketOrigin: 'http://127.0.0.1:1',
    webOrigin: WEB_ORIGIN,
    namespace: NAMESPACE,
    ticket: TICKET,
    timeoutMs: 1000,
  });
  assert.deepEqual(unreachable, [
    { step: 'allowed-origin', problem: 'closed' },
    { step: 'foreign-origin', problem: 'unreachable' },
  ]);
});
