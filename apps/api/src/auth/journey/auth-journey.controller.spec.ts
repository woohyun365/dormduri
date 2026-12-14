import { afterEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication, LoggerService } from '@nestjs/common';
import { APP_GUARD, HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { AUTH_JOURNEY_SIGNAL_STEPS } from '@repo/account-contract';
import { ApiExceptionFilter } from '../../platform/http/api-exception.filter.js';
import { createHttpAdapter } from '../../platform/http/http-adapter.js';
import { DOMAIN_METRICS_PORT } from '../../platform/observability/metrics/domain-metrics.port.js';
import { AuthLoginMetricsService } from '../login-attempts/auth-login-metrics.service.js';
import { AuthLoginThrottlerGuard } from '../login-attempts/network-throttle/auth-login-throttler.guard.js';
import { buildAuthThrottlerOptions } from '../login-attempts/network-throttle/auth-throttle.options.js';
import { AuthJourneyMetricsService } from '../observability/auth-journey-metrics.service.js';
import { AuthJourneyController } from './auth-journey.controller.js';

const JOURNEY_METRIC = 'api_auth_journey_steps_total';

const PUBLIC_EDGE_IP = '198.51.100.7';
const OTHER_EDGE_IP = '198.51.100.8';
const SESSION_COOKIE = 'dormduri_session=secret-session-value';

describe('AuthJourneyController', () => {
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
      controllers: [AuthJourneyController],
      providers: [
        AuthJourneyMetricsService,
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
    // Application bootstrap added every journey series at 0; the cases below count what the requests add.
    const bootstrapCalls = metrics.incrementCounter.mock.calls.map(([input]) => input);
    metrics.incrementCounter.mockClear();
    const url = await app.getUrl();
    const send = (body: unknown, ip = PUBLIC_EDGE_IP) =>
      request(url)
        .post('/auth/journey/signal')
        .set('x-forwarded-for', ip)
        .set('cookie', SESSION_COOKIE)
        .set('authorization', 'Bearer secret-access-token')
        .send(body as object);
    return {
      metrics,
      bootstrapCalls,
      send,
      logs: () => [...nestLog.mock.calls, ...filterLog.mock.calls],
    };
  }

  it('허용 목록의 단계 이름 하나를 받아 여정 counter 한 칸을 센다', async () => {
    const { metrics, bootstrapCalls, send } = await start();
    expect(bootstrapCalls).toHaveLength(20);
    expect(bootstrapCalls).toContainEqual({
      name: JOURNEY_METRIC,
      labels: { flow: 'password_change', step: 'code_send', outcome: 'success' },
      value: 0,
    });

    const response = await send({ step: 'signup_legal_consent_left' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true });
    expect(metrics.incrementCounter).toHaveBeenCalledTimes(1);
    expect(metrics.incrementCounter).toHaveBeenCalledWith({
      name: JOURNEY_METRIC,
      labels: { flow: 'signup', step: 'legal_consent', outcome: 'left' },
    });
  });

  it('허용 목록 밖 단계와 다른 요청 값은 400으로 거부하고 세지 않는다', async () => {
    const { metrics, send } = await start();

    for (const body of [
      {},
      { step: 'signup_complete_entered' },
      { step: 'login_entered', userId: 'user-1' },
      { step: 'login_entered', email: 'student@kangwon.ac.kr' },
    ]) {
      const response = await send(body);
      expect(response.status).toBe(400);
    }
    expect(metrics.incrementCounter).not.toHaveBeenCalled();
  });

  it('요청 제한은 공개 edge가 쓴 IP마다 1분 60회이고 IP를 counter label에 남기지 않는다', async () => {
    const { metrics, send } = await start();

    for (let index = 0; index < 60; index += 1) {
      const response = await send({ step: AUTH_JOURNEY_SIGNAL_STEPS[index % 12] });
      expect(response.status).toBe(200);
    }
    expect((await send({ step: 'login_entered' })).status).toBe(429);
    expect((await send({ step: 'login_entered' }, OTHER_EDGE_IP)).status).toBe(200);

    expect(metrics.incrementCounter).toHaveBeenCalledTimes(61);
    const labelValues = metrics.incrementCounter.mock.calls.flatMap(([input]) =>
      Object.values((input as { labels: Record<string, string> }).labels),
    );
    expect(labelValues.length).toBe(61 * 3);
    expect(labelValues.filter((value) => value.includes('198'))).toEqual([]);
  });

  it('log에 IP·cookie·authorization 값이 없다', async () => {
    const { send, logs } = await start();

    await send({ step: 'login_left' });
    await send({ step: 'not_a_step' });

    const logged = JSON.stringify(logs());
    // The refused step was logged, so the absences below are read from a log that holds the request.
    expect(logged).toContain('http_exception');
    expect(logged).toContain('"statusCode":400');
    expect(logged).not.toContain(PUBLIC_EDGE_IP);
    expect(logged).not.toContain('secret-session-value');
    expect(logged).not.toContain('secret-access-token');
  });

  it('집계가 실패해도 응답은 같다', async () => {
    const { send } = await start(() => {
      throw new Error('registry rejected');
    });

    const response = await send({ step: 'password_change_entered' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true });
  });
});
