import type { INestApplication } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  realtimeConnectionFailureReasonSchema,
  realtimeTicketResponseSchema,
} from '@repo/shared/realtime';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../../../src/app/app.module.js';
import { NOTIFICATION_REALTIME_NAMESPACE } from '#engagement/notifications/realtime/notification-realtime.constants.js';
import { createHttpAdapter } from '#platform/http/http-adapter.js';
import { RealtimeMetricsService } from '#platform/realtime/observability/realtime.metrics.js';
import realtimePlatformConfig from '#platform/realtime/realtime-platform.config.js';
import { RealtimeClusterAdapterService } from '#platform/realtime/transport/realtime-cluster-adapter.service.js';
import { RealtimeIoAdapter } from '#platform/realtime/transport/realtime-io.adapter.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { createSessionHttp } from '../../user/auth/session-http.fixture.js';

/** The Web origin of the cross-app harness (e2e/support/ports.ts): its API admits this origin and no other. */
const WEB_ORIGIN = 'http://127.0.0.1:3000';
const FAILURE_METRIC = 'api_realtime_client_connection_failures_total';
const REASONS = realtimeConnectionFailureReasonSchema.options;

/**
 * What the Web ingress relies on in a whole API process: a browser on the Web origin opens the socket with its ticket,
 * and a browser that could not reports it without a session. Coverage: security-boundary.
 */
describe('Realtime Web ingress', () => {
  const suite = useIntegrationTestSuite('realtime_web_ingress', { truncateBeforeEach: false });
  const sessions = createSessionHttp(suite);
  const sockets: ClientSocket[] = [];
  let app: INestApplication;

  beforeAll(async () => {
    vi.stubEnv('REALTIME_ALLOWED_ORIGINS', WEB_ORIGIN);
    try {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
      app = moduleRef.createNestApplication(createHttpAdapter(false), { logger: false });
      app.useWebSocketAdapter(
        new RealtimeIoAdapter(
          app,
          app.get<ConfigType<typeof realtimePlatformConfig>>(realtimePlatformConfig.KEY),
          app.get(RealtimeMetricsService),
          app.get(RealtimeClusterAdapterService),
        ),
      );
      await app.listen(0, '127.0.0.1');
    } finally {
      vi.unstubAllEnvs();
    }
  }, 60_000);

  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.disconnect();
  });

  afterAll(async () => {
    await app?.close();
  });

  const http = () => request(app.getHttpServer() as Parameters<typeof request>[0]);

  /** The exported samples; the registry writes label values in lower case. */
  async function failureSamples(): Promise<Record<string, number>> {
    const scrape = await http().get('/internal/metrics').expect(200);
    return Object.fromEntries(
      [
        ...scrape.text.matchAll(
          new RegExp(`^${FAILURE_METRIC}\\{reason="(\\w+)"[^}]*\\} (\\d+)$`, 'gm'),
        ),
      ].map(([, reason, value]) => [reason!, Number(value)]),
    );
  }

  async function open(accessToken: string, origin: string): Promise<'connected' | 'refused'> {
    const issued = await http()
      .post('/api/realtime/tickets')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(201);
    const socket = io(`${await app.getUrl()}${NOTIFICATION_REALTIME_NAMESPACE}`, {
      transports: ['websocket'],
      auth: { ticket: realtimeTicketResponseSchema.parse(issued.body).ticket },
      extraHeaders: { Origin: origin },
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    return new Promise((resolve) => {
      socket.once('connect', () => resolve('connected'));
      socket.once('connect_error', () => resolve('refused'));
    });
  }

  it('the Web origin opens the socket with its ticket and another origin does not', async () => {
    const email = 'realtime-web-ingress@kangwon.ac.kr';
    await sessions.createAccount(email);
    const { accessToken } = await sessions.signIn(email);

    await expect(open(accessToken, WEB_ORIGIN)).resolves.toBe('connected');
    await expect(open(accessToken, 'https://evil.example')).resolves.toBe('refused');
    expect(app.get(RealtimeMetricsService).snapshot()).toMatchObject({ originRejections: 1 });
    // The browser failure alert divides by these two issued tickets, read with exactly these labels
    // (infra/observability/prometheus/rules/api-alerts.yml).
    const scrape = await http().get('/internal/metrics').expect(200);
    const issued = scrape.text
      .split('\n')
      .filter(
        (line) =>
          line.startsWith('api_http_requests_total{') &&
          line.includes('method="POST"') &&
          line.includes('route="/api/realtime/tickets"') &&
          line.includes('status_class="2xx"'),
      );
    expect(issued).toHaveLength(1);
    expect(issued[0]).toMatch(/ 2$/u);
  });

  it('a failure report needs no session, adds to its reason and stops at 60 a minute', async () => {
    // A new process shows every reason at 0, so the alert reads a number before the first report.
    expect(await failureSamples()).toEqual(
      Object.fromEntries(REASONS.map((reason) => [reason.toLowerCase(), 0])),
    );

    const report = () =>
      http().post('/api/realtime/connection-failures').send({ reason: 'WEBSOCKET_ERROR' });
    for (let index = 0; index < 60; index += 1) {
      const response = await report();
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ success: true });
    }
    expect((await report()).status).toBe(429);

    expect(await failureSamples()).toEqual({
      websocket_error: 60,
      connect_timeout: 0,
      reconnect_failed: 0,
    });
  });
});
