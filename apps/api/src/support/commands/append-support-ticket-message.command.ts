import { Injectable } from '@nestjs/common';
import type {
  AppendSupportTicketMessageRequest,
  AppendSupportTicketMessageResponse,
  SupportTicketStatus,
} from '@repo/shared/support';
import {
  assertUserCanAppendSupportMessage,
  SupportTicketStateError,
} from '@repo/support-data-access';
import type { Prisma } from '@repo/database/client';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { supportErrors } from '../errors/support.errors.js';
import {
  toSupportTicketMessageResponse,
  toSupportTicketResponse,
} from '../presenters/support-ticket.presenter.js';
import {
  resolveSupportReplyRetryAt,
  SUPPORT_REPLY_RATE_LOOKBACK_MS,
  SUPPORT_REPLY_RATE_READ_LIMIT,
  SUPPORT_TICKET_RATE_READ_LIMIT,
} from '../policies/support-ticket-rate-limit.policy.js';
import { SupportTicketRepository } from '../repositories/support-ticket.repository.js';

@Injectable()
export class AppendSupportTicketMessageCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SupportTicketRepository,
  ) {}

  async execute(input: {
    authUser: AuthenticatedUserContext;
    ticketId: string;
    request: AppendSupportTicketMessageRequest;
  }): Promise<AppendSupportTicketMessageResponse> {
    const now = await this.prisma.getDatabaseNow();

    const result = await this.prisma.runSerializableTransaction(async (tx) => {
      const existing = await this.repository.findOwnedById({
        id: input.ticketId,
        requesterUserId: input.authUser.id,
        client: tx,
      });
      if (!existing) {
        throw supportErrors.ticketNotFound();
      }

      const nextStatus = nextStatusOfMemberMessage(existing.status);
      await this.assertWithinRateLimit({ tx, senderUserId: input.authUser.id, now });
      const message = await this.repository.createMessage({
        client: tx,
        ticketId: existing.id,
        senderType: 'USER',
        senderUserId: input.authUser.id,
        body: input.request.body,
        now,
      });
      const ticket = await this.repository.updateTicketStatus({
        client: tx,
        ticketId: existing.id,
        status: nextStatus,
        lastMessageAt: now,
        closedAt: null,
        now,
      });

      return { ticket, message };
    });

    return {
      ticket: toSupportTicketResponse(result.ticket),
      message: toSupportTicketMessageResponse(result.message),
    };
  }

  // Counted and written in one Serializable transaction, as a new ticket is (create-support-ticket.command.ts).
  private async assertWithinRateLimit(input: {
    tx: Prisma.TransactionClient;
    senderUserId: string;
    now: Date;
  }): Promise<void> {
    const latestCreatedAts = await this.repository.listRecentReplyCreatedAts({
      client: input.tx,
      senderUserId: input.senderUserId,
      since: new Date(input.now.getTime() - SUPPORT_REPLY_RATE_LOOKBACK_MS),
      limit: SUPPORT_REPLY_RATE_READ_LIMIT + SUPPORT_TICKET_RATE_READ_LIMIT,
    });
    const retryAt = resolveSupportReplyRetryAt({ latestCreatedAts, now: input.now });
    if (retryAt) {
      throw supportErrors.ticketRateLimited({ retryAt, now: input.now });
    }
  }
}

function nextStatusOfMemberMessage(status: SupportTicketStatus): SupportTicketStatus {
  try {
    return assertUserCanAppendSupportMessage(status);
  } catch (error: unknown) {
    if (error instanceof SupportTicketStateError && error.code === 'TICKET_CLOSED') {
      throw supportErrors.ticketClosed();
    }
    throw error;
  }
}
