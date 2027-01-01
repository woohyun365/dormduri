import { Injectable } from '@nestjs/common';
import { SUPPORT_TICKET_AUTO_CLOSE_DAYS } from '@repo/shared/support/contract';
import { SupportTicketRepository } from '../repositories/support-ticket.repository.js';

/** The most tickets one lifecycle sweep closes; the rest wait for the next run. */
export const SUPPORT_TICKET_AUTO_CLOSE_BATCH_SIZE = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CloseIdleSupportTicketsResult {
  closedCount: number;
}

/**
 * Closes tickets that waited 14 days for the member, except an appeal that waits for the member's answer
 * (docs/policies/support-communication.md SC-R2). No notification: the member sees the state in their tickets
 * (docs/policies/notification-inbox.md NI-R13).
 */
@Injectable()
export class CloseIdleSupportTicketsCommand {
  constructor(private readonly repository: SupportTicketRepository) {}

  async execute(now: Date): Promise<CloseIdleSupportTicketsResult> {
    const closedCount = await this.repository.closeIdle({
      now,
      cutoff: new Date(now.getTime() - SUPPORT_TICKET_AUTO_CLOSE_DAYS * DAY_MS),
      limit: SUPPORT_TICKET_AUTO_CLOSE_BATCH_SIZE,
    });
    return { closedCount };
  }
}
