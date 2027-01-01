// 방문자 자리에서 배포 내내 공개 port로 요청을 보낸다: 화면(120ms마다, 방문자별 요청 한도 아래)과 BFF(50ms마다)는 매번 새 연결로,
// 실시간 socket 하나는 열어 둔 채로. host network에서 돌아 실제 방문자처럼 host가 publish한 port를 지난다. /control/stop 파일이 생기면
// 남은 요청을 기다린 뒤 결과를 한 줄로 낸다.
import { existsSync } from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';

const port = Number(process.env.PORT);
const target = { host: '127.0.0.1', port, servername: 'dormduri.com', rejectUnauthorized: false };
const started = Date.now();
const result = { sent: 0, failed: [], versions: [], socket: { opened: 0, closed: 0, refused: 0 } };
const pending = new Set();
let stopping = false;
let openSocket = null;

function send(path) {
  const from = Date.now() - started;
  result.sent += 1;
  const done = new Promise((resolve) => {
    const fail = (status) => {
      result.failed.push({ path, from, to: Date.now() - started, status });
      resolve();
    };
    const request = https.get(
      { ...target, path, headers: { host: 'dormduri.com' }, agent: false, timeout: 5_000 },
      (response) => {
        response.resume();
        response.on('error', (error) => fail(error.code));
        response.on('end', () => {
          if (response.statusCode !== 200) return fail(response.statusCode);
          const version = response.headers['x-stub-version'];
          if (!result.versions.includes(version)) result.versions.push(version);
          return resolve();
        });
      },
    );
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', (error) => fail(error.code ?? error.message));
  });
  pending.add(done);
  void done.then(() => pending.delete(done));
}

function connect() {
  let upgraded = false;
  const socket = tls.connect(target, () =>
    socket.write(
      'GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\nHost: dormduri.com\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\nSec-WebSocket-Version: 13\r\n\r\n',
    ),
  );
  openSocket = socket;
  socket.on('data', (chunk) => {
    if (upgraded || !String(chunk).startsWith('HTTP/1.1 101')) return;
    upgraded = true;
    result.socket.opened += 1;
  });
  socket.on('error', () => {});
  socket.on('close', () => {
    if (stopping) return;
    result.socket[upgraded ? 'closed' : 'refused'] += 1;
    setTimeout(connect, 200);
  });
}

connect();
const timers = [setInterval(send, 120, '/terms'), setInterval(send, 50, '/api/entry')];
console.log('ready');
setInterval(async () => {
  if (stopping || !existsSync('/control/stop')) return;
  stopping = true;
  timers.forEach(clearInterval);
  await Promise.all(pending);
  openSocket.destroy();
  console.log(JSON.stringify(result));
  process.exit(0);
}, 100);
