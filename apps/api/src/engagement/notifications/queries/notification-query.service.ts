import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { countUnreadNotificationLines, findNotificationLines } from '@repo/database/sql';
import {
  NOTIFICATION_LINE_TARGET_TYPES,
  type ListNotificationsQuery,
  type MarkNotificationReadResponse,
  type MarkNotificationsReadResponse,
  type MarkNotificationTargetReadRequest,
  type NotificationListResponse,
  type NotificationTargetType,
  type NotificationUnreadCountResponse,
} from '@repo/notifications-contract';
import { PrismaService } from '#platform/database/prisma.service.js';
import { NOTIFICATION_SUBJECT_READERS } from '../application/ports/notification-subject-reader.port.js';
import { notificationErrors } from '../errors/notification.errors.js';
import {
  notificationRecordSelect,
  toNotificationListItem,
} from '../mappers/notification-presenter.js';
import type { NotificationSubjectReaders } from '../mappers/notification-subject-readers.js';
import {
  createNotificationListCursorOwner,
  type NotificationListCursorBoundary,
} from './notification-list-cursor.js';

const lineTargetTypes: ReadonlySet<NotificationTargetType> = new Set(
  NOTIFICATION_LINE_TARGET_TYPES,
);

/** The notifications of one line up to the given one, in the order of the list (docs/policies/notification-inbox.md NI-R18). */
function lineThrough({
  id,
  targetType,
  targetId,
  createdAt,
}: {
  id: string;
  targetType: NotificationTargetType;
  targetId: string;
  createdAt: Date;
}): Prisma.UserNotificationWhereInput {
  if (!lineTargetTypes.has(targetType)) return { id };
  return {
    targetType,
    targetId,
    OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { lte: id } }],
  };
}

const laterOf = (one: Date, other = one) => (other > one ? other : one);

/** Reads and marks the member's own notifications; another member's notification is never told apart from none. */
@Injectable()
export class NotificationQueryService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(NOTIFICATION_SUBJECT_READERS)
    private readonly subjectReaders: NotificationSubjectReaders,
  ) {}

  private get cursorOwner() {
    return createNotificationListCursorOwner();
  }

  async listNotifications(
    userId: string,
    input: ListNotificationsQuery,
  ): Promise<NotificationListResponse> {
    const now = await this.prisma.getDatabaseNow();
    const limit = input.limit;
    let after: NotificationListCursorBoundary | null = null;

    if (input.cursor) {
      try {
        after = this.cursorOwner.verifyCursor({
          cursor: input.cursor,
          viewerUserId: userId,
          filter: input.filter,
          now,
        });
      } catch {
        throw notificationErrors.invalidListCursor();
      }
    }

    const lines = await this.prisma.$queryRawTyped(
      findNotificationLines(
        userId,
        [...NOTIFICATION_LINE_TARGET_TYPES],
        input.filter === 'UNREAD',
        after?.asOf ?? null,
        after?.createdAt ?? null,
        after?.notificationId ?? null,
        limit + 1,
      ),
    );

    const page = lines.slice(0, limit);
    const last = page.at(-1) ?? null;
    const hasNextPage = lines.length > limit;
    const nextCursor =
      hasNextPage && last
        ? this.cursorOwner.signCursor({
            viewerUserId: userId,
            filter: input.filter,
            after: {
              createdAt: last.createdAt,
              notificationId: last.id,
              asOf: after?.asOf ?? laterOf(now, lines[0]?.createdAt),
            },
            now,
          })
        : null;

    return { items: await this.presentLines(page), pageInfo: { hasNextPage, nextCursor } };
  }

  /** A line whose notification was deleted since the lines were read is left out. */
  private async presentLines(
    lines: readonly findNotificationLines.Result[],
  ): Promise<NotificationListResponse['items']> {
    const records = await this.prisma.userNotification.findMany({
      where: { id: { in: lines.map(({ id }) => id) } },
      select: notificationRecordSelect,
    });
    const [subjects, reports] = await Promise.all([
      this.subjectReaders.read(this.prisma, records),
      this.subjectReaders.readReportNames(records),
    ]);
    const recordById = new Map(records.map((record) => [record.id, record]));
    return lines.flatMap(({ id, readAt, count }) => {
      const record = recordById.get(id);
      if (!record) return [];
      return toNotificationListItem(record, subjects.get(record.targetId) ?? null, {
        readAt,
        count: count ?? 1,
        report: record.targetType === 'REPORT' ? (reports.get(record.targetId) ?? null) : null,
      });
    });
  }

  /** How many lines have an unread notification, the number of rows the UNREAD list holds. */
  async getUnreadCount(userId: string): Promise<NotificationUnreadCountResponse> {
    const [row] = await this.prisma.$queryRawTyped(
      countUnreadNotificationLines(userId, [...NOTIFICATION_LINE_TARGET_TYPES]),
    );
    return { unreadCount: row?.count ?? 0 };
  }

  async markRead(userId: string, notificationId: string): Promise<MarkNotificationReadResponse> {
    await this.markManyRead(userId, [notificationId]);

    const notification = await this.prisma.userNotification.findFirst({
      where: { id: notificationId, recipientUserId: userId },
      select: { id: true, readAt: true },
    });
    if (!notification?.readAt) {
      throw notificationErrors.notificationNotFound();
    }

    return { id: notification.id, readAt: notification.readAt.toISOString() };
  }

  /**
   * Reads the lines of the given notifications of this member, each up to that notification: one that came to the line
   * later stays unread. An id of another member or of none changes nothing.
   */
  async markManyRead(
    userId: string,
    notificationIds: readonly string[],
  ): Promise<MarkNotificationsReadResponse> {
    const now = await this.prisma.getDatabaseNow();
    const through = await this.prisma.userNotification.findMany({
      where: { id: { in: [...notificationIds] }, recipientUserId: userId },
      select: { id: true, targetType: true, targetId: true, createdAt: true },
    });
    const result = await this.prisma.userNotification.updateMany({
      where: { recipientUserId: userId, readAt: null, OR: through.map(lineThrough) },
      data: { readAt: now },
    });

    return { updatedCount: result.count, readAt: now.toISOString() };
  }

  /** Reads this member's notifications of one target made up to `through`, what they saw on the target's page. */
  async markTargetRead(
    userId: string,
    { target, through }: MarkNotificationTargetReadRequest,
  ): Promise<MarkNotificationsReadResponse> {
    const now = await this.prisma.getDatabaseNow();
    const result = await this.prisma.userNotification.updateMany({
      where: {
        recipientUserId: userId,
        readAt: null,
        targetType: target.type,
        targetId: target.id,
        createdAt: { lte: new Date(through) },
      },
      data: { readAt: now },
    });

    return { updatedCount: result.count, readAt: now.toISOString() };
  }

  async markAllRead(userId: string): Promise<MarkNotificationsReadResponse> {
    const now = await this.prisma.getDatabaseNow();
    const result = await this.prisma.userNotification.updateMany({
      where: { recipientUserId: userId, readAt: null },
      data: { readAt: now },
    });

    return { updatedCount: result.count, readAt: now.toISOString() };
  }
}
