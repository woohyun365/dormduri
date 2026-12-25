import type { SupportTicketCategory } from '@repo/database/enums';
import { disposeClosedSupportTickets } from '@repo/database/sql';
import { OPEN_SUPPORT_TICKET_STATUSES } from '@repo/support-data-access';
import type { RetentionTaskName } from '#compliance/retention/catalogue/retention-catalogue.types.js';
import {
  ONE_YEAR_DAYS,
  RETENTION_DAY_MS,
  SUPPORT_INCIDENT_TICKET_RETENTION_DAYS,
  SUPPORT_TICKET_RETENTION_DAYS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type {
  RetentionDisposalBatch,
  RetentionDisposalStep,
  RetentionDisposalTask,
} from '#compliance/retention/disposal/retention-disposal-task.js';

/** The categories the disposal statement keeps for the longer period; both read this split. */
const INCIDENT_CATEGORIES = [
  'REPORT_OR_BLOCK',
  'APPEAL',
] as const satisfies readonly SupportTicketCategory[];

function daysBefore(now: Date, days: number) {
  return new Date(now.getTime() - days * RETENTION_DAY_MS);
}

/**
 * Deletes one group of closed tickets after its period; the messages go by foreign key cascade
 * (docs/policies/data-retention.md #8). An open appeal is not closed, so no batch takes it (DR-R7).
 */
class SupportTicketDisposalTask implements RetentionDisposalTask {
  constructor(
    readonly name: RetentionTaskName,
    private readonly retentionDays: number,
    private readonly incident: boolean,
  ) {}

  async disposeBatch({ tx, now, limit }: RetentionDisposalBatch): Promise<number> {
    const [row] = await tx.$queryRawTyped<disposeClosedSupportTickets.Result>(
      disposeClosedSupportTickets(
        daysBefore(now, this.retentionDays),
        limit,
        this.name,
        now,
        this.incident,
      ),
    );
    return row?.deletedCount ?? 0;
  }

  async findOldestDueAt({ tx, now }: RetentionDisposalStep): Promise<Date | null> {
    const oldest = await tx.supportTicket.findFirst({
      where: {
        status: 'CLOSED',
        closedAt: { lte: daysBefore(now, this.retentionDays) },
        category: this.categoryGroup(),
      },
      orderBy: [{ closedAt: 'asc' }, { id: 'asc' }],
      select: { closedAt: true },
    });
    return oldest?.closedAt
      ? new Date(oldest.closedAt.getTime() + this.retentionDays * RETENTION_DAY_MS)
      : null;
  }

  /** Tickets written over a year ago that are still not closed. */
  countClockNotStarted({ tx, now }: RetentionDisposalStep): Promise<number> {
    return tx.supportTicket.count({
      where: {
        status: { in: [...OPEN_SUPPORT_TICKET_STATUSES, 'RESOLVED'] },
        createdAt: { lte: daysBefore(now, ONE_YEAR_DAYS) },
        category: this.categoryGroup(),
      },
    });
  }

  private categoryGroup() {
    const categories = [...INCIDENT_CATEGORIES];
    return this.incident ? { in: categories } : { notIn: categories };
  }
}

export const SUPPORT_TICKET_DISPOSAL_TASKS: readonly RetentionDisposalTask[] = [
  new SupportTicketDisposalTask('support-ticket', SUPPORT_TICKET_RETENTION_DAYS, false),
  new SupportTicketDisposalTask(
    'support-incident-ticket',
    SUPPORT_INCIDENT_TICKET_RETENTION_DAYS,
    true,
  ),
];
