import { afterEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication, LoggerService } from '@nestjs/common';
import { APP_GUARD, HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { realtimeConnectionFailureReasonSchema } from '@repo/shared/realtime';
import { ApiExceptionFilter } from '../../platform/http/api-exception.filter.js';
import { createHttpAdapter } from '../../platform/http/http-adapter.js';
import { DOMAIN_METRICS_PORT } from '../../platform/observability/metrics/domain-metrics.port.js';
import { RealtimeMetricsService } from '../../realtime/observability/realtime.metrics.js';
import { AuthLoginMetricsService } from '../login-attempts/auth-login-metrics.service.js';
import { AuthLoginThrottlerGuard } from '../login-attempts/network-throttle/auth-login-throttler.guard.js';
import { buildAuthThrottlerOptions } from '../login-attempts/network-throttle/auth-throttle.options.js';
import { RealtimeConnectionFailureController } from './realtime-connection-failure.controller.js';

const FAILURE_METRIC = 'api_realtime_client_connection_failures_total';
const REASONS = realtimeConnectionFailureReasonSchema.options;

const PUBLIC_EDGE_IP = '198.51.100.7';
const OTHER_EDGE_IP = '198.51.100.8';

describe('RealtimeConnectionFailureController', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function start(recordImplementation: () => void = () => undefined) {
    const metrics = {
      incrementCounter: vi.fn<(input: unknown) => void>(recordImplementation),
      setGauge: vi.fn(),
      observeHistogram: vi.fn(),
    };
    const nestLog = vi.fn();
    const nestLogger: LoggerService = {
      log: nestLog,
      error: nestLog,
      warn: nestLog,
      debug: nestLog,
      verbose: nestLog,
    };
    const filterLog = vi.fn();
    const module = await Test.createTestingModule({
      imports: [
        // The production options (AuthModule): the default 60 s throttler and the two named login IP limits.
        ThrottlerModule.forRoot(
          buildAuthThrottlerOptions({
            authThrottleLimit: 100,
            authLoginBurstLimit: 30,
            authLoginBurstWindowSeconds: 60,
            authLoginSustainedLimit: 100,
            authLoginSustainedWindowSeconds: 900,
          }),
        ),
      ],
      controllers: [RealtimeConnectionFailureController],
      providers: [
        RealtimeMetricsService,
        AuthLoginMetricsService,
        { provide: DOMAIN_METRICS_PORT, useValue: metrics },
        { provide: APP_GUARD, useClass: AuthLoginThrottlerGuard },
      ],
    }).compile();
    // HTTP_TRUST_PROXY_HOPS=1: the client is the address the public edge wrote in x-forwarded-for.
    app = module.createNestApplication(createHttpAdapter(1), { logger: nestLogger });
    app.useGlobalFilters(
      new ApiExceptionFilter(
        { write: filterLog } as never,
        { recordException: vi.fn() } as never,
        module.get(HttpAdapterHost),
      ),
    );
    await app.listen(0, '127.0.0.1');
    // Application bootstrap added every reason at 0; the cases below count what the requests add.
    const bootstrapCalls = metrics.incrementCounter.mock.calls.map(([input]) => input);
    metrics.incrementCounter.mockClear();
    const url = await app.getUrl();
    const send = (body: unknown, ip = PUBLIC_EDGE_IP) =>
      request(url)
        .post('/api/realtime/connection-failures')
        .set('x-forwarded-for', ip)
        .send(body as object);
    return {
      metrics,
      bootstrapCalls,
      send,
      logs: () => [...nestLog.mock.calls, ...filterLog.mock.calls],
    };
  }

  it('세 이유를 0에서 시작하고 session 없이 받은 이유 하나를 한 번 센다', async () => {
    const { metrics, bootstrapCalls, send } = await start();
    expect(bootstrapCalls).toEqual(
      REASONS.map((reason) => ({ name: FAILURE_METRIC, labels: { reason }, value: 0 })),
    );

    for (const reason of REASONS) {
      const response = await send({ reason });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ success: true });
    }

    expect(metrics.incrementCounter.mock.calls.map(([input]) => input)).toEqual(
      REASONS.map((reason) => ({ name: FAILURE_METRIC, labels: { reason } })),
    );
  });

  it('계약 밖 이유와 다른 요청 값은 400으로 거부하고 세지 않는다', async () => {
    const { metrics, send } = await start();

    for (const body of [
      {},
      { reason: 'websocket_error' },
      { reason: 'WEBSOCKET_ERROR', userId: 'user-1' },
      { reason: 'WEBSOCKET_ERROR', ticket: 'a'.repeat(43) },
    ]) {
      expect((await send(body)).status).toBe(400);
    }
    expect(metrics.incrementCounter).not.toHaveBeenCalled();
  });

  it('요청 제한은 공개 edge가 쓴 IP마다 1분 60회이고 IP를 label과 log에 남기지 않는다', async () => {
    const { metrics, send, logs } = await start();

    for (let index = 0; index < 60; index += 1) {
      expect((await send({ reason: REASONS[index % REASONS.length] })).status).toBe(200);
    }
    expect((await send({ reason: 'CONNECT_TIMEOUT' })).status).toBe(429);
    expect((await send({ reason: 'CONNECT_TIMEOUT' }, OTHER_EDGE_IP)).status).toBe(200);

    expect(metrics.incrementCounter).toHaveBeenCalledTimes(61);
    expect(JSON.stringify(metrics.incrementCounter.mock.calls)).not.toContain('198.51.100');
    const logged = JSON.stringify(logs());
    // The refused request was logged, so the absence below is read from a log that holds it.
    expect(logged).toContain('"statusCode":429');
    expect(logged).not.toContain('198.51.100');
  });

  it('집계가 실패해도 응답은 같다', async () => {
    const { send } = await start(() => {
      throw new Error('registry rejected');
    });

    const response = await send({ reason: 'RECONNECT_FAILED' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true });
  });
});
