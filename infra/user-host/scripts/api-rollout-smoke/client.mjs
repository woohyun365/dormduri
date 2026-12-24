// Web container 자리에서 전환 내내 요청을 보낸다: private listener로 짧은 요청(50ms마다)과 3초 걸리는 요청(500ms마다, SLOW=1),
// 공개 listener로 실시간 socket 하나(SOCKET=1). /smoke/stop 파일이 생기면 남은 요청을 기다린 뒤 결과를 한 줄로 낸다.
import { existsSync } from 'node:fs';
import http from 'node:http';
import tls from 'node:tls';

const started = Date.now();
const at = () => Date.now() - started;
const accepted = new Set((process.env.ACCEPT ?? '200').split(',').map(Number));
const result = {
  sent: 0,
  failed: [],
  versions: [],
  last: null,
  socket: { opened: 0, refused: 0, closed: 0 },
};
const pending = new Set();
let stopping = false;

function send(path) {
  const from = at();
  const index = (result.sent += 1);
  const done = new Promise((resolve) => {
    const request = http.get(
      {
        host: 'ingress',
        port: 8081,
        path,
        agent: false,
        timeout: 20_000,
        // The API counts requests per caller address, so each request is another caller.
        headers: { 'x-forwarded-for': `100.64.${(index >> 8) & 255}.${index & 255}` },
      },
      (response) => {
        let body = '';
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => {
          if (!accepted.has(response.statusCode))
            result.failed.push({ path, from, to: at(), status: response.statusCode });
          else if (path !== '/api/slow') {
            const { version } = JSON.parse(body);
            if (!version) return resolve();
            // Two workers answer for a moment around a reload, so only the first answer of each version is in order.
            if (!result.versions.includes(version)) result.versions.push(version);
            result.last = version;
          }
          resolve();
        });
      },
    );
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', (error) => {
      result.failed.push({ path, from, to: at(), status: error.code ?? error.message });
      resolve();
    });
  });
  pending.add(done);
  void done.then(() => pending.delete(done));
}

function openSocket() {
  if (stopping) return;
  let upgraded = false;
  const socket = tls.connect(
    { host: 'ingress', port: 8443, servername: 'dormduri.com', rejectUnauthorized: false },
    () =>
      socket.write(
        'GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\nHost: dormduri.com\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\nSec-WebSocket-Version: 13\r\n\r\n',
      ),
  );
  socket.on('data', (chunk) => {
    if (upgraded) return;
    upgraded = String(chunk).startsWith('HTTP/1.1 101');
    if (upgraded) result.socket.opened += 1;
  });
  socket.on('error', () => {});
  socket.on('close', () => {
    if (stopping) return;
    result.socket[upgraded ? 'closed' : 'refused'] += 1;
    setTimeout(openSocket, 200);
  });
}

const timers = [setInterval(send, 50, '/api/legal/documents/active-bundle')];
if (process.env.SLOW === '1') timers.push(setInterval(send, 500, '/api/slow'));
if (process.env.SOCKET === '1') openSocket();
setInterval(async () => {
  if (stopping || !existsSync('/smoke/stop')) return;
  stopping = true;
  timers.forEach(clearInterval);
  await Promise.all(pending);
  console.log(JSON.stringify(result));
  process.exit(0);
}, 200);
