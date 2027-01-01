import { Injectable } from '@nestjs/common';
import { parseEnforcementNoticeId } from '@repo/safety-util';
import type { SupportTicketGroup, SupportTicketStatus } from '@repo/shared/support';
import type { Prisma } from '@repo/database/client';
import type { SupportMessageSenderType, SupportTicketCategory } from '@repo/database/enums';
import { closeIdleSupportTickets } from '@repo/database/sql';
import {
  cameFromAppealDecision,
  nextStatusChangedAt,
  type OpenSupportTicket,
} from '@repo/support-data-access';
import { PrismaService } from '#platform/database/prisma.service.js';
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

/** The thread shows the final decision on an appeal; the list and the other answers do not. */
const supportTicketDetailSelect = {
  ...supportTicketSelect,
  appealOutcome: true,
  appealDecidedAt: true,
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

export type SupportTicketDetailRecord = Prisma.SupportTicketGetPayload<{
  select: typeof supportTicketDetailSelect;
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

  /** The member's list: the tickets they took out of it are left out (SC-R9). */
  listForRequester(input: {
    requesterUserId: string;
    group?: SupportTicketGroup | null;
    status?: SupportTicketStatus | null;
    category?: SupportTicketCategory | null;
    cursor: SupportTicketCursor | null;
    limit: number;
  }): Promise<SupportTicketRecord[]> {
    return this.prisma.supportTicket.findMany({
      where: {
        requesterUserId: input.requesterUserId,
        hiddenAt: null,
        ...(input.status ? { status: input.status } : {}),
        ...(input.group ? { AND: groupWhere[input.group] } : {}),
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

  findOwnedDetail(input: {
    id: string;
    requesterUserId: string;
  }): Promise<SupportTicketDetailRecord | null> {
    return this.prisma.supportTicket.findFirst({
      where: input,
      select: supportTicketDetailSelect,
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
  }): Promise<{ id: string; operatorAuditEventId: string } | null> {
    const record = parseEnforcementNoticeId(input.enforcementNoticeId);
    if (!record) return Promise.resolve(null);

    const args = {
      where: { id: record.recordId, targetUserId: input.requesterUserId },
      select: { id: true, operatorAuditEventId: true },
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

  /** Whether the measure came from the decision on one of the member's appeals, which is final. */
  isFromAppealDecision(input: {
    client: SupportTicketRepositoryClient;
    requesterUserId: string;
    operatorAuditEventId: string;
  }): Promise<boolean> {
    return cameFromAppealDecision(input.client, {
      targetUserId: input.requesterUserId,
      operatorAuditEventId: input.operatorAuditEventId,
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

  /**
   * Creation times of the member's replies written after `since`, latest first. The message a ticket starts with is not
   * a reply: it carries the ticket's own time. `limit` counts those too, so ask for the tickets' limit on top.
   */
  async listRecentReplyCreatedAts(input: {
    client: SupportTicketRepositoryClient;
    senderUserId: string;
    since: Date;
    limit: number;
  }): Promise<Date[]> {
    const messages = await input.client.supportTicketMessage.findMany({
      where: {
        senderUserId: input.senderUserId,
        senderType: 'USER',
        createdAt: { gt: input.since },
      },
      orderBy: [{ createdAt: 'desc' }],
      take: input.limit,
      select: { createdAt: true, ticket: { select: { createdAt: true } } },
    });
    return messages
      .filter(({ createdAt, ticket }) => createdAt.getTime() !== ticket.createdAt.getTime())
      .map(({ createdAt }) => createdAt);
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

  /** Closes the ticket with a last message only while it is as it was read; false when it moved since. */
  async closeAsRead(input: {
    client: SupportTicketRepositoryClient;
    ticket: OpenSupportTicket;
    now: Date;
  }): Promise<boolean> {
    const { count } = await input.client.supportTicket.updateMany({
      where: { ...input.ticket },
      data: {
        status: 'CLOSED',
        statusChangedAt: nextStatusChangedAt(input.ticket.statusChangedAt, input.now),
        lastMessageAt: input.now,
        closedAt: input.now,
        updatedAt: input.now,
      },
    });
    return count === 1;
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

  /** Whether one of these is the member's own and not closed. */
  async hasOwnedOpen(input: {
    ticketIds: readonly string[];
    requesterUserId: string;
  }): Promise<boolean> {
    const open = await this.prisma.supportTicket.findFirst({
      where: {
        id: { in: [...input.ticketIds] },
        requesterUserId: input.requesterUserId,
        status: { not: 'CLOSED' },
      },
      select: { id: true },
    });
    return open !== null;
  }

  /** Takes the member's own closed tickets among these out of their list; how many left it now. */
  async hideOwnedClosed(input: {
    ticketIds: readonly string[];
    requesterUserId: string;
    now: Date;
  }): Promise<number> {
    const { count } = await this.prisma.supportTicket.updateMany({
      where: {
        id: { in: [...input.ticketIds] },
        requesterUserId: input.requesterUserId,
        status: 'CLOSED',
        hiddenAt: null,
      },
      data: { hiddenAt: input.now, updatedAt: input.now },
    });
    return count;
  }

  /**
   * Keeps what a page of an earlier version chose of mailed replies on the member's own ticket, in any status. Null when it
   * is not theirs.
   */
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

const groupWhere = {
  ACTIVE: { status: { not: 'CLOSED' } },
  CLOSED: { status: 'CLOSED' },
} as const satisfies Record<SupportTicketGroup, Prisma.SupportTicketWhereInput>;

function cursorWhere(cursor: SupportTicketCursor): Prisma.SupportTicketWhereInput {
  return {
    OR: [
      { lastMessageAt: { lt: cursor.lastMessageAt } },
      { lastMessageAt: cursor.lastMessageAt, id: { lt: cursor.id } },
    ],
  };
}
