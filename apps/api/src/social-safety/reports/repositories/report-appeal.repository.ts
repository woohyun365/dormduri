import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { PrismaService } from '../../../platform/database/prisma.service.js';

const reportAppealSelect = {
  id: true,
  status: true,
  createdAt: true,
} as const satisfies Prisma.SupportTicketSelect;

export type ReportAppealRecord = Prisma.SupportTicketGetPayload<{
  select: typeof reportAppealSelect;
}>;

/** Reads the member's own appeal ticket that points at a report (domain-data-ownership.md). It never writes one. */
@Injectable()
export class ReportAppealRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A re-inquiry after RESOLVED opens a new ticket (support-communication.md), so the latest one counts. */
  findLatestOwn(input: {
    reportCaseId: string;
    requesterUserId: string;
  }): Promise<ReportAppealRecord | null> {
    return this.prisma.supportTicket.findFirst({
      where: {
        requesterUserId: input.requesterUserId,
        category: 'APPEAL',
        appealCategory: 'REPORT_RESULT',
        relatedEntityId: input.reportCaseId,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: reportAppealSelect,
    });
  }
}
