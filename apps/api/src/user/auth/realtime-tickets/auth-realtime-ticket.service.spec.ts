import { beforeEach, describe, expect, it, vi } from 'vitest';
import { realtimeTicketResponseSchema } from '@repo/shared/realtime';
import { hashOpaqueToken } from '../sessions/opaque-token.js';
import {
  AUTH_REALTIME_TICKET_TTL_SECONDS,
  AuthRealtimeTicketService,
} from './auth-realtime-ticket.service.js';

const member = {
  id: 'user-1',
  actorId: 'user-1',
  actorType: 'USER',
  sessionId: 'session-1',
  campus: 'CHUNCHEON',
  gender: 'M',
  capabilities: [],
  accountKind: 'MEMBER',
  reconsentRequired: false,
} as const;

describe('AuthRealtimeTicketService', () => {
  const repository = { create: vi.fn(), consume: vi.fn() };
  const currentSessionQuery = { resolveSessionActorContext: vi.fn() };
  const service = new AuthRealtimeTicketService(repository as never, currentSessionQuery as never);

  beforeEach(() => {
    vi.clearAllMocks();
    repository.create.mockResolvedValue(new Date('2026-12-20T00:01:00.000Z'));
  });

  it('issues a contract-shaped random ticket and stores only its hash for the session', async () => {
    const first = await service.issueTicket({ userId: 'user-1', sessionId: 'session-1' });
    const second = await service.issueTicket({ userId: 'user-1', sessionId: 'session-1' });

    expect(realtimeTicketResponseSchema.parse(first)).toEqual(first);
    expect(first.expiresAt).toBe('2026-12-20T00:01:00.000Z');
    expect(second.ticket).not.toBe(first.ticket);
    expect(repository.create).toHaveBeenNthCalledWith(1, {
      ticketHash: hashOpaqueToken(first.ticket),
      sessionId: 'session-1',
      userId: 'user-1',
      ttlSeconds: AUTH_REALTIME_TICKET_TTL_SECONDS,
    });
    expect(JSON.stringify(repository.create.mock.calls)).not.toContain(first.ticket);
    expect(AUTH_REALTIME_TICKET_TTL_SECONDS).toBe(60);
  });

  it('consumes a ticket by its hash and returns the session, the user and the member kind', async () => {
    const { ticket } = await service.issueTicket({ userId: 'user-1', sessionId: 'session-1' });
    repository.consume.mockResolvedValueOnce({ sessionId: 'session-1', userId: 'user-1' });
    currentSessionQuery.resolveSessionActorContext.mockResolvedValueOnce(member);

    await expect(service.consumeTicket(ticket)).resolves.toEqual({
      id: 'user-1',
      sessionId: 'session-1',
      accountKind: 'member',
    });
    expect(repository.consume).toHaveBeenCalledExactlyOnceWith(hashOpaqueToken(ticket));
    expect(currentSessionQuery.resolveSessionActorContext).toHaveBeenCalledExactlyOnceWith(
      'session-1',
    );
  });

  it.each(['SYNTHETIC_UNATTENDED', 'SYNTHETIC_OWNER_CHECK'] as const)(
    'maps the %s account to the synthetic kind the namespace judges',
    async (accountKind) => {
      repository.consume.mockResolvedValueOnce({ sessionId: 'session-1', userId: 'user-1' });
      currentSessionQuery.resolveSessionActorContext.mockResolvedValueOnce({
        ...member,
        accountKind,
      });

      await expect(service.consumeTicket('a'.repeat(43))).resolves.toMatchObject({
        accountKind: 'synthetic',
      });
    },
  );

  it.each([undefined, null, '', 'short', 'a'.repeat(44), `${'a'.repeat(42)}=`])(
    'refuses a value that is not a ticket (%s) without touching the database',
    async (ticket) => {
      await expect(service.consumeTicket(ticket)).resolves.toBeNull();
      expect(repository.consume).not.toHaveBeenCalled();
    },
  );

  it('refuses a ticket the database no longer has: used, expired or never issued', async () => {
    repository.consume.mockResolvedValueOnce(null);

    await expect(service.consumeTicket('a'.repeat(43))).resolves.toBeNull();
    expect(currentSessionQuery.resolveSessionActorContext).not.toHaveBeenCalled();
  });

  it('refuses a consumed ticket whose session the HTTP guard would refuse', async () => {
    repository.consume.mockResolvedValueOnce({ sessionId: 'session-1', userId: 'user-1' });
    currentSessionQuery.resolveSessionActorContext.mockResolvedValueOnce(null);

    await expect(service.consumeTicket('a'.repeat(43))).resolves.toBeNull();
  });

  it('refuses a member who owes reconsent', async () => {
    repository.consume.mockResolvedValueOnce({ sessionId: 'session-1', userId: 'user-1' });
    currentSessionQuery.resolveSessionActorContext.mockResolvedValueOnce({
      ...member,
      reconsentRequired: true,
    });

    await expect(service.consumeTicket('a'.repeat(43))).resolves.toBeNull();
  });

  it('refuses a ticket whose stored user is not the session user', async () => {
    repository.consume.mockResolvedValueOnce({ sessionId: 'session-1', userId: 'user-2' });
    currentSessionQuery.resolveSessionActorContext.mockResolvedValueOnce(member);

    await expect(service.consumeTicket('a'.repeat(43))).resolves.toBeNull();
  });
});
