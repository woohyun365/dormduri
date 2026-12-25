import { Injectable } from '@nestjs/common';
import { parseEnforcementNoticeId } from '@repo/safety-util';
import type { SupportTicketStatus } from '@repo/shared/support';
import type { Prisma } from '@repo/database/client';
import type { SupportMessageSenderType, SupportTicketCategory } from '@repo/database/enums';
import { closeIdleSupportTickets } from '@repo/database/sql';
import { nextStatusChangedAt } from '@repo/support-data-access';
import { PrismaService } from '../../platform/database/prisma.service.js';
import type { SupportTicketCursor } from '../queries/support-ticket-list.cursor.js';

export const supportTicketSelect = {
  id: true,
  requesterUserId: true,
  category: true,
  subject: true,
  status: true,
  relatedEntityId: true,
  appealCategory: true,
  emailReplyConsent: true,
  lastMessageAt: true,
  closedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const supportTicketMessageSelect = {
  id: true,
  ticketId: true,
  senderType: true,
  senderUserId: true,
  body: true,
  createdAt: true,
} as const;

export type SupportTicketRecord = Prisma.SupportTicketGetPayload<{
  select: typeof supportTicketSelect;
}>;

export type SupportTicketMessageRecord = Prisma.SupportTicketMessageGetPayload<{
  select: typeof supportTicketMessageSelect;
}>;

export type SupportTicketRepositoryClient = Pick<
  Prisma.TransactionClient,
  | 'supportTicket'
  | 'supportTicketMessage'
  | 'supportFaqArticle'
  | 'reportCase'
  | 'sanction'
  | 'contentMeasure'
>;

@Injectable()
export class SupportTicketRepository {
  constructor(private readonly prisma: PrismaService) {}

  listForRequester(input: {
    requesterUserId: string;
    status?: SupportTicketStatus | null;
    category?: SupportTicketCategory | null;
    cursor: SupportTicketCursor | null;
    limit: number;
  }): Promise<SupportTicketRecord[]> {
    return this.prisma.supportTicket.findMany({
      where: {
        requesterUserId: input.requesterUserId,
        ...(input.status ? { status: input.status } : {}),
        ...(input.category ? { category: input.category } : {}),
        ...(input.cursor ? cursorWhere(input.cursor) : {}),
      },
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: supportTicketSelect,
    });
  }

  findOwnedById(input: {
    id: string;
    requesterUserId: string;
    client?: SupportTicketRepositoryClient;
  }): Promise<SupportTicketRecord | null> {
    const client = input.client ?? this.prisma;
    return client.supportTicket.findFirst({
      where: { id: input.id, requesterUserId: input.requesterUserId },
      select: supportTicketSelect,
    });
  }

  findOwnedReportCase(input: {
    client: SupportTicketRepositoryClient;
    reportCaseId: string;
    requesterUserId: string;
  }): Promise<{ id: string } | null> {
    return input.client.reportCase.findFirst({
      where: { id: input.reportCaseId, reporterUserId: input.requesterUserId },
      select: { id: true },
    });
  }

  findOwnedEnforcementNotice(input: {
    client: SupportTicketRepositoryClient;
    enforcementNoticeId: string;
    requesterUserId: string;
  }): Promise<{ id: string } | null> {
    const record = parseEnforcementNoticeId(input.enforcementNoticeId);
    if (!record) return Promise.resolve(null);

    const args = {
      where: { id: record.recordId, targetUserId: input.requesterUserId },
      select: { id: true },
    } as const;
    return record.type === 'sanction'
      ? input.client.sanction.findFirst(args)
      : input.client.contentMeasure.findFirst(args);
  }

  /** The member's appeal against this measure in any status, however many a time before the one-appeal rule left. */
  findEnforcementAppeal(input: {
    client: SupportTicketRepositoryClient;
    enforcementNoticeId: string;
    requesterUserId: string;
  }): Promise<{ id: string } | null> {
    return input.client.supportTicket.findFirst({
      where: {
        requesterUserId: input.requesterUserId,
        category: 'APPEAL',
        appealCategory: { in: ['SANCTION', 'TEMPORARY_RESTRICTION'] },
        relatedEntityId: input.enforcementNoticeId,
      },
      select: { id: true },
    });
  }

  /** Creation times of the member's tickets written after `since`, latest first. */
  async listRecentTicketCreatedAts(input: {
    client: SupportTicketRepositoryClient;
    requesterUserId: string;
    since: Date;
    limit: number;
  }): Promise<Date[]> {
    const tickets = await input.client.supportTicket.findMany({
      where: { requesterUserId: input.requesterUserId, createdAt: { gt: input.since } },
      orderBy: [{ createdAt: 'desc' }],
      take: input.limit,
      select: { createdAt: true },
    });
    return tickets.map((ticket) => ticket.createdAt);
  }

  findPublishedFaqArticle(input: {
    client: SupportTicketRepositoryClient;
    articleId: string;
  }): Promise<{ id: string } | null> {
    return input.client.supportFaqArticle.findFirst({
      where: { id: input.articleId, published: true },
      select: { id: true },
    });
  }

  listMessages(input: {
    ticketId: string;
    client?: SupportTicketRepositoryClient;
  }): Promise<SupportTicketMessageRecord[]> {
    const client = input.client ?? this.prisma;
    return client.supportTicketMessage.findMany({
      where: { ticketId: input.ticketId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: supportTicketMessageSelect,
    });
  }

  async createTicketWithMessage(input: {
    client: SupportTicketRepositoryClient;
    requesterUserId: string;
    category: SupportTicketCategory;
    subject: string;
    body: string;
    relatedEntityId?: string | null;
    appealCategory?: SupportTicketRecord['appealCategory'];
    emailReplyConsent: boolean;
    sourceFaqArticleId: string | null;
    now: Date;
  }): Promise<{ ticket: SupportTicketRecord; message: SupportTicketMessageRecord }> {
    const ticket = await input.client.supportTicket.create({
      data: {
        requesterUserId: input.requesterUserId,
        category: input.category,
        subject: input.subject,
        status: 'OPEN',
        relatedEntityId: input.relatedEntityId ?? null,
        appealCategory: input.appealCategory ?? null,
        emailReplyConsent: input.emailReplyConsent,
        sourceFaqArticleId: input.sourceFaqArticleId,
        statusChangedAt: input.now,
        lastMessageAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      },
      select: supportTicketSelect,
    });
    const message = await this.createMessage({
      client: input.client,
      ticketId: ticket.id,
      senderType: 'USER',
      senderUserId: input.requesterUserId,
      body: input.body,
      now: input.now,
    });

    return { ticket, message };
  }

  createMessage(input: {
    client: SupportTicketRepositoryClient;
    ticketId: string;
    senderType: SupportMessageSenderType;
    senderUserId: string | null;
    body: string;
    now: Date;
  }): Promise<SupportTicketMessageRecord> {
    return input.client.supportTicketMessage.create({
      data: {
        ticketId: input.ticketId,
        senderType: input.senderType,
        senderUserId: input.senderUserId,
        body: input.body,
        createdAt: input.now,
      },
      select: supportTicketMessageSelect,
    });
  }

  /**
   * Writes the status in the caller's serializable transaction. The stamp always moves past the one it replaces, so an
   * operator who read the ticket before this write does not match it afterwards.
   */
  async updateTicketStatus(input: {
    client: SupportTicketRepositoryClient;
    ticketId: string;
    status: SupportTicketStatus;
    lastMessageAt: Date;
    closedAt: Date | null;
    now: Date;
  }): Promise<SupportTicketRecord> {
    const current = await input.client.supportTicket.findUniqueOrThrow({
      where: { id: input.ticketId },
      select: { statusChangedAt: true },
    });
    return input.client.supportTicket.update({
      where: { id: input.ticketId },
      data: {
        status: input.status,
        statusChangedAt: nextStatusChangedAt(current.statusChangedAt, input.now),
        lastMessageAt: input.lastMessageAt,
        closedAt: input.closedAt,
        updatedAt: input.now,
      },
      select: supportTicketSelect,
    });
  }

  /**
   * Closes at most `limit` tickets whose wait for the member began by `cutoff`, the longest wait first. An appeal that
   * waits for the member is left open (SC-R2).
   */
  async closeIdle(input: { now: Date; cutoff: Date; limit: number }): Promise<number> {
    const closed = await this.prisma.$queryRawTyped(
      closeIdleSupportTickets(input.now, input.cutoff, input.limit),
    );
    return closed.length;
  }

  /** Turns the email copy of replies on or off on the member's own ticket, in any status. Null when it is not theirs. */
  async setOwnedEmailReplies(input: {
    ticketId: string;
    requesterUserId: string;
    emailReplyConsent: boolean;
    now: Date;
  }): Promise<SupportTicketRecord | null> {
    const [ticket] = await this.prisma.supportTicket.updateManyAndReturn({
      where: { id: input.ticketId, requesterUserId: input.requesterUserId },
      data: { emailReplyConsent: input.emailReplyConsent, updatedAt: input.now },
      select: supportTicketSelect,
    });
    return ticket ?? null;
  }
}

function cursorWhere(cursor: SupportTicketCursor): Prisma.SupportTicketWhereInput {
  return {
    OR: [
      { lastMessageAt: { lt: cursor.lastMessageAt } },
      { lastMessageAt: cursor.lastMessageAt, id: { lt: cursor.id } },
    ],
  };
}
