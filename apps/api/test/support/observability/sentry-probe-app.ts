// A small API that the Sentry recording spec runs in its own process, loaded like the production image:
// `node --import instrument sentry-probe-app`. It listens on a random port and takes commands over IPC.
import { Controller, Get, Module, Param, Post } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@repo/database/client';
import type { AddressInfo } from 'node:net';
import { ApiExceptionFilter } from '../../../src/platform/http/api-exception.filter.js';
import { createHttpAdapter } from '../../../src/platform/http/http-adapter.js';
import { AppLoggerService } from '../../../src/platform/observability/logging/app-logger.service.js';
import { RequestRouteTemplateGuard } from '../../../src/platform/observability/logging/request-route-template.guard.js';
import { HttpMetricsService } from '../../../src/platform/observability/metrics/http-metrics.service.js';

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
}

@Controller('health')
class HealthController {
  @Get('ready')
  ready() {
    return { ok: true };
  }
}

@Module({
  controllers: [ProbeController, HealthController],
  providers: [
    { provide: AppLoggerService, useValue: { write: () => undefined } },
    { provide: HttpMetricsService, useValue: { recordException: () => undefined } },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_GUARD, useClass: RequestRouteTemplateGuard },
  ],
})
class ProbeModule {}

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
await app.listen(0, '127.0.0.1');
process.on('message', (command: string) => COMMANDS[command]?.());
process.send?.({ port: (app.getHttpServer().address() as AddressInfo).port });
