import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as Sentry from '@sentry/nextjs';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OperationalEvent } from '@/observability/operational/operational-events';

const TRACE_ID = 'a'.repeat(32);
const PRIVATE_VALUES = /secret|member@example|203\.0\.113|member-42|private-data/iu;

let restoreWriter: () => void = () => undefined;

/** The BFF as a server process loads it, with Sentry on or off, and the log lines it writes. */
async function startBff(env: Record<string, string>) {
  for (const [key, value] of Object.entries({
    NODE_ENV: 'test',
    WEB_BFF_OPERATIONAL_LOGGING_ENABLED: '1',
    WEB_BFF_SUCCESS_SAMPLE_RATE: '1',
    NEXT_PUBLIC_SENTRY_RUNTIME_ERRORS_ENABLED: '1',
    NEXT_PUBLIC_WEB_RELEASE: 'sha-1',
    ...env,
  })) {
    vi.stubEnv(key, value);
  }
  vi.resetModules();
  const { initializeSentryServer } = await import('../server');
  const started = initializeSentryServer();
  const { getRecordedSentryEnvelopes } = await import('../recording-transport');
  const { setServerOperationalEventWriterForTests } =
    await import('@/observability/operational/server-runtime');
  const logs: OperationalEvent[] = [];
  restoreWriter = setServerOperationalEventWriterForTests((event) => void logs.push(event));
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(Response.json({ success: true }))),
  );
  const { forwardBffRequest } = await import('@/app/api/_bff/forward');
  const read = () =>
    forwardBffRequest({
      request: new NextRequest('http://localhost/api/bookmarks?cursor=private-data', {
        headers: { cookie: 'auth-token=secret', 'x-forwarded-for': '203.0.113.7' },
      }),
      method: 'GET',
      path: '/api/bookmarks?cursor=private-data',
      operation: 'bookmark.list',
      authenticated: true,
    });
  const recorded = (type: string) =>
    getRecordedSentryEnvelopes().flatMap((envelope) =>
      (envelope[1] as [{ type: string }, unknown][]).flatMap(([header, payload]) =>
        header.type === type ? [payload] : [],
      ),
    );
  return { started, logs, read, recorded };
}

const withSentry = (sampleRate: string) =>
  startBff({
    NEXT_PUBLIC_SENTRY_LOCAL_RECORDING: '1',
    NEXT_PUBLIC_SENTRY_PERFORMANCE_ENABLED: '1',
    NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE: sampleRate,
  });

/** One request as Next.js opens it: a root span of its own. */
function nextRequest<T>(callback: () => Promise<T>): Promise<T> {
  return Sentry.startSpan(
    {
      name: 'GET',
      forceTransaction: true,
      attributes: { 'next.span_type': 'BaseServer.handleRequest' },
    },
    callback,
  );
}

const traceIdOf = (event: OperationalEvent | undefined) =>
  event && 'traceId' in event ? event.traceId : undefined;

describe('BFF 요청 log의 trace 번호', () => {
  afterEach(async () => {
    restoreWriter();
    await Sentry.close(200);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ['표본에 든', '1', '1'],
    ['표본에 들지 않은', '0', '0'],
  ])('%s 요청의 log에 오류 event와 같은 번호가 남는다', async (_name, sampleRate, flag) => {
    const { started, logs, read, recorded } = await withSentry(sampleRate);
    expect(started).toBe(true);

    await Sentry.continueTrace(
      { sentryTrace: `${TRACE_ID}-${'b'.repeat(16)}-${flag}`, baggage: undefined },
      () =>
        nextRequest(async () => {
          await read();
          Sentry.captureException(new TypeError('member@example.com'));
        }),
    );
    await Sentry.flush(1_000);

    expect(logs.map(traceIdOf)).toEqual([TRACE_ID]);
    const [event] = recorded('event') as Sentry.ErrorEvent[];
    expect(event?.contexts?.trace?.trace_id).toBe(TRACE_ID);
    expect(recorded('span').length > 0).toBe(flag === '1');
    expect(JSON.stringify(logs)).not.toMatch(PRIVATE_VALUES);
  });

  it('성능 측정을 끄고 오류만 모을 때도 번호가 남는다', async () => {
    const { started, logs, read, recorded } = await startBff({
      NEXT_PUBLIC_SENTRY_LOCAL_RECORDING: '1',
      NEXT_PUBLIC_SENTRY_PERFORMANCE_ENABLED: '0',
    });
    expect(started).toBe(true);

    await nextRequest(async () => {
      await read();
      Sentry.captureException(new TypeError('member@example.com'));
    });
    await Sentry.flush(1_000);

    const [event] = recorded('event') as Sentry.ErrorEvent[];
    expect(logs.map(traceIdOf)).toEqual([event?.contexts?.trace?.trace_id]);
    expect(traceIdOf(logs[0])).toMatch(/^[0-9a-f]{32}$/u);
  });

  it('server가 받은 요청마다 번호가 다르다', async () => {
    const { logs, read } = await withSentry('0');
    // The SDK gives a request its number where Node's HTTP server hands it over.
    const server = createServer((_request, response) => {
      void nextRequest(read).then(() => response.end());
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const visit = () =>
      new Promise<void>((resolve, reject) => {
        get({ host: '127.0.0.1', port, agent: false }, (response) => {
          response.resume().on('end', resolve);
        }).on('error', reject);
      });

    try {
      await visit();
      await visit();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    const ids = logs.map(traceIdOf);
    expect(ids).toEqual([
      expect.stringMatching(/^[0-9a-f]{32}$/u),
      expect.stringMatching(/^[0-9a-f]{32}$/u),
    ]);
    expect(new Set(ids).size).toBe(2);
  });

  it('Sentry가 꺼져 있으면 칸이 없다', async () => {
    const { started, logs, read } = await startBff({ NEXT_PUBLIC_SENTRY_ENABLED: '0' });
    expect(started).toBe(false);

    await read();

    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toHaveProperty('traceId');
  });

  it('SDK가 실패해도 요청은 그대로 끝나고 칸만 없다', async () => {
    const { logs, read } = await withSentry('1');
    vi.spyOn(Sentry.getCurrentScope(), 'getClient').mockImplementation(() => {
      throw new Error('SDK failure');
    });

    const response = await read();

    vi.restoreAllMocks();
    expect(response.status).toBe(200);
    expect(logs).toHaveLength(1);
    expect(logs[0]).not.toHaveProperty('traceId');
  });
});
