import { Inject, Injectable } from '@nestjs/common';
import { countUnreadNotificationLines, findNotificationLines } from '@repo/database/sql';
import {
  NOTIFICATION_LINE_TARGET_TYPES,
  type ListNotificationsQuery,
  type NotificationListResponse,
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

const laterOf = (one: Date, other = one) => (other > one ? other : one);

/** Reads the member's own notifications; another member's notification is never told apart from none. */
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
}
