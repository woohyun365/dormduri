import { afterEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule, type ConfigType } from '@nestjs/config';
import { HttpAdapterHost, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { request as httpRequest } from 'node:http';
import { randomBytes } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import type { Socket } from 'node:net';
import request from 'supertest';
import { ChatController } from '../chat/chat.controller.js';
import { ChatService } from '../chat/application/chat.service.js';
import { ChatThreadContextResolver } from '../chat/context/chat-thread-context.resolver.js';
import { AuthenticatedUserGuard } from '../auth/access/authenticated-user.guard.js';
import { AuthActorContextResolver } from '../auth/application/auth-actor-context.resolver.js';
import { ApiExceptionFilter } from '../platform/http/api-exception.filter.js';
import { PrometheusRegistryService } from '../platform/observability/metrics/prometheus-registry.service.js';
import observabilityConfig from '../platform/observability/observability.config.js';
import chatRealtimeConfig from '../chat/realtime/chat-realtime.config.js';
import { CHAT_REALTIME_NAMESPACE } from '../chat/realtime/chat-realtime.constants.js';
import { ChatRealtimeGateway } from '../chat/realtime/chat-realtime.gateway.js';
import { ChatRealtimeAuthService } from '../chat/realtime/chat-realtime-auth.service.js';
import { ChatRealtimePublisher } from '../chat/realtime/chat-realtime-publisher.js';
import { ChatRealtimeRateLimiterService } from '../chat/realtime/chat-realtime-rate-limiter.service.js';
import { ChatRealtimeMetricsService } from '../chat/realtime/chat-realtime.metrics.js';
import { ChatRealtimeTicketService } from '../chat/realtime/chat-realtime-ticket.service.js';
import { createHttpAdapter } from '../platform/http/http-adapter.js';
import { RealtimeConnectionLimiterService } from './connection/realtime-connection-limiter.service.js';
import { registerRealtimeNamespace } from './namespaces/register-realtime-namespace.js';
import { RealtimeMetricsService } from './observability/realtime.metrics.js';
import realtimePlatformConfig from './realtime-platform.config.js';
import { RealtimeModule } from './realtime.module.js';
import { RealtimeIoAdapter } from './transport/realtime-io.adapter.js';

const origin = 'https://api.example';
const actor = (token = 'synthetic') => ({
  id: token,
  actorId: token,
  actorType: 'USER',
  sessionId: token,
  campus: 'CHUNCHEON',
  gender: 'M',
  capabilities: [],
  accountKind: 'MEMBER',
});
let app: INestApplication | undefined;
const sockets: Socket[] = [];
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await app?.close();
  app = undefined;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function initialize(overrides: Record<string, string | undefined> = {}) {
  for (const [key, value] of Object.entries({
    NODE_ENV: 'test',
    REALTIME_TRUST_PROXY: 'true',
    HTTP_TRUST_PROXY_HOPS: '0',
    HTTP_TRUST_PROXY_CIDRS: '127.0.0.1',
    REALTIME_ALLOWED_ORIGINS: origin,
    CHAT_REALTIME_TICKET_IP_LIMIT: '1',
    CHAT_REALTIME_TICKET_USER_LIMIT: '100',
    REALTIME_WS_CONNECT_IP_LIMIT: '1',
    METRICS_ENABLED: 'true',
    ...overrides,
  }))
    vi.stubEnv(key, value);
  // Gateway was imported before these values. Only the DI-time snapshot may activate hooks.
  const module = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [chatRealtimeConfig, realtimePlatformConfig, observabilityConfig],
      }),
      RealtimeModule,
    ],
    controllers: [ChatController],
    providers: [
      ...registerRealtimeNamespace({
        namespace: CHAT_REALTIME_NAMESPACE,
        gateway: ChatRealtimeGateway,
        ticketConsumer: ChatRealtimeAuthService,
      }),
      ChatRealtimeRateLimiterService,
      ChatRealtimeMetricsService,
      { provide: ChatService, useValue: {} },
      { provide: ChatThreadContextResolver, useValue: {} },
      {
        provide: ChatRealtimeTicketService,
        useValue: {
          issueTicketFromAccessToken: (token: string) => Promise.resolve({ ticket: token }),
        },
      },
      {
        provide: ChatRealtimeAuthService,
        useValue: {
          consumeTicket: (token: string) => Promise.resolve(token ? actor(token) : null),
          canSubscribeThread: () => Promise.resolve(false),
        },
      },
      { provide: ChatRealtimePublisher, useValue: { bindServer: vi.fn() } },
      {
        provide: AuthActorContextResolver,
        useValue: { resolveCurrentUserContext: (token: string) => Promise.resolve(actor(token)) },
      },
      AuthenticatedUserGuard,
      Reflector,
    ],
  }).compile();
  app = module.createNestApplication(createHttpAdapter(false), { logger: false });
  const settings = module.get<ConfigType<typeof realtimePlatformConfig>>(
    realtimePlatformConfig.KEY,
  );
  app.useWebSocketAdapter(new RealtimeIoAdapter(app, settings, module.get(RealtimeMetricsService)));
  app.useGlobalGuards(module.get(AuthenticatedUserGuard));
  app.useGlobalFilters(
    new ApiExceptionFilter(
      { write: vi.fn() } as never,
      { recordException: vi.fn() } as never,
      module.get(HttpAdapterHost),
    ),
  );
  await app.listen(0, '127.0.0.1');
  return {
    app,
    url: await app.getUrl(),
    limiter: module.get(RealtimeConnectionLimiterService),
    metrics: module.get(RealtimeMetricsService),
    prometheus: module.get(PrometheusRegistryService),
    settings,
  };
}

// Small bounded wire client: proves actual Engine.IO + namespace connection without a new dependency.
async function websocket(
  base: string,
  forwarded: string | string[],
  options: { sid?: string; expectedPacket?: string; ticket?: string; origin?: string } = {},
) {
  const target = new URL('/socket.io/?EIO=4&transport=websocket', base);
  if (options.sid) target.searchParams.set('sid', options.sid);
  const ticket = options.ticket ?? randomBytes(8).toString('hex');
  return new Promise<{ status: number; packet: string }>((resolve, reject) => {
    const req = httpRequest(target, {
      headers: {
        Origin: options.origin ?? origin,
        'x-forwarded-for': forwarded,
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
      },
    });
    const timeout = setTimeout(() => {
      req.destroy();
      reject(new Error('WebSocket namespace timeout'));
    }, 3000);
    req.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    req.once('response', (response) => {
      // A refused upgrade answers with a plain HTTP response; keep its body for the reason.
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        body += chunk;
      });
      response.once('end', () => {
        clearTimeout(timeout);
        resolve({ status: response.statusCode ?? 0, packet: body });
      });
    });
    req.once('upgrade', (_response, socket, head) => {
      sockets.push(socket);
      let buffered = Buffer.alloc(0);
      const send = (text: string) => {
        const payload = Buffer.from(text);
        const mask = randomBytes(4);
        if (payload.length >= 126) throw new Error('Fixture packet too long');
        socket.write(
          Buffer.concat([
            Buffer.from([0x81, 0x80 | payload.length]),
            mask,
            Buffer.from(payload.map((byte, index) => byte ^ mask[index % 4]!)),
          ]),
        );
      };
      const receive = (chunk: Buffer) => {
        buffered = Buffer.concat([buffered, chunk]);
        while (buffered.length >= 2) {
          const kind = buffered[0]! & 15;
          let length = buffered[1]! & 127;
          let offset = 2;
          if (length === 126) {
            if (buffered.length < 4) return;
            length = buffered.readUInt16BE(2);
            offset = 4;
          }
          if (length === 127) {
            clearTimeout(timeout);
            reject(new Error('Unbounded fixture frame'));
            socket.destroy();
            return;
          }
          if (buffered.length < offset + length) return;
          const packet = buffered.subarray(offset, offset + length).toString();
          buffered = buffered.subarray(offset + length);
          if (kind !== 1) continue;
          if (packet.startsWith('0')) send(`40/chat,${JSON.stringify({ ticket })}`);
          if (packet === '3probe') {
            send('5');
            send(`40/chat,${JSON.stringify({ ticket })}`);
          }
          if (packet.startsWith(options.expectedPacket ?? '40/chat,')) {
            clearTimeout(timeout);
            resolve({ status: 101, packet });
            return;
          }
        }
      };
      if (options.sid) send('2probe');
      socket.on('data', receive);
      if (head.length) receive(head);
      socket.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });
    req.end();
  });
}

describe('actual Nest realtime proxy initialization and transport boundaries', () => {
  it('실제 auth 거절 disconnect hook은 다른 counted connection의 gauge/admission을 보존한다', async () => {
    const events = new EventEmitter();
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Rebound to each real gateway with .call below.
    const originalDisconnect = ChatRealtimeGateway.prototype.handleDisconnect;
    const disconnect = vi
      .spyOn(ChatRealtimeGateway.prototype, 'handleDisconnect')
      .mockImplementation(function (this: ChatRealtimeGateway, client) {
        originalDisconnect.call(this, client);
        events.emit('disconnected');
      });
    const running = await initialize();
    const originalConnected = running.metrics.recordSocketConnected.bind(running.metrics);
    vi.spyOn(running.metrics, 'recordSocketConnected').mockImplementation(() => {
      originalConnected();
      events.emit('counted');
    });
    // A namespace ACK precedes async auth/join; wait for actual accounting instead.
    await Promise.all([
      once(events, 'counted', { signal: AbortSignal.timeout(3000) }),
      websocket(running.url, '203.0.113.1', { ticket: 'live-b' }),
    ]);
    expect(running.metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
    expect(running.limiter.getUserSocketCountForTest('live-b')).toBe(1);
    const [, rejected] = await Promise.all([
      once(events, 'disconnected', { signal: AbortSignal.timeout(3000) }),
      websocket(running.url, '203.0.113.2', { ticket: '', expectedPacket: '42/chat,' }),
    ]);
    expect(rejected.packet).toContain('realtime.error');
    expect(rejected.packet).toContain('REALTIME_UNAUTHENTICATED');
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(running.metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
    expect(running.limiter.getUserSocketCountForTest('live-b')).toBe(1);
    const closed = once(events, 'disconnected', { signal: AbortSignal.timeout(3000) });
    sockets[0]!.destroy();
    await closed;
    expect(disconnect).toHaveBeenCalledTimes(2);
    expect(running.metrics.snapshot()).toMatchObject({ connectedSockets: 0, totalConnections: 1 });
    expect(running.limiter.getUserSocketCountForTest('live-b')).toBe(0);
  });

  it('polling handshake is not a transport: Engine.IO answers 400 Transport unknown', async () => {
    const running = await initialize();
    const response = await request(running.url)
      .get('/socket.io/?EIO=4&transport=polling')
      .set('Origin', origin)
      .set('x-forwarded-for', '203.0.113.1');
    expect(response.status).toBe(400);
    expect(response.text).toContain('Transport unknown');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    expect((await websocket(running.url, '203.0.113.1')).packet).toContain('40/chat,');
  });

  it.each(['websocket'] as const)(
    '%s preserves distinct client buckets at root and gateway using the same DI snapshot',
    async () => {
      const running = await initialize();
      const connect = websocket;
      const gatewayLimit = vi.spyOn(running.limiter, 'consumeConnectIp');
      // Changing env after assembly must not alter only one transport or the HTTP ticket path.
      vi.stubEnv('REALTIME_TRUST_PROXY', 'false');
      vi.stubEnv('REALTIME_ALLOWED_ORIGINS', 'https://evil.example');
      const first = await connect(running.url, '203.0.113.1');
      expect(first.packet).toContain('40/chat,');
      expect(gatewayLimit).toHaveBeenCalledWith({ ip: '203.0.113.1' });
      expect((await connect(running.url, '203.0.113.1')).status).toBe(400);
      expect((await connect(running.url, '203.0.113.2')).packet).toContain('40/chat,');
      const ticket = (ip: string, user: string) =>
        request(running.url)
          .post('/api/chat/realtime/tickets')
          .auth(user, { type: 'bearer' })
          .set('x-forwarded-for', ip);
      expect((await ticket('203.0.113.1', 'u1')).status).toBe(201);
      expect((await ticket('203.0.113.1', 'u2')).status).toBe(429);
      expect((await ticket('203.0.113.2', 'u3')).status).toBe(201);
    },
  );
  it.each(['websocket'] as const)(
    '%s untrusted peer prefix rotation shares the raw-peer budget',
    async () => {
      const running = await initialize({ HTTP_TRUST_PROXY_CIDRS: '192.0.2.2' });
      const connect = websocket;
      const gatewayLimit = vi.spyOn(running.limiter, 'consumeConnectIp');
      expect((await connect(running.url, '203.0.113.1')).packet).toContain('40/chat,');
      expect(gatewayLimit).toHaveBeenCalledWith({ ip: '127.0.0.1' });
      expect((await connect(running.url, '203.0.113.2')).status).toBe(400);
    },
  );
  it('origin rejection is a 400 without upgrade, is counted, and spends no budget', async () => {
    const running = await initialize();
    const refused = await websocket(running.url, '203.0.113.1', {
      origin: 'https://evil.example',
    });
    expect(refused.status).toBe(400);
    expect(refused.packet).toContain('Forbidden');
    expect(running.metrics.snapshot()).toMatchObject({ originRejections: 1 });
    expect((await websocket(running.url, '203.0.113.1')).status).toBe(101);
    expect(running.metrics.snapshot().originRejections).toBe(1);
    expect(running.metrics.snapshot().rateLimitRejections).toEqual({});
    expect(await running.prometheus.metrics()).toMatch(
      /^api_realtime_rejections_total\{namespace="none",reason="origin",scope="handshake"[^}]*\} 1$/m,
    );
  });
  it('wire duplicate XFF is not an identity', async () => {
    const running = await initialize();
    const first = await websocket(running.url, ['203.0.113.1', '203.0.113.2']);
    expect(first.status).toBe(101);
    expect(first.packet).toContain('40/chat,');
    expect((await websocket(running.url, ['203.0.113.3', '203.0.113.4'])).status).toBe(400);
    expect(running.metrics.snapshot()).toMatchObject({
      rateLimitRejections: { 'realtime:handshake:ip': 1 },
    });
  });
  it('DI origin mutation cannot change admission', async () => {
    const running = await initialize();
    if (running.settings.allowedOrigins === false) throw new Error('Missing fixture origins');
    expect(Reflect.set(running.settings.allowedOrigins, '0', 'https://evil.example')).toBe(false);
    expect(
      (await websocket(running.url, '203.0.113.1', { origin: 'https://evil.example' })).status,
    ).toBe(400);
    expect((await websocket(running.url, '203.0.113.1')).status).toBe(101);
  });

  it.each(['websocket'] as const)(
    '%s proves the independent gateway budget denies after root admission',
    async () => {
      const running = await initialize();
      running.limiter.consumeConnectIp({ ip: '203.0.113.1' });
      const result = await websocket(running.url, '203.0.113.1', { expectedPacket: '42/chat,' });
      expect(result.status).toBe(101);
      expect(result.packet).toContain('REALTIME_RATE_LIMITED');
    },
  );

  it.each([
    { HTTP_TRUST_PROXY_CIDRS: '' },
    { HTTP_TRUST_PROXY_HOPS: '1', HTTP_TRUST_PROXY_CIDRS: '' },
    { HTTP_TRUST_PROXY_HOPS: '1' },
    { HTTP_TRUST_PROXY_CIDRS: 'loopback' },
  ])(
    'invalid DI configuration never creates a Socket.IO root or listener: %j',
    async (overrides) => {
      const createRoot = vi.spyOn(RealtimeIoAdapter.prototype, 'createIOServer');
      await expect(initialize(overrides)).rejects.toThrow();
      expect(createRoot).not.toHaveBeenCalled();
      expect(app).toBeUndefined();
    },
  );
});
