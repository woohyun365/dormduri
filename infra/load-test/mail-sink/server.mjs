// 부하 시험 환경의 가짜 SESv2 서버(infra/load-test/README.md '가짜 메일 서버'). 표준 library만 쓴다.
// 두 listener를 연다. SES 쪽(8025)은 API가 보내는 요청 넷(SendEmail과 메일 설정 확인의 조회 셋)을 받고, 읽기 쪽(8026)은
// 회차 token이 있는 요청에만 마지막 code와 수를 준다. log와 응답에 주소·code·token을 쓰지 않는다.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SES_PORT = 8025;
export const READER_PORT = 8026;
export const DEFAULT_DELAY_MS = 200;
const MAX_DELAY_MS = 5_000;
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_ADDRESSES = 50_000;
const RUN_ID = /^[a-z0-9]{6,12}$/u;
// 인증 code는 100000~999999의 여섯 자리다(apps/api/src/user/auth). 앞뒤가 숫자면 code가 아니다.
const CODE = /(?<!\d)[1-9]\d{5}(?!\d)/gu;

class RequestError extends Error {
  constructor(status, type) {
    super(type);
    this.status = status;
    this.type = type;
  }
}

/** 시험 주소의 local part 접두. 이 접두가 아닌 주소로 보내는 메일은 받지 않는다. */
export const addressPrefix = (runId) => `lt${runId}-`;

/** 본문에서 code를 하나만 찾는다. 없거나 서로 다른 여섯 자리가 둘 이상이면 null이다. */
export function findCode(text) {
  const codes = new Set(text.match(CODE) ?? []);
  return codes.size === 1 ? [...codes][0] : null;
}

export function createMailSink({
  runId,
  token,
  accessKeyId,
  delayMs = DEFAULT_DELAY_MS,
  log = () => {},
}) {
  if (!RUN_ID.test(runId)) throw new Error('mail sink run id is not valid');
  if (token.length < 32 || !accessKeyId) throw new Error('mail sink secrets are not valid');
  const prefix = addressPrefix(runId);
  const codes = new Map();
  const counts = {
    accepted: 0,
    withoutCode: 0,
    rejectedCredential: 0,
    rejectedRecipient: 0,
    rejectedRequest: 0,
  };
  let delay = delayMs;
  let sequence = 0;

  function acceptMail(body) {
    const to = body?.Destination?.ToAddresses;
    const text = body?.Content?.Simple?.Body?.Text?.Data;
    if (
      !Array.isArray(to) ||
      to.length !== 1 ||
      typeof to[0] !== 'string' ||
      typeof text !== 'string'
    )
      throw new RequestError(400, 'BadRequestException');
    if (body.Destination.CcAddresses?.length || body.Destination.BccAddresses?.length)
      throw new RequestError(400, 'BadRequestException');
    const address = to[0].toLowerCase();
    if (!address.startsWith(prefix) || !/^[a-z0-9.-]+@[a-z0-9.-]+$/u.test(address)) {
      counts.rejectedRecipient += 1;
      throw new RequestError(400, 'MessageRejected');
    }
    counts.accepted += 1;
    sequence += 1;
    const code = findCode(text);
    if (!code) {
      counts.withoutCode += 1;
    } else {
      codes.delete(address);
      codes.set(address, { code, sequence, receivedAt: new Date().toISOString() });
      if (codes.size > MAX_ADDRESSES) codes.delete(codes.keys().next().value);
    }
    return { MessageId: randomUUID() };
  }

  const sesRoutes = [
    [
      'POST',
      /^\/v2\/email\/outbound-emails$/u,
      async (request) => {
        const body = await readJson(request);
        await new Promise((done) => setTimeout(done, delay));
        return acceptMail(body);
      },
    ],
    [
      'GET',
      /^\/v2\/email\/account$/u,
      () => ({ SendingEnabled: true, ProductionAccessEnabled: false }),
    ],
    [
      'GET',
      /^\/v2\/email\/configuration-sets\/[^/]+$/u,
      () => ({ SendingOptions: { SendingEnabled: true } }),
    ],
    ['GET', /^\/v2\/email\/identities\/[^/]+$/u, () => ({ VerifiedForSendingStatus: true })],
  ];

  async function handleSes(request, path) {
    // 회차의 가짜 credential로 서명한 요청만 받는다. 실제 credential이 섞여 들어오면 여기서 드러난다.
    const signature = request.headers.authorization ?? '';
    if (!signature.startsWith(`AWS4-HMAC-SHA256 Credential=${accessKeyId}/`)) {
      counts.rejectedCredential += 1;
      throw new RequestError(403, 'UnrecognizedClientException');
    }
    const route = sesRoutes.find(
      ([method, pattern]) => method === request.method && pattern.test(path),
    );
    if (!route) throw new RequestError(404, 'NotFoundException');
    return route[2](request);
  }

  async function handleReader(request, path) {
    if (!sameToken(request.headers.authorization ?? '', `Bearer ${token}`))
      throw new RequestError(401, 'token-required');
    const target = `${request.method} ${path}`;
    // 회차 id와, 요청이 container publish를 지난 뒤 보이는 보낸 쪽 주소.
    if (target === 'GET /v1/run') return { runId, peer: peerAddress(request) };
    if (target === 'GET /v1/stats')
      return { runId, delayMs: delay, sequence, addresses: codes.size, ...counts };
    if (target === 'PUT /v1/delay') {
      const { delayMs: next } = await readJson(request);
      if (!Number.isInteger(next) || next < 0 || next > MAX_DELAY_MS)
        throw new RequestError(400, 'delay-invalid');
      delay = next;
      return { delayMs: delay };
    }
    // 주소가 URL에 남지 않게 본문으로 받는다. after보다 뒤에 온 code만 준다.
    if (target === 'POST /v1/codes/read') {
      const { address, after = 0 } = await readJson(request);
      if (typeof address !== 'string' || !Number.isInteger(after))
        throw new RequestError(400, 'read-invalid');
      const entry = codes.get(address.toLowerCase());
      if (!entry || entry.sequence <= after) throw new RequestError(404, 'code-not-found');
      return entry;
    }
    throw new RequestError(404, 'not-found');
  }

  const listener = (label, handle) => async (request, response) => {
    try {
      const path = (request.url ?? '/').split('?')[0];
      send(response, 200, await handle(request, path));
    } catch (error) {
      const known = error instanceof RequestError;
      if (label === 'ses' && known && error.type === 'BadRequestException')
        counts.rejectedRequest += 1;
      if (label === 'ses' || !known)
        log({ listener: label, rejected: known ? error.type : 'internal-error' });
      send(
        response,
        known ? error.status : 500,
        { message: known ? error.type : 'internal-error' },
        {
          'x-amzn-errortype': known ? error.type : 'InternalFailure',
        },
      );
    }
  };

  return {
    ses: createServer(listener('ses', handleSes)),
    reader: createServer(listener('reader', handleReader)),
  };
}

function sameToken(actual, expected) {
  const digest = (value) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(actual), digest(expected));
}

function peerAddress(request) {
  return (request.socket.remoteAddress ?? '').replace(/^::ffff:/u, '');
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new RequestError(413, 'BadRequestException');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value && typeof value === 'object') return value;
  } catch {
    // 아래에서 같은 오류로 답한다.
  }
  throw new RequestError(400, 'BadRequestException');
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(JSON.stringify(body));
}

const readSecret = (name) =>
  readFileSync(
    join(process.env.MAIL_SINK_SECRET_DIRECTORY ?? '/run/secrets/mail-sink', name),
    'utf8',
  ).trim();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--health') {
    const response = await fetch(`http://127.0.0.1:${READER_PORT}/v1/run`, {
      headers: { authorization: `Bearer ${readSecret('token')}` },
    });
    process.exitCode = response.ok ? 0 : 1;
  } else {
    const sink = createMailSink({
      runId: process.env.LOAD_TEST_RUN_ID ?? '',
      token: readSecret('token'),
      accessKeyId: readSecret('access-key-id'),
      log: (line) => process.stdout.write(`${JSON.stringify(line)}\n`),
    });
    sink.ses.listen(SES_PORT);
    sink.reader.listen(READER_PORT);
    process.once('SIGTERM', () => process.exit(0));
  }
}
