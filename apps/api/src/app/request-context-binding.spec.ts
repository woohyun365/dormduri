import { createRealtimePlatformSettings } from '#platform/realtime/realtime-platform.config.js';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { HttpAdapterHost, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthController } from '#user/auth/auth.controller.js';
import { AuthService } from '#user/auth/application/auth.service.js';
import { AuthActorContextResolver } from '#user/auth/application/auth-actor-context.resolver.js';
import { AuthenticatedUserGuard } from '#user/auth/access/authenticated-user.guard.js';
import { AuthRealtimeTicketController } from '#user/auth/realtime-tickets/auth-realtime-ticket.controller.js';
import { AuthRealtimeTicketService } from '#user/auth/realtime-tickets/auth-realtime-ticket.service.js';
import { RealtimeConnectionLimiterService } from '#platform/realtime/connection/realtime-connection-limiter.service.js';
import { RealtimeMetricsService } from '#platform/realtime/observability/realtime.metrics.js';
import { ApiExceptionFilter } from '#platform/http/api-exception.filter.js';
import { createHttpAdapter } from '#platform/http/http-adapter.js';

const actor = {
  id: 'user-1',
  actorId: 'user-1',
  actorType: 'USER',
  sessionId: 'session-1',
  campus: 'CHUNCHEON',
  gender: 'M',
  capabilities: ['auth:password:change:self'],
  accountKind: 'MEMBER',
};
const forwardedIp = '203.0.113.10';
const realIp = '203.0.113.20';
const localIp = '127.0.0.1';

// HTTP trust-proxy and realtime trust-proxy are independent policies. The ticket route is an HTTP route the BFF
// calls, so its IP is the HTTP trust address (D-RT13); the realtime trust governs only the socket handshake.
// HTTP trust is the adapter option from the env contract: two hops cover every forwarding
// chain below (socket peer and one forwarding proxy), so the client is the leftmost entry.
const TRUSTED_HTTP_PROXY_HOPS = 2;

describe.each([
  { httpTrust: false, realtimeTrust: false },
  { httpTrust: false, realtimeTrust: true },
  { httpTrust: true, realtimeTrust: false },
  { httpTrust: true, realtimeTrust: true },
])('request context binding: %j', ({ httpTrust, realtimeTrust }) => {
  let app: INestApplication;
  let url: string;
  const auth = { login: vi.fn(), getSession: vi.fn(), changePassword: vi.fn(), logout: vi.fn() };
  const resolver = { resolveCurrentUserContext: vi.fn() };
  const tickets = { issueTicket: vi.fn() };
  const metrics = { recordTicketRateLimitRejection: vi.fn() };
  let consumeTicket: MockInstance<RealtimeConnectionLimiterService['consumeTicket']>;
  const limiter = new RealtimeConnectionLimiterService(
    createRealtimePlatformSettings({
      REALTIME_TRUST_PROXY: String(realtimeTrust),
      HTTP_TRUST_PROXY_CIDRS: localIp,
      REALTIME_TICKET_USER_LIMIT: '1',
      REALTIME_TICKET_IP_LIMIT: '10',
    }),
  );

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [AuthController, AuthRealtimeTicketController],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: AuthActorContextResolver, useValue: resolver },
        { provide: AuthRealtimeTicketService, useValue: tickets },
        { provide: RealtimeConnectionLimiterService, useValue: limiter },
        { provide: RealtimeMetricsService, useValue: metrics },
        AuthenticatedUserGuard,
        Reflector,
      ],
    }).compile();
    app = module.createNestApplication(
      createHttpAdapter(httpTrust ? TRUSTED_HTTP_PROXY_HOPS : false),
      { logger: false },
    );
    app.useGlobalGuards(module.get(AuthenticatedUserGuard));
    app.useGlobalFilters(
      new ApiExceptionFilter(
        { write: vi.fn() } as never,
        { recordException: vi.fn() } as never,
        module.get(HttpAdapterHost),
      ),
    );
    await app.listen(0, localIp);
    url = await app.getUrl();
  });
  afterAll(async () => {
    if (app) await app.close();
  });
  beforeEach(() => {
    vi.clearAllMocks();
    consumeTicket = vi.spyOn(limiter, 'consumeTicket');
    limiter.resetForTest();
    limiter.setClockForTest(() => 1_000);
    resolver.resolveCurrentUserContext.mockImplementation((token: string | null) =>
      token === 'valid-token' ? actor : null,
    );
    for (const method of Object.values(auth)) method.mockResolvedValue({ success: true });
    tickets.issueTicket.mockResolvedValue({
      ticket: 'ticket-1',
      expiresAt: '2026-12-20T00:01:00.000Z',
    });
  });

  it('public login forwards HTTP IP and user-agent without resolving an actor', async () => {
    const response = await request(url)
      .post('/auth/login')
      .set('x-forwarded-for', `${forwardedIp}, 10.0.0.1`)
      .set('x-real-ip', realIp)
      .set('user-agent', 'context-test')
      .send({ email: 'TEST@kangwon.ac.kr', password: 'Test1234' });
    expect(response.status).toBe(200);
    expect(auth.login).toHaveBeenCalledExactlyOnceWith('test@kangwon.ac.kr', 'Test1234', false, {
      requestIp: httpTrust ? forwardedIp : localIp,
      userAgent: 'context-test',
    });
    expect(resolver.resolveCurrentUserContext).not.toHaveBeenCalled();
  });

  it.each([undefined, 'valid-token', 'invalid-token'])(
    'optional session keeps token %s and missing UA',
    async (token) => {
      const req = request(url).get('/auth/session').set('x-forwarded-for', forwardedIp);
      if (token) req.auth(token, { type: 'bearer' });
      expect((await req).status).toBe(200);
      const context = { requestIp: httpTrust ? forwardedIp : localIp, userAgent: null };
      expect(auth.getSession).toHaveBeenCalledExactlyOnceWith(token ?? null, context);
      if (token)
        expect(resolver.resolveCurrentUserContext).toHaveBeenCalledExactlyOnceWith(token, context);
      else expect(resolver.resolveCurrentUserContext).not.toHaveBeenCalled();
    },
  );

  it('protected guard attaches the same actor and forwards the same metadata as the handler', async () => {
    const response = await request(url)
      .post('/auth/change-password')
      .auth('valid-token', { type: 'bearer' })
      .set('user-agent', 'context-test')
      .set('x-forwarded-for', forwardedIp)
      .send({ currentPassword: 'Test1234', newPassword: 'NewPass1234' });
    expect(response.status).toBe(200);
    const context = { requestIp: httpTrust ? forwardedIp : localIp, userAgent: 'context-test' };
    expect(resolver.resolveCurrentUserContext).toHaveBeenCalledExactlyOnceWith(
      'valid-token',
      context,
    );
    expect(auth.changePassword).toHaveBeenCalledExactlyOnceWith(
      actor,
      'Test1234',
      'NewPass1234',
      context,
    );
    expect(auth.changePassword.mock.calls[0]?.[0]).toBe(actor);
  });

  it('authentication rejection precedes invalid body parsing and service work', async () => {
    const response = await request(url).post('/auth/change-password').send({ invalid: true });
    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(auth.changePassword).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'ticket IP is the HTTP trust address and the real-IP header is never one (forwarded=%s)',
    async (withForwarded) => {
      const req = request(url)
        .post('/api/realtime/tickets')
        .auth('valid-token', { type: 'bearer' })
        .set('x-real-ip', realIp);
      if (withForwarded) req.set('x-forwarded-for', `${forwardedIp}, 10.0.0.1`);
      const response = await req;
      expect(response.status).toBe(201);
      expect(response.body).toEqual({ ticket: 'ticket-1', expiresAt: '2026-12-20T00:01:00.000Z' });
      expect(consumeTicket).toHaveBeenCalledExactlyOnceWith({
        userId: actor.id,
        ip: httpTrust && withForwarded ? forwardedIp : localIp,
      });
      // The ticket is bound to the authenticated session, not to the raw access token.
      expect(tickets.issueTicket).toHaveBeenCalledExactlyOnceWith({
        userId: actor.id,
        sessionId: actor.sessionId,
      });
    },
  );

  it('single forwarded IP is the ticket IP only under HTTP trust, whatever the realtime trust', async () => {
    const response = await request(url)
      .post('/api/realtime/tickets')
      .auth('valid-token', { type: 'bearer' })
      .set('x-forwarded-for', forwardedIp);
    expect(response.status).toBe(201);
    expect(consumeTicket).toHaveBeenCalledExactlyOnceWith({
      userId: actor.id,
      ip: httpTrust ? forwardedIp : localIp,
    });
  });

  it('ticket limiter retains 429, retry-after, metric and no second ticket side effect', async () => {
    const issue = () =>
      request(url).post('/api/realtime/tickets').auth('valid-token', { type: 'bearer' });
    expect((await issue()).status).toBe(201);
    const response = await issue();
    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toBe('60');
    expect(response.body).toMatchObject({
      code: 'REALTIME_RATE_LIMITED',
      scope: 'realtime:ticket:user',
      retryAfterSeconds: 60,
    });
    expect(response.body).not.toHaveProperty('ticket');
    expect(metrics.recordTicketRateLimitRejection).toHaveBeenCalledExactlyOnceWith(
      'realtime:ticket:user',
    );
    expect(tickets.issueTicket).toHaveBeenCalledTimes(1);
  });

  it('unauthenticated ticket request never consumes the limiter or issues a ticket', async () => {
    expect((await request(url).post('/api/realtime/tickets')).status).toBe(401);
    expect(consumeTicket).not.toHaveBeenCalled();
    expect(tickets.issueTicket).not.toHaveBeenCalled();
  });
});

// The ticket IP budget is split only by the HTTP trust address (D-RT13): the forwarded IP the realtime trust accepts
// for the socket handshake never splits it when HTTP trust is off.
describe.each([{ httpTrust: false }, { httpTrust: true }])(
  'ticket IP budget under realtime trust: %j',
  ({ httpTrust }) => {
    let app: INestApplication;
    let url: string;
    const resolver = { resolveCurrentUserContext: vi.fn() };
    const tickets = { issueTicket: vi.fn() };
    const metrics = { recordTicketRateLimitRejection: vi.fn() };
    const limiter = new RealtimeConnectionLimiterService(
      createRealtimePlatformSettings({
        REALTIME_TRUST_PROXY: 'true',
        HTTP_TRUST_PROXY_CIDRS: localIp,
        REALTIME_TICKET_USER_LIMIT: '100',
        REALTIME_TICKET_IP_LIMIT: '1',
      }),
    );

    beforeAll(async () => {
      const module = await Test.createTestingModule({
        controllers: [AuthRealtimeTicketController],
        providers: [
          { provide: AuthActorContextResolver, useValue: resolver },
          { provide: AuthRealtimeTicketService, useValue: tickets },
          { provide: RealtimeConnectionLimiterService, useValue: limiter },
          { provide: RealtimeMetricsService, useValue: metrics },
          AuthenticatedUserGuard,
          Reflector,
        ],
      }).compile();
      app = module.createNestApplication(
        createHttpAdapter(httpTrust ? TRUSTED_HTTP_PROXY_HOPS : false),
        { logger: false },
      );
      app.useGlobalGuards(module.get(AuthenticatedUserGuard));
      app.useGlobalFilters(
        new ApiExceptionFilter(
          { write: vi.fn() } as never,
          { recordException: vi.fn() } as never,
          module.get(HttpAdapterHost),
        ),
      );
      await app.listen(0, localIp);
      url = await app.getUrl();
    });
    afterAll(async () => {
      if (app) await app.close();
    });
    beforeEach(() => {
      vi.clearAllMocks();
      limiter.resetForTest();
      limiter.setClockForTest(() => 1_000);
      resolver.resolveCurrentUserContext.mockImplementation((token: string | null) =>
        token ? { ...actor, id: token, actorId: token, sessionId: token } : null,
      );
      tickets.issueTicket.mockImplementation(({ userId }: { userId: string }) =>
        Promise.resolve({ ticket: userId, expiresAt: '2026-12-20T00:01:00.000Z' }),
      );
    });

    it('a second user behind the same address is refused and another address splits the budget only under HTTP trust', async () => {
      const ticket = (ip: string, user: string) =>
        request(url)
          .post('/api/realtime/tickets')
          .auth(user, { type: 'bearer' })
          .set('x-forwarded-for', ip);

      expect((await ticket('203.0.113.1', 'u1')).status).toBe(201);
      const refused = await ticket('203.0.113.1', 'u2');
      expect(refused.status).toBe(429);
      expect(refused.body).toMatchObject({
        code: 'REALTIME_RATE_LIMITED',
        scope: 'realtime:ticket:ip',
      });
      expect((await ticket('203.0.113.2', 'u3')).status).toBe(httpTrust ? 201 : 429);
      expect(tickets.issueTicket).toHaveBeenCalledTimes(httpTrust ? 2 : 1);
    });
  },
);
