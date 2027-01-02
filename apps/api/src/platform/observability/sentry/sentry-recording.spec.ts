import { fork, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { io } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The SDK instruments modules while Node loads them, so each test runs the probe app in its own process with the
// same `--import` order as the production image, and this process plays Sentry and an outside service.
const PROBE_APP = fileURLToPath(
  new URL('../../../../test/support/observability/sentry-probe-app.ts', import.meta.url),
);
const INSTRUMENT = new URL('../../../instrument.ts', import.meta.url).href;
const TS_LOADER = new URL('../../../../test/support/ts-esm-loader.mjs', import.meta.url).href;

const TRACE_ID = 'a'.repeat(32);
const PRIVATE_HEADERS = {
  cookie: 'session=secret',
  authorization: 'Bearer secret',
  'x-forwarded-for': '203.0.113.7',
  'user-agent': 'private-data-agent',
};
const PRIVATE_VALUES =
  /secret|private-data|member@example|member-42|203\.0\.113|SELECT|127\.0\.0\.1/u;
const SDK_ATTRIBUTES = [
  'sentry.environment',
  'sentry.op',
  'sentry.origin',
  'sentry.release',
  'sentry.sdk.name',
  'sentry.sdk.version',
  'sentry.segment.id',
  'sentry.segment.name',
  'sentry.trace_lifecycle',
];

interface SpanRecord {
  trace_id: string;
  span_id: string;
  name: string;
  is_segment: boolean;
  attributes: Record<string, { value: unknown }>;
}
interface EventRecord {
  level: string;
  release: string;
  environment: string;
  transaction?: string;
  user: unknown;
  contexts: { trace?: { trace_id: string; span_id: string } };
  exception: { values: { type: string; value: string; stacktrace: { frames: object[] } }[] };
  debug_meta?: unknown;
}

describe('API Sentry SDK 기록', { timeout: 60_000 }, () => {
  let sentry: Server;
  let sentryOrigin: string;
  let probe: ChildProcess | undefined;
  let envelopes: string[];
  let outgoing: IncomingHttpHeaders[];
  let stdout: string;

  const items = (type: string): unknown[] =>
    envelopes.flatMap((envelope) => {
      const lines = envelope.split('\n').filter(Boolean).slice(1);
      return lines.flatMap((line, index) =>
        index % 2 === 0 && (JSON.parse(line) as { type: string }).type === type
          ? [JSON.parse(lines[index + 1] ?? 'null') as unknown]
          : [],
      );
    });
  const events = () => items('event') as EventRecord[];
  const spans = () => (items('span') as { items: SpanRecord[] }[]).flatMap((item) => item.items);

  beforeEach(async () => {
    envelopes = [];
    outgoing = [];
    sentry = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const body = Buffer.concat(chunks);
        if (request.url?.startsWith('/api/1/envelope/')) {
          const gzip = request.headers['content-encoding'] === 'gzip';
          envelopes.push((gzip ? gunzipSync(body) : body).toString());
        } else {
          outgoing.push(request.headers);
        }
        response.end('{}');
      });
    });
    await new Promise<void>((resolve) => sentry.listen(0, '127.0.0.1', resolve));
    sentryOrigin = `127.0.0.1:${(sentry.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    probe?.kill('SIGKILL');
    sentry.closeAllConnections();
    await new Promise((resolve) => sentry.close(resolve));
  });

  async function startProbe(env: Record<string, string>): Promise<string> {
    const child = fork(PROBE_APP, {
      execArgv: ['--no-deprecation', '--import', TS_LOADER, '--import', INSTRUMENT],
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        SENTRY_RELEASE: 'sha-1',
        PROBE_OUTGOING_URL: `http://${sentryOrigin}`,
        ...env,
      },
      // The uncaught error of a rejection test is expected, so its stack is shown only when the app does not start.
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    probe = child;
    let stderr = '';
    stdout = '';
    child.stdout?.setEncoding('utf8').on('data', (text: string) => (stdout += text));
    child.stderr?.setEncoding('utf8').on('data', (text: string) => (stderr += text));
    const { port } = await new Promise<{ port: number }>((resolve, reject) => {
      child.once('message', (message) => resolve(message as { port: number }));
      child.once('exit', (code) => reject(new Error(`probe app exited with ${code}\n${stderr}`)));
    });
    return `http://127.0.0.1:${port}`;
  }
  const withSentry = () => startProbe({ SENTRY_DSN: `http://public@${sentryOrigin}/1` });
  const sampled = (traceId: string, baggage?: string) => ({
    ...PRIVATE_HEADERS,
    'sentry-trace': `${traceId}-${'b'.repeat(16)}-1`,
    ...(baggage ? { baggage } : {}),
  });

  it('요청 trace와 5xx 오류를 route template 이름과 허용 field로만 보낸다', async () => {
    const url = await withSentry();
    const headers = sampled(TRACE_ID);
    const get = (path: string) => fetch(`${url}${path}`, { headers });
    expect((await get('/probe/members/member-42?email=private-data')).status).toBe(200);
    expect((await get('/no-such/member-42?email=private-data')).status).toBe(404);
    expect((await get('/health/ready')).status).toBe(200);
    const failure = await fetch(`${url}/probe/failures/member-42?email=private-data`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ memo: 'private-data body' }),
    });
    expect(failure.status).toBe(500);
    probe?.send('query');
    await vi.waitFor(
      () => expect(spans().filter((span) => span.is_segment)).toHaveLength(3),
      10_000,
    );

    const names = spans().map(({ name }) => name);
    expect(new Set(names)).toEqual(
      new Set([
        'GET /probe/members/:memberId',
        'RequestRouteTemplateGuard',
        'ProbeController.member',
        'Dormitory.findMany',
        'prisma:client:serialize',
        'prisma:client:compile',
        'prisma:client:connect',
        'prisma:client:db_query',
        // The outgoing call, and the request that matched no route.
        'GET',
        'handler',
        'POST /probe/failures/:memberId',
        'ProbeController.failure',
        'ApiExceptionFilter',
      ]),
    );
    expect([...new Set(spans().flatMap((span) => Object.keys(span.attributes)))].sort()).toEqual([
      'db.collection.name',
      'db.operation.name',
      'http.request.method',
      'http.response.status_code',
      'http.route',
      ...SDK_ATTRIBUTES,
    ]);
    const request = spans().find(({ name }) => name === 'GET /probe/members/:memberId');
    expect(request).toMatchObject({
      trace_id: TRACE_ID,
      attributes: {
        'http.route': { value: '/probe/members/:memberId' },
        'http.response.status_code': { value: 200 },
        'sentry.op': { value: 'http.server' },
        'sentry.release': { value: 'sha-1' },
        'sentry.environment': { value: 'test' },
      },
    });
    const segmentNames = spans()
      .filter(({ attributes }) => attributes['sentry.segment.id']?.value === request?.span_id)
      .map(({ attributes }) => attributes['sentry.segment.name']?.value);
    expect(new Set(segmentNames)).toEqual(new Set(['GET /probe/members/:memberId']));

    expect(events()).toHaveLength(1);
    const [event] = events();
    expect(event).toMatchObject({
      level: 'error',
      release: 'sha-1',
      environment: 'test',
      transaction: 'POST /probe/failures/:memberId',
      user: { ip_address: null },
      contexts: { trace: { trace_id: TRACE_ID } },
      exception: { values: [{ type: 'TypeError', value: 'TypeError' }] },
      debug_meta: {
        images: [
          {
            type: 'sourcemap',
            code_file: expect.stringContaining('sentry-probe-app.ts') as string,
            debug_id: '11111111-2222-4333-8444-555555555555',
          },
        ],
      },
    });
    const frames = event?.exception.values[0]?.stacktrace.frames ?? [];
    expect([...new Set(frames.flatMap((frame) => Object.keys(frame)))].sort()).toEqual([
      'colno',
      'filename',
      'function',
      'in_app',
      'lineno',
      'module',
    ]);

    // A flush also sends the counts that the SDK holds back, such as sessions and dropped spans.
    const flushed = new Promise((resolve) => probe?.once('message', resolve));
    probe?.send('flush');
    await flushed;
    expect(envelopes.join('\n')).not.toMatch(PRIVATE_VALUES);
    const itemTypes = new Set(
      envelopes.flatMap((envelope) =>
        [...envelope.matchAll(/^\{"type":"(\w+)"/gmu)].map((m) => m[1]),
      ),
    );
    expect([...itemTypes].sort()).toEqual(['event', 'span']);
    expect(outgoing).toHaveLength(1);
    expect(outgoing[0]).not.toHaveProperty('sentry-trace');
    expect(outgoing[0]).not.toHaveProperty('baggage');
  });

  it('요청에 실린 비밀번호를 trace에도 오류 event에도 싣지 않는다', async () => {
    const url = await withSentry();
    const password = 'Typed-Pass-9871';
    const post = (path: string) =>
      fetch(`${url}${path}`, {
        method: 'POST',
        headers: { ...sampled(TRACE_ID), 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
    expect((await post('/probe/withdrawals')).status).toBe(201);
    expect((await post('/probe/withdrawals?fails=1')).status).toBe(500);
    await vi.waitFor(() => {
      expect(spans().filter((span) => span.is_segment)).toHaveLength(2);
      expect(events()).toHaveLength(1);
    }, 10_000);

    const flushed = new Promise((resolve) => probe?.once('message', resolve));
    probe?.send('flush');
    await flushed;
    expect(spans().map(({ name }) => name)).toContain('POST /probe/withdrawals');
    expect(envelopes.join('\n')).not.toContain(password);
  });

  it('실시간 메시지 처리가 낸 오류도 한 번, 허용 field로만 보낸다', async () => {
    const url = await withSentry();
    const socket = io(url, { transports: ['websocket'], extraHeaders: PRIVATE_HEADERS });
    try {
      const answered = new Promise((resolve) => socket.once('exception', resolve));
      socket.emit('probe:fail', { memo: 'private-data secret' });
      await answered;
      await vi.waitFor(() => expect(events()).toHaveLength(1), 10_000);
      const flushed = new Promise((resolve) => probe?.once('message', resolve));
      probe?.send('flush');
      await flushed;
    } finally {
      socket.disconnect();
    }

    expect(events()).toHaveLength(1);
    expect(events()[0]).toMatchObject({
      user: { ip_address: null },
      exception: {
        values: [
          {
            type: 'TypeError',
            value: 'TypeError',
            mechanism: { type: 'auto.websocket.nestjs.default_filter', handled: false },
          },
        ],
      },
    });
    expect(Object.keys(events()[0] ?? {})).not.toContain('server_name');
    expect(envelopes.join('\n')).not.toMatch(PRIVATE_VALUES);
  });

  it('다른 조직이 시작한 trace는 이어받지 않는다', async () => {
    const url = await withSentry();
    const foreign = 'c'.repeat(32);
    const call = (headers: Record<string, string>) =>
      fetch(`${url}/probe/members/member-42`, { headers });
    await call(sampled(foreign, `sentry-trace_id=${foreign},sentry-org_id=9999`));
    await call(sampled(TRACE_ID));

    await vi.waitFor(
      () =>
        expect(spans().some((span) => span.trace_id === TRACE_ID && span.is_segment)).toBe(true),
      10_000,
    );
    expect(spans().filter((span) => span.trace_id === foreign)).toEqual([]);
  });

  it('DSN이 없거나 전송이 실패해도 API 응답은 같다', async () => {
    const answer = async (env: Record<string, string>) => {
      const url = await startProbe(env);
      const response = await fetch(`${url}/probe/failures/member-42`, {
        method: 'POST',
        headers: sampled(TRACE_ID),
      });
      const body = (await response.json()) as Record<string, unknown>;
      probe?.kill('SIGKILL');
      return { status: response.status, body: { ...body, timestamp: 'per request' } };
    };

    const withoutSentry = await answer({});
    expect(withoutSentry).toMatchObject({ status: 500, body: { success: false, statusCode: 500 } });
    expect(await answer({ SENTRY_DSN: 'http://public@127.0.0.1:1/1' })).toEqual(withoutSentry);
    expect(envelopes).toEqual([]);
  });

  describe('요청 log의 trace 번호', () => {
    const FAILURE = '/probe/failures/member-42?email=private-data';
    const logs = () =>
      stdout
        .split('\n')
        .slice(0, -1)
        .map((line) => JSON.parse(line) as Record<string, unknown>);

    /** Calls a route that answers and one that fails, and returns the log lines of each. */
    async function requestLogs(env: Record<string, string>, headers: Record<string, string>) {
      const url = await startProbe({ PROBE_REQUEST_LOGS: '1', ...env });
      const call = (path: string, method: string, requestId: string) =>
        fetch(`${url}${path}`, { method, headers: { ...headers, 'x-request-id': requestId } });
      await call('/probe/members/member-42?email=private-data', 'GET', 'request-answered');
      await call(FAILURE, 'POST', 'request-failed');
      const linesOf = (requestId: string) => logs().filter((log) => log.requestId === requestId);
      await vi.waitFor(() => {
        expect(linesOf('request-answered').length).toBeGreaterThanOrEqual(1);
        expect(linesOf('request-failed').length).toBeGreaterThanOrEqual(2);
      }, 10_000);
      return { answered: linesOf('request-answered'), failed: linesOf('request-failed') };
    }
    const traceIdsOf = (lines: Record<string, unknown>[]) => [
      ...new Set(lines.map(({ traceId }) => traceId)),
    ];

    it.each([
      ['표본에 든', '1', TRACE_ID],
      ['표본에 들지 않은', '0', TRACE_ID],
    ])('%s 요청의 모든 log에 오류 event와 같은 번호가 남는다', async (_name, flag, traceId) => {
      const { answered, failed } = await requestLogs(
        { SENTRY_DSN: `http://public@${sentryOrigin}/1` },
        { ...PRIVATE_HEADERS, 'sentry-trace': `${traceId}-${'b'.repeat(16)}-${flag}` },
      );
      expect(traceIdsOf(answered)).toEqual([traceId]);
      expect(traceIdsOf(failed)).toEqual([traceId]);
      await vi.waitFor(() => expect(events()).toHaveLength(1), 10_000);
      expect(events()[0]?.contexts.trace?.trace_id).toBe(traceId);
      if (flag === '0') expect(spans()).toEqual([]);
      expect(stdout).not.toMatch(PRIVATE_VALUES);
    });

    it('trace header가 없는 요청은 저마다 새 번호를 받고, 오류 event도 그 번호다', async () => {
      const { answered, failed } = await requestLogs(
        { SENTRY_DSN: `http://public@${sentryOrigin}/1` },
        PRIVATE_HEADERS,
      );
      const [answeredIds, failedIds] = [traceIdsOf(answered), traceIdsOf(failed)];
      expect(answeredIds).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/u)]);
      expect(failedIds).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/u)]);
      expect(answeredIds).not.toEqual(failedIds);
      await vi.waitFor(() => expect(events()).toHaveLength(1), 10_000);
      expect(events()[0]?.contexts.trace?.trace_id).toBe(failedIds[0]);
    });

    it('Sentry가 꺼져 있으면 칸이 없다', async () => {
      const { answered, failed } = await requestLogs({}, sampled(TRACE_ID));
      for (const line of [...answered, ...failed]) expect(line).not.toHaveProperty('traceId');
    });
  });

  it.each([
    ['일반 오류', 'reject-error', 'Error'],
    ['AbortError', 'reject-abort', 'AbortError'],
  ])('처리되지 않은 rejection(%s)은 보낸 뒤 종료 code 1로 끝난다', async (_name, command, type) => {
    await withSentry();
    const exitCode = new Promise((resolve) => probe?.once('exit', resolve));
    probe?.send(command);

    expect(await exitCode).toBe(1);
    expect(events()).toMatchObject([
      { level: 'fatal', exception: { values: [{ type, value: type }] } },
    ]);
    expect(envelopes.join('\n')).not.toMatch(PRIVATE_VALUES);
  });
});
