import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { realtimeTicketSchema, type RealtimeTicketResponse } from '@repo/shared/realtime';
import type {
  RealtimeConnectionUser,
  RealtimeTicketConsumerPort,
} from '#platform/realtime/connection/realtime-ticket-consumer.port.js';
import { CurrentSessionQuery } from '../sessions/current-session.query.js';
import { hashOpaqueToken } from '../sessions/opaque-token.js';
import { AuthRealtimeTicketRepository } from './auth-realtime-ticket.repository.js';

/** A ticket opens one socket within this many seconds of its issue. */
export const AUTH_REALTIME_TICKET_TTL_SECONDS = 60;
const AUTH_REALTIME_TICKET_BYTES = 32;

/**
 * One-time realtime connection tickets (realtime platform plan D-RT3). Issue binds a random ticket to the signed-in
 * session in the database, so any API instance can consume it. Only its sha256 hash is stored; the access token is
 * not. Consumption deletes the row once before it expires and judges the session by the session rules of the HTTP
 * guard without the access token: a revoked or expired session, a deleted, suspended or banned account and a member who
 * owes reconsent are refused. It is the platform ticket consumer port AuthModule binds for every namespace.
 */
@Injectable()
export class AuthRealtimeTicketService implements RealtimeTicketConsumerPort {
  constructor(
    private readonly repository: AuthRealtimeTicketRepository,
    private readonly currentSessionQuery: CurrentSessionQuery,
  ) {}

  async issueTicket(input: { userId: string; sessionId: string }): Promise<RealtimeTicketResponse> {
    const ticket = randomBytes(AUTH_REALTIME_TICKET_BYTES).toString('base64url');
    const expiresAt = await this.repository.create({
      ticketHash: hashOpaqueToken(ticket),
      sessionId: input.sessionId,
      userId: input.userId,
      ttlSeconds: AUTH_REALTIME_TICKET_TTL_SECONDS,
    });
    return { ticket, expiresAt: expiresAt.toISOString() };
  }

  async consumeTicket(ticket: string | null | undefined): Promise<RealtimeConnectionUser | null> {
    // A value that is not a ticket never reaches the database.
    const parsed = realtimeTicketSchema.safeParse(ticket);
    if (!parsed.success) {
      return null;
    }

    const consumed = await this.repository.consume(hashOpaqueToken(parsed.data));
    if (!consumed) {
      return null;
    }

    const actor = await this.currentSessionQuery.resolveSessionActorContext(consumed.sessionId);
    if (!actor || actor.reconsentRequired || actor.id !== consumed.userId) {
      return null;
    }
    return {
      id: actor.id,
      sessionId: actor.sessionId,
      accountKind: actor.accountKind === 'MEMBER' ? 'member' : 'synthetic',
    };
  }
}
