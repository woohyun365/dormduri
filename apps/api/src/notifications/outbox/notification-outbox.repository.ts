import { randomUUID } from 'node:crypto';
import { claimNotificationOutboxEvents } from '@repo/database/sql';
import { isPrismaKnownRequestError } from '../../platform/database/prisma-error.js';

type TypedQueryable = {
  $queryRawTyped<T = unknown>(query: unknown): Promise<T[]>;
};

type OutboxMutableClient = {
  notificationOutboxEvent: {
    update(args: unknown): Promise<unknown>;
    deleteMany(args: unknown): Promise<unknown>;
  };
};

/** A claimed outbox row: which notification to publish, and how often it was tried. It holds no content. */
export type ClaimedNotificationOutboxEvent = {
  id: string;
  notificationId: string;
  createdAt: Date;
  publishAttempts: number;
};

/** The most rows one claim takes, whatever batch size is configured. */
export const NOTIFICATION_OUTBOX_MAX_CLAIM = 100;

export class NotificationOutboxRepository {
  async claimPublishableBatch(
    prisma: TypedQueryable,
    input: { limit: number; now: Date; claimLeaseMs: number; lockedBy?: string },
  ): Promise<ClaimedNotificationOutboxEvent[]> {
    const safeLimit = Math.max(1, Math.min(input.limit, NOTIFICATION_OUTBOX_MAX_CLAIM));
    const lockedBy = input.lockedBy ?? `notification-dispatcher-${randomUUID()}`;
    const staleLockedBefore = new Date(input.now.getTime() - input.claimLeaseMs);

    return prisma.$queryRawTyped<claimNotificationOutboxEvents.Result>(
      claimNotificationOutboxEvents(input.now, staleLockedBefore, lockedBy, safeLimit),
    );
  }

  /** The event is out, so the row goes (data-retention.md DR-R22). */
  async deletePublished(prisma: OutboxMutableClient, input: { eventId: string }): Promise<void> {
    await prisma.notificationOutboxEvent.deleteMany({ where: { id: input.eventId } });
  }

  /**
   * The event waits for its retry time. A row that went after the claim, with the notification it pointed at, has
   * nothing left to retry, so it is not an error.
   */
  async markPublishFailed(
    prisma: OutboxMutableClient,
    input: { eventId: string; nextAvailableAt: Date; error: string },
  ): Promise<void> {
    try {
      await this.updateFailed(prisma, input);
    } catch (error) {
      if (!isPrismaKnownRequestError(error, 'P2025')) {
        throw error;
      }
    }
  }

  private async updateFailed(
    prisma: OutboxMutableClient,
    input: { eventId: string; nextAvailableAt: Date; error: string },
  ): Promise<void> {
    await prisma.notificationOutboxEvent.update({
      where: { id: input.eventId },
      data: {
        status: 'FAILED',
        availableAt: input.nextAvailableAt,
        lastError: input.error.slice(0, 1_000),
        lockedAt: null,
        lockedBy: null,
      },
    });
  }
}
