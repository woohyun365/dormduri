import { Inject, Injectable } from '@nestjs/common';
import type {
  ListNotificationsQuery,
  MarkNotificationReadResponse,
  MarkNotificationsReadResponse,
  NotificationListResponse,
  NotificationUnreadCountResponse,
} from '@repo/notifications-contract';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { NOTIFICATION_SUBJECT_READERS } from '../application/ports/notification-subject-reader.port.js';
import { notificationErrors } from '../errors/notification.errors.js';
import {
  notificationRecordSelect,
  presentNotifications,
} from '../mappers/notification-presenter.js';
import type { NotificationSubjectReaders } from '../mappers/notification-subject-readers.js';
import {
  createNotificationListCursorOwner,
  type NotificationListCursorBoundary,
} from './notification-list-cursor.js';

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

    const rows = await this.prisma.userNotification.findMany({
      where: {
        recipientUserId: userId,
        ...(input.filter === 'UNREAD' ? { readAt: null } : {}),
        ...(after
          ? {
              OR: [
                { createdAt: { lt: after.createdAt } },
                { createdAt: after.createdAt, id: { lt: after.notificationId } },
              ],
            }
          : {}),
      },
      select: notificationRecordSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const page = rows.slice(0, limit);
    const last = page.at(-1) ?? null;
    const nextCursor =
      rows.length > limit && last
        ? this.cursorOwner.signCursor({
            viewerUserId: userId,
            filter: input.filter,
            after: { createdAt: last.createdAt, notificationId: last.id },
            now,
          })
        : null;

    return {
      items: presentNotifications(page, await this.subjectReaders.read(this.prisma, page)),
      pageInfo: {
        hasNextPage: rows.length > limit,
        nextCursor,
      },
    };
  }

  async getUnreadCount(userId: string): Promise<NotificationUnreadCountResponse> {
    const unreadCount = await this.prisma.userNotification.count({
      where: { recipientUserId: userId, readAt: null },
    });
    return { unreadCount };
  }

  async markRead(userId: string, notificationId: string): Promise<MarkNotificationReadResponse> {
    const now = await this.prisma.getDatabaseNow();
    await this.prisma.userNotification.updateMany({
      where: { id: notificationId, recipientUserId: userId, readAt: null },
      data: { readAt: now },
    });

    const notification = await this.prisma.userNotification.findFirst({
      where: { id: notificationId, recipientUserId: userId },
      select: { id: true, readAt: true },
    });
    if (!notification?.readAt) {
      throw notificationErrors.notificationNotFound();
    }

    return { id: notification.id, readAt: notification.readAt.toISOString() };
  }

  /** Reads the given notifications of this member; an id of another member or of none changes nothing. */
  async markManyRead(
    userId: string,
    notificationIds: readonly string[],
  ): Promise<MarkNotificationsReadResponse> {
    const now = await this.prisma.getDatabaseNow();
    const result = await this.prisma.userNotification.updateMany({
      where: { id: { in: [...notificationIds] }, recipientUserId: userId, readAt: null },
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
