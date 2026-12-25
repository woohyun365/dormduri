// API 전환 시험의 stub API(api-rollout-smoke.mjs가 image로 만든다). 전환이 기대하는 것만 흉내 낸다: 준비 확인, 활성 문서 묶음, 작업 잠금과
// 그 metric, SIGUSR2로 작업 넘기기, 실시간 socket. 작업 잠금은 lock.mjs와의 연결이 쥔다(실제 API의 LISTEN 연결 자리).
import { readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';

const version = process.env.STUB_VERSION;
const token = readFileSync('/run/secrets/dormduri-api/METRICS_BEARER_TOKEN', 'utf8').trim();
const sockets = new Set();
let held = false;
let lock = null;

function join() {
  lock = net.connect(7000, 'lock');
  lock.on('data', () => (held = true));
  lock.on('error', () => {});
  lock.on('close', () => (held = false));
}
process.on('SIGUSR2', () => {
  // A job in progress ends before the lock is free.
  setTimeout(() => {
    lock.destroy();
    setTimeout(join, 90_000).unref();
  }, 1_000);
});

const json = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};
const server = http.createServer((request, response) => {
  if (request.url === '/health/ready') return json(response, 200, { status: 'ok' });
  if (request.url === '/internal/metrics') {
    if (request.headers.authorization !== `Bearer ${token}`) return json(response, 401, {});
    response.writeHead(held ? 200 : 404);
    return response.end(held ? 'api_background_job_lock_held 1\n' : '');
  }
  const answer = () =>
    json(response, 200, { privacyPolicy: { id: 'p' }, termsOfService: { id: 't' }, version });
  if (request.url === '/api/slow') return setTimeout(answer, 3_000);
  return answer();
});
server.on('upgrade', (request, socket) => {
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n',
  );
  sockets.add(socket);
  const beat = setInterval(() => socket.write('.'), 500);
  socket.on('error', () => {});
  socket.on('close', () => {
    clearInterval(beat);
    sockets.delete(socket);
  });
});
process.on('SIGTERM', () => {
  for (const socket of sockets) socket.destroy();
  server.close(() => process.exit(0));
});

writeFileSync('/tmp/pid', String(process.pid));
join();
setTimeout(() => server.listen(4000), 1_000);
