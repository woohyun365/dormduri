import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as Sentry from '@sentry/nextjs';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecordedSentryEnvelope } from '../recording-transport';

type SpanRecord = {
  span_id: string;
  parent_span_id?: string;
  name: string;
  status: string;
  is_segment: boolean;
  attributes: Record<string, { value: unknown }>;
};

let recordedEnvelopes: () => readonly RecordedSentryEnvelope[] = () => [];

const PRIVATE_VALUES = /secret|member@example|203\.0\.113|thread-42|private-data/iu;

function recordedItems(): [type: string, payload: unknown][] {
  return recordedEnvelopes().flatMap((envelope) =>
    (envelope[1] as [{ type: string }, unknown][]).map(
      ([header, payload]) => [header.type, payload] as [string, unknown],
    ),
  );
}

function recordedSpans(): SpanRecord[] {
  return recordedItems().flatMap(([type, payload]) =>
    type === 'span' ? (payload as { items: SpanRecord[] }).items : [],
  );
}

function attribute(span: SpanRecord | undefined, key: string): unknown {
  return span?.attributes[key]?.value;
}

async function listen(
  onRequest: (headers: IncomingHttpHeaders) => void,
  { status = 401, body = {} }: { status?: number; body?: unknown } = {},
): Promise<Server> {
  const server = createServer((request, response) => {
    onRequest(request.headers);
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

function originOf(server: Server): string {
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function startServerSentry(env: Record<string, string> = {}): Promise<void> {
  for (const [key, value] of Object.entries({
    NODE_ENV: 'test',
    NEXT_PUBLIC_SENTRY_LOCAL_RECORDING: '1',
    NEXT_PUBLIC_SENTRY_RUNTIME_ERRORS_ENABLED: '1',
    NEXT_PUBLIC_SENTRY_PERFORMANCE_ENABLED: '1',
    NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: '1',
    NEXT_PUBLIC_WEB_RELEASE: 'sha-1',
    ...env,
  })) {
    vi.stubEnv(key, value);
  }
  // Each test gets its own initialization flag and recorded envelopes.
  vi.resetModules();
  ({ getRecordedSentryEnvelopes: recordedEnvelopes } = await import('../recording-transport'));
  const { initializeSentryServer } = await import('../server');
  expect(initializeSentryServer()).toBe(true);
}

/** The root span Next.js opens for a request. Its raw target reaches the span only as an attribute. */
function nextRequest<T>(target: string, callback: (root: Sentry.Span) => T): T {
  return Sentry.startSpan(
    {
      name: 'GET',
      forceTransaction: true,
      attributes: {
        'next.span_type': 'BaseServer.handleRequest',
        'http.method': 'GET',
        'http.target': target,
      },
    },
    callback,
  );
}

describe('Sentry server SDK 기록', () => {
  const servers: Server[] = [];

  afterEach(async () => {
    await Sentry.close(200);
    vi.unstubAllEnvs();
    await Promise.all(
      servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
    );
  });

  it('오류 event에 사용자·요청·breadcrumb·오류 원문을 싣지 않고 debug ID와 trace context를 남긴다', async () => {
    await startServerSentry();
    const debugId = '11111111-2222-4333-8444-555555555555';
    Sentry.addEventProcessor((event) => {
      event.debug_meta = {
        images: [
          { type: 'sourcemap', code_file: 'app:///chunk.js?token=private-data', debug_id: debugId },
        ],
      };
      return event;
    });
    Sentry.withIsolationScope((scope) => {
      scope.setUser({
        id: 'member-42',
        email: 'member@example.com',
        ip_address: '203.0.113.7',
        geo: { city: 'private-data city' },
      });
      scope.setSDKProcessingMetadata({
        normalizedRequest: {
          url: 'https://app.example.com/main/chat/threads/thread-42?email=private-data',
          headers: { cookie: 'session=secret', authorization: 'Bearer secret' },
          data: 'private-data form',
        },
      });
      scope.setExtra('chat', 'private-data chat');
      Sentry.addBreadcrumb({ category: 'console', message: 'private-data log' });
      Sentry.addBreadcrumb({ type: 'http', category: 'http', data: { url: '/private-data' } });
      const password = 'secret-local';
      Sentry.captureException(new TypeError(`member@example.com ${password}`));
    });
    await Sentry.flush(1_000);

    const events = recordedItems().filter(([type]) => type === 'event');
    expect(events).toHaveLength(1);
    const event = events[0]?.[1] as Sentry.ErrorEvent;
    expect(event.exception?.values?.[0]).toMatchObject({ type: 'TypeError', value: 'TypeError' });
    expect(event.user).toEqual({ ip_address: null });
    expect(event.breadcrumbs ?? []).toEqual([]);
    expect(event.debug_meta).toEqual({
      images: [{ type: 'sourcemap', code_file: 'app:///chunk.js', debug_id: debugId }],
    });
    expect(Object.keys(event.contexts ?? {})).toEqual(['trace']);
    expect(event.contexts?.trace?.trace_id).toMatch(/^[0-9a-f]{32}$/u);
    const frames = event.exception?.values?.[0]?.stacktrace?.frames ?? [];
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.flatMap((frame) => Object.keys(frame))).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/context|vars/u)]),
    );
    expect(JSON.stringify(event)).not.toMatch(PRIVATE_VALUES);
  });

  it('요청 span은 route template 이름과 허용 attribute만 보내고 Next.js 내부 span은 보내지 않는다', async () => {
    await startServerSentry();
    nextRequest('/api/chat/threads/thread-42?email=private-data', (root) => {
      Sentry.getIsolationScope().setUser({ id: 'member-42', ip_address: '203.0.113.7' });
      Sentry.startSpan(
        {
          name: 'executing api route (app) /api/chat/threads/[id]',
          attributes: { 'next.span_type': 'AppRouteRouteHandlers.runHandler' },
        },
        () => undefined,
      );
      root.setAttributes({
        'next.route': '/api/chat/threads/[id]',
        'http.route': '/api/chat/threads/[id]',
        'http.status_code': 200,
      });
    });
    Sentry.startSpan(
      {
        name: 'load route module',
        forceTransaction: true,
        attributes: { 'next.span_type': 'LoadComponents.loadRouteModule' },
      },
      () => undefined,
    );
    await Sentry.flush(1_000);

    const spans = recordedSpans();
    expect(spans.map(({ name }) => name)).toEqual(['GET /api/chat/threads/[id]']);
    expect(Object.keys(spans[0]?.attributes ?? {}).sort()).toEqual([
      'dormduri.status_class',
      'sentry.environment',
      'sentry.op',
      'sentry.origin',
      'sentry.release',
      'sentry.sdk.name',
      'sentry.sdk.version',
      'sentry.segment.id',
      'sentry.segment.name',
      'sentry.trace_lifecycle',
    ]);
    expect(attribute(spans[0], 'sentry.release')).toBe('sha-1');
    expect(attribute(spans[0], 'sentry.op')).toBe('http.server');
    expect(attribute(spans[0], 'dormduri.status_class')).toBe('2xx');
  });

  it('rendering 오류 요청도 자식 span의 segment 이름과 envelope header에 raw 경로를 넣지 않는다', async () => {
    await startServerSentry();
    nextRequest('/notices/thread-42?email=private-data', (root) => {
      Sentry.startSpan({ name: 'bff.upstream', op: 'bff.step' }, () => undefined);
      root.setAttributes({ 'next.route': '/_error', 'http.route': '/_error' });
    });
    await Sentry.flush(1_000);

    const child = recordedSpans().find(({ is_segment: isSegment }) => !isSegment);
    expect(attribute(child, 'sentry.segment.name')).toBe('GET /_error');
    expect(JSON.stringify(recordedEnvelopes())).not.toMatch(PRIVATE_VALUES);
  });

  it('trace header는 API upstream으로만 나간다', async () => {
    const received: Record<string, IncomingHttpHeaders> = {};
    const api = await listen((headers) => (received.api = headers));
    const other = await listen((headers) => (received.other = headers));
    servers.push(api, other);
    await startServerSentry({ API_URL: originOf(api) });

    await nextRequest('/api/auth/login', async (root) => {
      await fetch(`${originOf(api)}/auth/login?email=private-data`);
      await fetch(`${originOf(other)}/auth/login`);
      root.setAttribute('http.route', '/api/auth/login');
    });
    await Sentry.flush(1_000);

    expect(received.api?.['sentry-trace']).toMatch(/^[0-9a-f]{32}-[0-9a-f]{16}-1$/u);
    expect(received.api?.baggage).not.toMatch(/sentry-transaction/u);
    expect(received.other).toBeDefined();
    expect(received.other).not.toHaveProperty('sentry-trace');
    expect(received.other).not.toHaveProperty('baggage');
    const upstream = recordedSpans().filter(({ name }) => name === 'GET api');
    expect(upstream).toHaveLength(2);
    expect(attribute(upstream[0], 'dormduri.status_class')).toBe('4xx');
    expect(JSON.stringify(recordedEnvelopes())).not.toMatch(PRIVATE_VALUES);
  });

  it('로그인 BFF의 API 호출과 cookie 쓰기가 요청 trace 아래 span으로 이어지고 이름·결과 밖은 싣지 않는다', async () => {
    const accessToken = `v1.secret-access.${'a'.repeat(43)}`;
    const renewalToken = `v1.secret-renewal.${'b'.repeat(43)}`;
    const api = await listen(() => undefined, {
      status: 200,
      body: { success: true, accessToken, renewalToken, rememberMe: true },
    });
    servers.push(api);
    await startServerSentry({ API_URL: originOf(api) });
    const { POST } = await import('@/app/api/auth/login/route');

    const request = new NextRequest('http://localhost/api/auth/login?email=private-data', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '203.0.113.7',
        Cookie: 'auth-token=secret',
      },
      body: JSON.stringify({
        email: 'member@example.com',
        password: 'secret-local1',
        rememberMe: true,
      }),
    });
    const response = await nextRequest('/api/auth/login?email=private-data', async (root) => {
      // Next.js calls a route handler inside its own span, which is not sent.
      const result = await Sentry.startSpan(
        {
          name: 'executing api route (app) /api/auth/login',
          attributes: { 'next.span_type': 'AppRouteRouteHandlers.runHandler' },
        },
        () => POST(request),
      );
      root.setAttributes({ 'http.route': '/api/auth/login', 'http.status_code': result.status });
      return result;
    });
    await Sentry.flush(1_000);

    expect(response.headers.getSetCookie()).toHaveLength(2);
    const spans = recordedSpans();
    const byName = (name: string) => spans.find((span) => span.name === name);
    const root = byName('GET /api/auth/login');
    const upstream = byName('bff.upstream');
    const cookie = byName('bff.session_cookie');
    expect(spans).toHaveLength(4);
    expect(upstream?.parent_span_id).toBe(root?.span_id);
    expect(byName('POST api')?.parent_span_id).toBe(upstream?.span_id);
    expect(cookie?.parent_span_id).toBe(root?.span_id);

    const ownAttributes = (span: SpanRecord | undefined) =>
      Object.fromEntries(
        Object.entries(span?.attributes ?? {})
          .filter(([key]) => !key.startsWith('sentry.'))
          .map(([key, { value }]) => [key, value]),
      );
    expect(ownAttributes(upstream)).toEqual({
      'dormduri.operation': 'auth.login',
      'dormduri.outcome': 'success',
      'dormduri.status_class': '2xx',
    });
    expect(ownAttributes(cookie)).toEqual({
      'dormduri.operation': 'auth.cookie.set',
      'dormduri.outcome': 'success',
    });
    expect(attribute(upstream, 'sentry.segment.name')).toBe('GET /api/auth/login');
    expect(JSON.stringify(recordedEnvelopes())).not.toMatch(PRIVATE_VALUES);
  });

  it('BFF의 API 호출 span은 API 오류 status와 연결 실패를 결과 종류로 나눈다', async () => {
    const api = await listen(() => undefined, { status: 503 });
    const stopped = await listen(() => undefined);
    const stoppedOrigin = originOf(stopped);
    await new Promise((resolve) => stopped.close(resolve));
    servers.push(api);
    await startServerSentry({ API_URL: originOf(api) });
    const { forwardBffRequest } = await import('@/app/api/_bff/forward');
    const read = () =>
      forwardBffRequest({
        request: new NextRequest('http://localhost/api/main/bootstrap'),
        method: 'GET',
        path: '/api/main/bootstrap',
        operation: 'home.bootstrap',
      });

    await nextRequest('/api/main/bootstrap', async () => {
      await read();
      vi.stubEnv('API_URL', stoppedOrigin);
      await read();
    });
    await Sentry.flush(1_000);

    expect(
      recordedSpans()
        .filter(({ name }) => name === 'bff.upstream')
        .map((span) => [
          span.status,
          attribute(span, 'dormduri.outcome'),
          attribute(span, 'dormduri.status_class'),
        ]),
    ).toEqual([
      ['error', 'upstream_error', '5xx'],
      ['error', 'network', undefined],
    ]);
  });

  it('Logs와 release health session을 보내지 않는다', async () => {
    await startServerSentry();
    Sentry.logger.info('private-data log');
    const server = await listen(() => undefined);
    servers.push(server);
    // The SDK counts each request this process serves as a session unless its HTTP integration is told not to.
    await fetch(originOf(server));
    Sentry.captureException(new Error('synthetic'));
    await Sentry.flush(1_000);

    expect([...new Set(recordedItems().map(([type]) => type))].sort()).toEqual(['event', 'span']);
  });

  it('성능을 끄면 표본으로 뽑힌 trace를 이어받아도 span을 보내지 않는다', async () => {
    await startServerSentry({ NEXT_PUBLIC_SENTRY_PERFORMANCE_ENABLED: '0' });
    const sentryTrace = `${'a'.repeat(32)}-${'b'.repeat(16)}-1`;
    Sentry.continueTrace({ sentryTrace, baggage: undefined }, () =>
      nextRequest('/api/auth/login', () => undefined),
    );
    Sentry.captureException(new Error('synthetic'));
    await Sentry.flush(1_000);

    expect(recordedItems().map(([type]) => type)).toEqual(['event']);
  });

  it('우리 조직 번호가 없는 trace header는 이어받지 않는다', async () => {
    const { buildServerSentryOptions } = await import('../options');
    const { readSentryRuntimeConfig } = await import('../config');
    const { createRecordingSentryTransport } = await import('../recording-transport');
    const config = readSentryRuntimeConfig('node', {
      NODE_ENV: 'test',
      NEXT_PUBLIC_SENTRY_LOCAL_RECORDING: '1',
      NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: '1',
    });
    Sentry.init({
      ...buildServerSentryOptions(config),
      dsn: 'https://public@o1234.ingest.example.invalid/1',
      transport: () => createRecordingSentryTransport(),
    });
    const traceId = 'a'.repeat(32);
    const continued = (baggage: string | undefined): string =>
      Sentry.continueTrace({ sentryTrace: `${traceId}-${'b'.repeat(16)}-1`, baggage }, () =>
        nextRequest('/login', (root) => root.spanContext().traceId),
      );

    expect(continued(undefined)).not.toBe(traceId);
    expect(continued(`sentry-trace_id=${traceId},sentry-org_id=9999`)).not.toBe(traceId);
    expect(continued(`sentry-trace_id=${traceId},sentry-org_id=1234`)).toBe(traceId);
  });
});
