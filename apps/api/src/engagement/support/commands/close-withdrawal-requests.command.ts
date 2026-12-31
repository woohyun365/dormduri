import { Injectable } from '@nestjs/common';
import type { OpenSupportTicket } from '@repo/support-data-access';
import { PrismaService } from '#platform/database/prisma.service.js';
import { SupportTicketRepository } from '../repositories/support-ticket.repository.js';

/** The member's own words, so the operators and the member read in the inquiry who ended it. */
const CANCEL_MESSAGE = '탈퇴 요청을 철회합니다.';

/** Undoes the ones already closed when another one moved since it was read. */
class RequestMovedError extends Error {}

/**
 * Closes the withdrawal requests a member takes back, each with the member's message and only as it was read. The one
 * case in which a member ends an inquiry (support-communication.md SC-R2); nobody is notified.
 */
@Injectable()
export class CloseWithdrawalRequestsCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SupportTicketRepository,
  ) {}

  async execute(input: {
    requesterUserId: string;
    requests: readonly OpenSupportTicket[];
  }): Promise<boolean> {
    const now = await this.prisma.getDatabaseNow();
    try {
      await this.prisma.runSerializableTransaction(async (tx) => {
        for (const request of input.requests) {
          const closed = await this.repository.closeAsRead({ client: tx, ticket: request, now });
          if (!closed) throw new RequestMovedError();
          await this.repository.createMessage({
            client: tx,
            ticketId: request.id,
            senderType: 'USER',
            senderUserId: input.requesterUserId,
            body: CANCEL_MESSAGE,
            now,
          });
        }
      });
    } catch (error) {
      if (error instanceof RequestMovedError) return false;
      throw error;
    }
    return true;
  }
}
