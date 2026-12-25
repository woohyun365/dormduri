import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_ACCESS_METADATA_KEY,
  AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY,
} from '../../platform/security/access/auth-access.decorator.js';
import { AuthRealtimeTicketController } from './auth-realtime-ticket.controller.js';

describe('AuthRealtimeTicketController', () => {
  const tickets = { issueTicket: vi.fn() };
  const limiter = { consumeTicket: vi.fn() };
  const metrics = { recordTicketRateLimitRejection: vi.fn() };
  const controller = new AuthRealtimeTicketController(
    tickets as never,
    limiter as never,
    metrics as never,
  );
  const authUser = {
    id: 'user-1',
    sessionId: 'session-1',
    gender: 'M' as const,
    campus: 'CHUNCHEON' as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    limiter.consumeTicket.mockReturnValue({
      allowed: true,
      retryAfterSeconds: 0,
      scope: 'realtime:ticket:user',
    });
    tickets.issueTicket.mockResolvedValue({
      ticket: 'ticket-1',
      expiresAt: '2026-12-20T00:01:00.000Z',
    });
  });

  it('is a protected route that a synthetic account may call', () => {
    expect(Reflect.getMetadata(AUTH_ACCESS_METADATA_KEY, AuthRealtimeTicketController)).toBe(
      'protected',
    );
    const handler: unknown = Object.getOwnPropertyDescriptor(
      AuthRealtimeTicketController.prototype,
      'issueRealtimeTicket',
    )?.value;
    expect(typeof handler).toBe('function');
    expect(
      Reflect.getMetadata(AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY, handler as object),
    ).toBe(true);
  });

  it('issues a 60-second ticket for the signed-in session after the user and IP budgets', async () => {
    await expect(
      controller.issueRealtimeTicket(authUser, { requestIp: '203.0.113.20' }),
    ).resolves.toEqual({ ticket: 'ticket-1', expiresAt: '2026-12-20T00:01:00.000Z' });

    expect(limiter.consumeTicket).toHaveBeenCalledExactlyOnceWith({
      userId: 'user-1',
      ip: '203.0.113.20',
    });
    expect(tickets.issueTicket).toHaveBeenCalledExactlyOnceWith({
      userId: 'user-1',
      sessionId: 'session-1',
    });
  });

  it('keys an unknown request IP on one shared bucket', async () => {
    await controller.issueRealtimeTicket(authUser, { requestIp: null });

    expect(limiter.consumeTicket).toHaveBeenCalledExactlyOnceWith({
      userId: 'user-1',
      ip: 'unknown',
    });
  });

  it('refuses an actor without a session as unauthenticated before any budget', async () => {
    await expect(
      controller.issueRealtimeTicket(
        { ...authUser, sessionId: undefined },
        { requestIp: '203.0.113.20' },
      ),
    ).rejects.toMatchObject({ response: { code: 'UNAUTHENTICATED' } });
    expect(limiter.consumeTicket).not.toHaveBeenCalled();
    expect(tickets.issueTicket).not.toHaveBeenCalled();
  });

  it('refuses over budget with 429, the scope and the metric, and issues no ticket', async () => {
    limiter.consumeTicket.mockReturnValueOnce({
      allowed: false,
      retryAfterSeconds: 30,
      scope: 'realtime:ticket:ip',
    });

    await expect(
      controller.issueRealtimeTicket(authUser, { requestIp: '203.0.113.20' }),
    ).rejects.toMatchObject({
      status: 429,
      response: {
        code: 'REALTIME_RATE_LIMITED',
        retryAfterSeconds: 30,
        scope: 'realtime:ticket:ip',
      },
    });
    expect(metrics.recordTicketRateLimitRejection).toHaveBeenCalledExactlyOnceWith(
      'realtime:ticket:ip',
    );
    expect(tickets.issueTicket).not.toHaveBeenCalled();
  });
});
