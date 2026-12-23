import { randomUUID } from 'node:crypto';
import { claimNotificationMailOutboxEvents } from '@repo/database/sql';
import type { PrismaService } from '../../platform/database/prisma.service.js';

type NotificationMailOutboxClient = Pick<
  PrismaService,
  'notificationMailOutboxEvent' | '$queryRawTyped'
>;

/** A claimed mail row: which notification to mail, and how often it was tried. It holds no address and no text. */
export type ClaimedNotificationMail = claimNotificationMailOutboxEvents.Result;

export class NotificationMailOutboxRepository {
  async claimBatch(
    prisma: NotificationMailOutboxClient,
    input: { limit: number; now: Date; claimLeaseMs: number },
  ): Promise<ClaimedNotificationMail[]> {
    return prisma.$queryRawTyped(
      claimNotificationMailOutboxEvents(
        input.now,
        new Date(input.now.getTime() - input.claimLeaseMs),
        `notification-mail-dispatcher-${randomUUID()}`,
        input.limit,
      ),
    );
  }

  /** Nothing is left to send: the mail went, is not wanted, or was given up (data-retention.md DR-R22). */
  async delete(prisma: NotificationMailOutboxClient, eventId: string): Promise<void> {
    await prisma.notificationMailOutboxEvent.deleteMany({ where: { id: eventId } });
  }

  /** The mail waits for its retry time. A row that went with its notification has nothing left to retry. */
  async retryLater(
    prisma: NotificationMailOutboxClient,
    input: { eventId: string; availableAt: Date },
  ): Promise<void> {
    await prisma.notificationMailOutboxEvent.updateMany({
      where: { id: input.eventId },
      data: { availableAt: input.availableAt, lockedAt: null, lockedBy: null },
    });
  }
}
