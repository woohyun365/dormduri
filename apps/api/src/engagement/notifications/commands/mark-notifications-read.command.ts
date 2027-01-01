import { Injectable } from '@nestjs/common';
import type {
  MarkNotificationReadResponse,
  MarkNotificationsReadResponse,
  MarkNotificationTargetReadRequest,
} from '@repo/notifications-contract';
import { PrismaService } from '#platform/database/prisma.service.js';
import { notificationErrors } from '../errors/notification.errors.js';
import { lineThrough, notificationLineSelect } from './notification-line.js';

/** Marks the member's own notifications read; another member's notification is never told apart from none. */
@Injectable()
export class MarkNotificationsReadCommand {
  constructor(private readonly prisma: PrismaService) {}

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
      select: notificationLineSelect,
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
