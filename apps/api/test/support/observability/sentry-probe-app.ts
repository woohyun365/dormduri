// A small API that the Sentry recording spec runs in its own process, loaded like the production image:
// `node --import instrument sentry-probe-app`. It listens on a random port and takes commands over IPC.
import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Post,
  Query,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, NestFactory } from '@nestjs/core';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@repo/database/client';
import type { AddressInfo } from 'node:net';
import { ApiExceptionFilter } from '#platform/http/api-exception.filter.js';
import { createHttpAdapter } from '#platform/http/http-adapter.js';
import { AppLoggerService } from '#platform/observability/logging/app-logger.service.js';
import { RequestContextMiddleware } from '#platform/observability/logging/request-context.middleware.js';
import { RequestContextService } from '#platform/observability/logging/request-context.service.js';
import { RequestLoggingInterceptor } from '#platform/observability/logging/request-logging.interceptor.js';
import { RequestRouteTemplateGuard } from '#platform/observability/logging/request-route-template.guard.js';
import { HttpMetricsService } from '#platform/observability/metrics/http-metrics.service.js';
import observabilityConfig from '#platform/observability/observability.config.js';

// `sentry-cli sourcemap inject` puts a line like this at the top of every built file.
(globalThis as { _sentryDebugIds?: Record<string, string> })._sentryDebugIds = {
  [new Error().stack ?? '']: '11111111-2222-4333-8444-555555555555',
};

// Nothing listens on port 1, so a query builds its SQL and fails without a database.
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: 'postgresql://secret:secret@127.0.0.1:1/secret' }),
});

@Controller('probe')
class ProbeController {
  @Get('members/:memberId')
  async member(@Param('memberId') memberId: string) {
    await prisma.dormitory.findMany({ where: { nameKo: memberId } }).catch(() => undefined);
    await fetch(`${process.env.PROBE_OUTGOING_URL}/mail/${memberId}?email=member@example.com`);
    return { ok: true };
  }

  @Post('failures/:memberId')
  failure(@Param('memberId') memberId: string) {
    const password = `secret-local-${memberId}`;
    throw new TypeError(`member@example.com ${password}`);
  }

  /** Reads a password as the withdrawal request does; the failure quotes it, as a careless error would. */
  @Post('withdrawals')
  withdrawal(@Body() { password }: { password: string }, @Query('fails') fails?: string) {
    if (fails) throw new TypeError(`cannot check ${password}`);
    return { ok: password.length > 0 };
  }
}

/** Nest applies no global filter to a gateway, so this error ends in its own filter. */
@WebSocketGateway({ transports: ['websocket'] })
class ProbeGateway {
  @SubscribeMessage('probe:fail')
  fail(client: unknown, { memo }: { memo: string }) {
    throw new TypeError(`member@example.com ${memo}`);
  }
}

@Controller('health')
class HealthController {
  @Get('ready')
  ready() {
    return { ok: true };
  }
}

// With PROBE_REQUEST_LOGS the app writes the request logs of the API to stdout, wired as in ObservabilityModule.
const writesRequestLogs = process.env.PROBE_REQUEST_LOGS === '1';

@Module({
  controllers: [ProbeController, HealthController],
  providers: [
    ProbeGateway,
    ...(writesRequestLogs
      ? [
          { provide: observabilityConfig.KEY, useFactory: observabilityConfig },
          RequestContextService,
          AppLoggerService,
          { provide: APP_INTERCEPTOR, useClass: RequestLoggingInterceptor },
        ]
      : [{ provide: AppLoggerService, useValue: { write: () => undefined } }]),
    { provide: HttpMetricsService, useValue: { recordException: () => undefined } },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_GUARD, useClass: RequestRouteTemplateGuard },
  ],
})
class ProbeModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    if (writesRequestLogs) consumer.apply(RequestContextMiddleware).forRoutes('*');
  }
}

const COMMANDS: Record<string, () => void> = {
  flush: () =>
    void import('@sentry/nestjs').then(async ({ flush }) => {
      await flush(2_000);
      process.send?.('flushed');
    }),
  query: () => void prisma.dormitory.count().catch(() => undefined),
  'reject-error': () => void Promise.reject(new Error('member@example.com secret')),
  'reject-abort': () => void Promise.reject(new DOMException('secret', 'AbortError')),
};

const app = await NestFactory.create(ProbeModule, createHttpAdapter(false), { logger: false });
app.useWebSocketAdapter(new IoAdapter(app));
await app.listen(0, '127.0.0.1');
process.on('message', (command: string) => COMMANDS[command]?.());
process.send?.({ port: (app.getHttpServer().address() as AddressInfo).port });
