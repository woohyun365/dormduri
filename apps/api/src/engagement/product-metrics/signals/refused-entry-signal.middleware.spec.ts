import { Module, type INestApplication, type MiddlewareConsumer } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHttpAdapter } from '#platform/http/http-adapter.js';
import { ProductMetricsMetricsService } from '../observability/product-metrics-metrics.service.js';
import { CountEntrySignalCommand } from './count-entry-signal.command.js';
import { EntrySignalController } from './entry-signal.controller.js';
import { RefusedEntrySignalMiddleware } from './refused-entry-signal.middleware.js';

const visit = { action: 'visited', entryPage: 'LANDING', channel: 'SEARCH', linkId: null };

describe('RefusedEntrySignalMiddleware', () => {
  const recordEntrySignal = vi.fn();
  const execute = vi.fn();
  let app: INestApplication;

  @Module({
    imports: [ThrottlerModule.forRoot([{ limit: 1, ttl: 60_000 }])],
    controllers: [EntrySignalController],
    providers: [
      { provide: APP_GUARD, useClass: ThrottlerGuard },
      { provide: CountEntrySignalCommand, useValue: { execute } },
      { provide: ProductMetricsMetricsService, useValue: { recordEntrySignal } },
    ],
  })
  class SignalModule {
    configure(consumer: MiddlewareConsumer) {
      consumer.apply(RefusedEntrySignalMiddleware).forRoutes(EntrySignalController);
    }
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    execute.mockResolvedValue({ counted: false, reason: 'NOT_COUNTING' });
    const module = await Test.createTestingModule({ imports: [SignalModule] }).compile();
    app = module.createNestApplication(createHttpAdapter(false), { logger: false });
    await app.init();
  });
  afterEach(() => app.close());

  const send = async (body: object) =>
    (
      await request(app.getHttpServer() as Parameters<typeof request>[0])
        .post('/api/entry/signals')
        .send(body)
    ).status;

  it('leaves an answered signal to the command', async () => {
    expect(await send(visit)).toBe(200);
    expect(recordEntrySignal).not.toHaveBeenCalled();
  });

  it('counts a signal over the request limit apart from the ones that were answered', async () => {
    let status = 200;
    while (status === 200) status = await send(visit);

    expect(status).toBe(429);
    await vi.waitFor(() => expect(recordEntrySignal.mock.calls).toEqual([['limited']]));
  });
});
