import { Injectable } from '@nestjs/common';
import type { HideSupportTicketsResponse } from '@repo/shared/support';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { supportErrors } from '../errors/support.errors.js';
import { SupportTicketRepository } from '../repositories/support-ticket.repository.js';

/**
 * Takes the member's own closed tickets out of their list (docs/policies/support-communication.md SC-R9). One that is still
 * open refuses them all. A closed ticket never opens again (SC-R2), so nothing changes between the check and the write.
 */
@Injectable()
export class HideSupportTicketsCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SupportTicketRepository,
  ) {}

  async execute(input: {
    authUser: AuthenticatedUserContext;
    ticketIds: readonly string[];
  }): Promise<HideSupportTicketsResponse> {
    const own = { ticketIds: input.ticketIds, requesterUserId: input.authUser.id };
    if (await this.repository.hasOwnedOpen(own)) {
      throw supportErrors.ticketNotClosed();
    }
    const now = await this.prisma.getDatabaseNow();
    return { hiddenCount: await this.repository.hideOwnedClosed({ ...own, now }) };
  }
}
