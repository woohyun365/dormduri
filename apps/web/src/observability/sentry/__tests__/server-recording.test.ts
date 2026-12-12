import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as Sentry from '@sentry/nextjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecordedSentryEnvelope } from '../recording-transport';

type SpanRecord = {
  name: string;
  is_segment: boolean;
  attributes: Record<string, { value: unknown }>;
};

let recordedEnvelopes: () => readonly RecordedSentryEnvelope[] = () => [];

const PRIVATE_VALUES = /secret|member@example|203\.0\.113|thread-42|private/iu;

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

async function listen(onRequest: (headers: IncomingHttpHeaders) => void): Promise<Server> {
  const server = createServer((request, response) => {
    onRequest(request.headers);
    response.statusCode = 401;
    response.end('{}');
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
          { type: 'sourcemap', code_file: 'app:///chunk.js?token=private', debug_id: debugId },
        ],
      };
      return event;
    });
    Sentry.withIsolationScope((scope) => {
      scope.setUser({
        id: 'member-42',
        email: 'member@example.com',
        ip_address: '203.0.113.7',
        geo: { city: 'private city' },
      });
      scope.setSDKProcessingMetadata({
        normalizedRequest: {
          url: 'https://app.example.com/main/chat/threads/thread-42?email=private',
          headers: { cookie: 'session=secret', authorization: 'Bearer secret' },
          data: 'private form',
        },
      });
      scope.setExtra('chat', 'private chat');
      Sentry.addBreadcrumb({ category: 'console', message: 'private log' });
      Sentry.addBreadcrumb({ type: 'http', category: 'http', data: { url: '/private' } });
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
    nextRequest('/api/chat/threads/thread-42?email=private', (root) => {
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
    nextRequest('/notices/thread-42?email=private', (root) => {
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
      await fetch(`${originOf(api)}/auth/login?email=private`);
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

  it('Logs와 release health session을 보내지 않는다', async () => {
    await startServerSentry();
    Sentry.logger.info('private log');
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
