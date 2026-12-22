import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { SupportAppealCategory } from '@repo/database/enums';
import type { MemberAppealTicket } from '@repo/safety-contract';
import { PrismaService } from '../../platform/database/prisma.service.js';

const memberAppealSelect = {
  id: true,
  status: true,
  createdAt: true,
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
}
