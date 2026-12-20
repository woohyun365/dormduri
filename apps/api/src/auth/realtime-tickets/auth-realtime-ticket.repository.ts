import { Injectable } from '@nestjs/common';
import { consumeAuthRealtimeTicket } from '@repo/database/sql';
import { PrismaService } from '../../platform/database/prisma.service.js';

export interface AuthRealtimeTicketCreateInput {
  ticketHash: string;
  sessionId: string;
  userId: string;
  ttlSeconds: number;
}

/** The auth realtime ticket table (realtime platform plan D-RT3): one row per ticket, keyed by its sha256 hash. */
@Injectable()
export class AuthRealtimeTicketRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Writes the ticket row. Its creation and expiry come from one database clock read, the clock the consumption
   * compares with, so the row lasts exactly the TTL.
   */
  async create(input: AuthRealtimeTicketCreateInput): Promise<Date> {
    const databaseNow = await this.prisma.getDatabaseNow();
    const expiresAt = new Date(databaseNow.getTime() + input.ttlSeconds * 1_000);
    await this.prisma.authRealtimeTicket.create({
      data: {
        ticketHash: input.ticketHash,
        sessionId: input.sessionId,
        userId: input.userId,
        expiresAt,
        createdAt: databaseNow,
      },
      select: { ticketHash: true },
    });
    return expiresAt;
  }

  /**
   * Deletes the ticket once if it has not expired and returns its session. Two instances that read the same ticket
   * race on one DELETE: only one gets the row.
   */
  async consume(ticketHash: string): Promise<{ sessionId: string; userId: string } | null> {
    const [row] = await this.prisma.$queryRawTyped(consumeAuthRealtimeTicket(ticketHash));
    return row ?? null;
  }
}
