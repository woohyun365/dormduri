import { Injectable } from '@nestjs/common';
import type { HideNotificationsResponse } from '@repo/notifications-contract';
import { PrismaService } from '#platform/database/prisma.service.js';
import { lineThrough, notificationLineSelect } from './notification-line.js';

/**
 * Takes lines out of the member's own inbox, read or not, each up to the given notification: one that came to the line later
 * stays (docs/policies/notification-inbox.md NI-R20). The notifications themselves stay until their retention ends. An id of
 * another member or of none changes nothing.
 */
@Injectable()
export class HideNotificationsCommand {
  constructor(private readonly prisma: PrismaService) {}

  async execute(
    userId: string,
    notificationIds: readonly string[],
  ): Promise<HideNotificationsResponse> {
    const now = await this.prisma.getDatabaseNow();
    const through = await this.prisma.userNotification.findMany({
      where: { id: { in: [...notificationIds] }, recipientUserId: userId },
      select: notificationLineSelect,
    });
    const { count } = await this.prisma.userNotification.updateMany({
      where: { recipientUserId: userId, hiddenAt: null, OR: through.map(lineThrough) },
      data: { hiddenAt: now },
    });
    return { hiddenCount: count };
  }
}
