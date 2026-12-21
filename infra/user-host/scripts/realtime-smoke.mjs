// 실시간 socket 연결 smoke helper: 허용 Origin은 연결되고(101, ticket으로 namespace 입장) 허용 밖 Origin은 거부되는지(400)를 짝으로
// 본다. 의존성 없는 Node module이고 배포 단계에는 아직 넣지 않았다(공개 경로가 '준비 중'이다). 결과에는 단계 이름과 분류만 담고
// ticket·주소·응답 header를 담지 않는다.
import { randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

const SOCKET_PATH = '/socket.io/?EIO=4&transport=websocket';
export const DEFAULT_TIMEOUT_MS = 10_000;
// 허용 목록에 있을 수 없는 origin(.invalid는 등록할 수 없는 이름이다).
export const FOREIGN_ORIGIN = 'https://realtime-smoke.invalid';

/**
 * 브라우저처럼 WebSocket을 열고 ticket으로 namespace에 들어간다. Node의 전역 WebSocket은 브라우저와 달리 Origin을 스스로 붙이지
 * 않으므로 headers로 준다. 결과: admitted(입장), refused(연결 뒤 ticket 거부), closed(연결 안 됨), timeout.
 */
export function openRealtimeNamespace({
  socketOrigin,
  webOrigin,
  namespace,
  ticket,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const url = new URL(SOCKET_PATH, socketOrigin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url, { headers: { Origin: webOrigin } });
  return new Promise((resolve) => {
    const finish = (outcome) => {
      clearTimeout(timer);
      resolve(outcome);
      socket.close();
    };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);
    socket.addEventListener('error', () => finish('closed'));
    socket.addEventListener('close', () => finish('closed'));
    // Engine.IO packet: 0은 연결 열림, 2는 ping. Socket.IO packet: 40은 namespace 연결, 44는 그 거부.
    socket.addEventListener('message', ({ data }) => {
      if (data.startsWith('0')) socket.send(`40${namespace},${JSON.stringify({ ticket })}`);
      else if (data === '2') socket.send('3');
      else if (data.startsWith(`40${namespace},`)) finish('admitted');
      else if (data.startsWith(`44${namespace},`)) finish('refused');
    });
  });
}

/**
 * 같은 upgrade 요청을 HTTP로 보내 status와 본문을 읽는다. WebSocket API는 거부 status를 알려 주지 않는다. 응답이 없으면 status는
 * null이고 failure가 timeout이나 unreachable이다.
 */
export function requestRealtimeUpgrade({
  socketOrigin,
  webOrigin,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const url = new URL(SOCKET_PATH, socketOrigin);
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
  return new Promise((resolve) => {
    const finish = (result) => {
      clearTimeout(timer);
      resolve(result);
      request.destroy();
    };
    const request = send(url, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        Origin: webOrigin,
      },
    });
    const timer = setTimeout(() => finish({ status: null, failure: 'timeout' }), timeoutMs);
    request.on('upgrade', (response, socket) => {
      socket.destroy();
      finish({ status: response.statusCode, body: '' });
    });
    request.on('response', (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => finish({ status: response.statusCode, body: body.trim() }));
    });
    request.on('error', () => finish({ status: null, failure: 'unreachable' }));
    request.end();
  });
}

/** 두 단계의 결과. problem이 null이면 통과다. 거부는 API Origin 검사의 400만 인정한다(ingress '준비 중' 503·404는 실패). */
export async function checkRealtimeConnection({
  socketOrigin,
  webOrigin,
  namespace,
  ticket,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const allowed = await openRealtimeNamespace({
    socketOrigin,
    webOrigin,
    namespace,
    ticket,
    timeoutMs,
  });
  const foreign = await requestRealtimeUpgrade({
    socketOrigin,
    webOrigin: FOREIGN_ORIGIN,
    timeoutMs,
  });
  return [
    { step: 'allowed-origin', problem: allowed === 'admitted' ? null : allowed },
    {
      step: 'foreign-origin',
      problem:
        foreign.status === 400 && foreign.body === 'Forbidden'
          ? null
          : (foreign.failure ?? `status ${foreign.status}`),
    },
  ];
}
