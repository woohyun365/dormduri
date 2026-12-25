import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { SupportAppealCategory } from '@repo/database/enums';
import type { EnforcementNoticeDetail, MemberAppealTicket } from '@repo/safety-contract';
import { cameFromAppealDecision } from '@repo/support-data-access';
import { PrismaService } from '../../platform/database/prisma.service.js';

const memberAppealSelect = {
  id: true,
  status: true,
  createdAt: true,
  appealOutcome: true,
  appealDecidedAt: true,
} as const satisfies Prisma.SupportTicketSelect;

export type MemberAppealRecord = Prisma.SupportTicketGetPayload<{
  select: typeof memberAppealSelect;
}>;

export function toMemberAppealTicket(appeal: MemberAppealRecord | null): MemberAppealTicket | null {
  return (
    appeal && {
      id: appeal.id,
      status: appeal.status,
      submittedAt: appeal.createdAt.toISOString(),
    }
  );
}

/** The appeal against a measure, with the operator's final decision once there is one. */
export function toMeasureAppeal(
  appeal: MemberAppealRecord | null,
): EnforcementNoticeDetail['appeal'] {
  const ticket = toMemberAppealTicket(appeal);
  if (!ticket || !appeal?.appealOutcome || !appeal.appealDecidedAt) return ticket;
  const decidedAt = appeal.appealDecidedAt.toISOString();
  return { ...ticket, appealDecision: { outcome: appeal.appealOutcome, decidedAt } };
}

/**
 * Reads the member's own appeal ticket that points at one of their records, a report or an enforcement notice
 * (domain-data-ownership.md). It never writes one.
 */
@Injectable()
export class MemberAppealQuery {
  constructor(private readonly prisma: PrismaService) {}

  /** A re-inquiry after RESOLVED opens a new ticket (support-communication.md), so the latest one counts. */
  findLatestOwn(input: {
    relatedEntityId: string;
    appealCategories: readonly SupportAppealCategory[];
    requesterUserId: string;
  }): Promise<MemberAppealRecord | null> {
    return this.prisma.supportTicket.findFirst({
      where: {
        requesterUserId: input.requesterUserId,
        category: 'APPEAL',
        appealCategory: { in: [...input.appealCategories] },
        relatedEntityId: input.relatedEntityId,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: memberAppealSelect,
    });
  }

  /** Whether a measure came from the decision on one of the member's appeals, so that it takes none itself (IE-R9). */
  isFromAppealDecision(measure: {
    targetUserId: string;
    operatorAuditEventId: string;
  }): Promise<boolean> {
    return cameFromAppealDecision(this.prisma, measure);
  }
}
