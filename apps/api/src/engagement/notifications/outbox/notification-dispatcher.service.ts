import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import {
  notificationCreatedEventSchema,
  type NotificationCreatedEvent,
} from '@repo/notifications-contract';
import { BackgroundJobLockService } from '#platform/background-jobs/background-job-lock.service.js';
import {
  BackgroundJobMetricsService,
  runBackgroundJobTick,
} from '#platform/background-jobs/background-job-metrics.service.js';
import { retryDelayMs } from '#platform/background-jobs/retry-delay.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  REALTIME_LISTEN_PORT,
  type RealtimeListenPort,
  type RealtimeListenSubscription,
} from '#platform/realtime/listen/realtime-listen.port.js';
import {
  REALTIME_DISPATCH_METRICS_PORT,
  type RealtimeDispatcherConfigPort,
  type RealtimeDispatchMetricsPort,
} from '#platform/realtime/realtime.tokens.js';
import {
  NOTIFICATION_REALTIME_PUBLISHER,
  type NotificationRealtimePublisherPort,
} from '../application/ports/notification-realtime-publisher.port.js';
import { NOTIFICATION_SUBJECT_READERS } from '../application/ports/notification-subject-reader.port.js';
import notificationDispatcherConfig from '../config/notification-dispatcher.config.js';
import {
  notificationRecordSelect,
  toSentNotification,
  type NotificationRecord,
} from '../mappers/notification-presenter.js';
import type { NotificationSubjectReaders } from '../mappers/notification-subject-readers.js';
import {
  type ClaimedNotificationOutboxEvent,
  NOTIFICATION_OUTBOX_MAX_CLAIM,
  NotificationOutboxRepository,
} from './notification-outbox.repository.js';
import { notificationOutboxChannel } from './notification-outbox-signal.js';

export type NotificationDispatchResult = {
  claimedCount: number;
  publishedCount: number;
  failedCount: number;
  skippedReason: 'PUBLISHER_UNBOUND' | null;
};

/**
 * Publishes the notification outbox. It claims on the database signal of a committed writer, when the LISTEN
 * connection is back, and on a safety net timer. A signal lost while the connection is down, and a failed row whose
 * retry time came, wait for the next of these. The outbox row holds no content: the event is built from the
 * notification when it is published, and the row is deleted once the event is out (notification-inbox.md NI-R15).
 */
@Injectable()
export class NotificationOutboxDispatcherService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(NotificationOutboxDispatcherService.name);
  private readonly repository = new NotificationOutboxRepository();
  private interval: NodeJS.Timeout | null = null;
  private subscription: Promise<RealtimeListenSubscription | null> | null = null;
  private running = false;
  private draining = false;
  private signalledWhileDraining = false;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(NOTIFICATION_REALTIME_PUBLISHER)
    private readonly publisher: NotificationRealtimePublisherPort,
    @Inject(notificationDispatcherConfig.KEY)
    private readonly settings: RealtimeDispatcherConfigPort,
    @Inject(REALTIME_LISTEN_PORT)
    private readonly listen: RealtimeListenPort,
    @Inject(NOTIFICATION_SUBJECT_READERS)
    private readonly subjectReaders: NotificationSubjectReaders,
    private readonly jobLock: BackgroundJobLockService,
    @Inject(REALTIME_DISPATCH_METRICS_PORT)
    @Optional()
    private readonly metrics?: RealtimeDispatchMetricsPort,
    @Optional()
    private readonly backgroundJobMetrics?: BackgroundJobMetricsService,
  ) {}

  onApplicationBootstrap() {
    if (!this.settings.dispatcherEnabled) {
      return;
    }

    this.stopped = false;
    this.interval = setInterval(() => this.runDrain(), this.settings.dispatcherIntervalMs);
    this.interval.unref?.();
    // Rows written while no API held the lock are published at once instead of at the next interval.
    this.jobLock.join(() => this.wake());
    this.subscription = this.listen
      .subscribe(notificationOutboxChannel(this.listen), {
        onNotification: () => this.wake(),
        onReconnected: () => this.wake(),
      })
      .catch((error) => {
        // The safety net timer still publishes.
        this.logger.warn(
          `[NotificationOutboxDispatcher] subscribe failed errorType=${toErrorLogType(error)}`,
        );
        return null;
      });
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    const subscription = this.subscription;
    this.subscription = null;
    await (await subscription)?.unsubscribe();
  }

  /** A signal during a drain may be about rows its last claim did not see, so that drain claims once more. */
  private wake() {
    if (this.draining) {
      this.signalledWhileDraining = true;
      return;
    }
    this.runDrain();
  }

  private runDrain() {
    if (this.stopped) return;
    void runBackgroundJobTick(
      this.backgroundJobMetrics,
      this.jobLock,
      'notification_dispatcher',
      () => this.drain(),
    ).catch((error) => {
      this.logger.warn(
        `[NotificationOutboxDispatcher] dispatch tick failed: ${toErrorMessage(error)}`,
      );
    });
  }

  /**
   * Claims until a claim comes back short of the batch size and no signal arrived meanwhile, or this instance may not
   * run the jobs any more. A dispatch that throws ends
   * this tick as failed; a signal that arrived during it starts the next tick at once.
   */
  private async drain(): Promise<'succeeded' | 'skipped'> {
    if (this.draining) return 'skipped';
    this.draining = true;
    const batchSize = Math.min(this.settings.dispatcherBatchSize, NOTIFICATION_OUTBOX_MAX_CLAIM);
    try {
      let result: NotificationDispatchResult;
      do {
        this.signalledWhileDraining = false;
        result = await this.dispatchOnce();
        if (result.skippedReason) return 'skipped';
      } while (
        !this.stopped &&
        this.jobLock.canStart() &&
        (this.signalledWhileDraining || result.claimedCount >= batchSize)
      );
      return 'succeeded';
    } finally {
      this.draining = false;
      if (this.signalledWhileDraining) this.runDrain();
    }
  }

  async dispatchOnce(now?: Date): Promise<NotificationDispatchResult> {
    if (this.running) {
      return { claimedCount: 0, publishedCount: 0, failedCount: 0, skippedReason: null };
    }

    if (!this.publisher.isBound()) {
      this.metrics?.recordDispatcherSkipped({
        dispatcher: 'notification',
        skippedReason: 'PUBLISHER_UNBOUND',
        now: now ?? new Date(),
      });
      return {
        claimedCount: 0,
        publishedCount: 0,
        failedCount: 0,
        skippedReason: 'PUBLISHER_UNBOUND',
      };
    }

    this.running = true;
    try {
      const databaseNow = now ?? (await this.prisma.getDatabaseNow());
      const claimed = await this.repository.claimPublishableBatch(this.prisma, {
        limit: this.settings.dispatcherBatchSize,
        now: databaseNow,
        claimLeaseMs: this.settings.dispatcherClaimLeaseMs,
      });

      let publishedCount = 0;
      let failedCount = 0;
      // A failed read of the batch leaves every claimed event to its retry time, as a failed publish does.
      const batch = await this.readNotifications(claimed).then(
        (value) => ({ ok: true as const, ...value }),
        (error: unknown) => ({ ok: false as const, error }),
      );

      for (const event of claimed) {
        if (!batch.ok) {
          await this.markPublishFailed(event, batch.error, databaseNow);
          failedCount += 1;
          continue;
        }
        try {
          const record = batch.records.get(event.notificationId);
          // A notification deleted after the claim takes its outbox row with it; nothing is left to publish.
          if (record) {
            const notification = toSentNotification(
              record,
              batch.subjects.get(record.targetId) ?? null,
            );
            this.publisher.publishNotificationCreated({
              recipientUserId: record.recipientUserId,
              event: toNotificationCreatedEvent(event, notification),
            });
          }
          await this.repository.deletePublished(this.prisma, { eventId: event.id });
          publishedCount += 1;
        } catch (error) {
          await this.markPublishFailed(event, error, databaseNow);
          failedCount += 1;
        }
      }

      this.metrics?.recordDispatcherBatch({
        dispatcher: 'notification',
        claimedCount: claimed.length,
        publishedCount,
        failedCount,
        oldestOccurredAt: claimed[0]?.createdAt ?? null,
        now: databaseNow,
      });

      return {
        claimedCount: claimed.length,
        publishedCount,
        failedCount,
        skippedReason: null,
      };
    } finally {
      this.running = false;
    }
  }

  /** The claimed notifications and their ticket titles, read once for the whole batch. */
  private async readNotifications(claimed: readonly ClaimedNotificationOutboxEvent[]) {
    const rows: NotificationRecord[] =
      claimed.length === 0
        ? []
        : await this.prisma.userNotification.findMany({
            where: { id: { in: claimed.map((event) => event.notificationId) } },
            select: notificationRecordSelect,
          });
    return {
      records: new Map(rows.map((row) => [row.id, row])),
      subjects: await this.subjectReaders.read(this.prisma, rows),
    };
  }

  /** The event waits for its retry time, counted as a failed publish. */
  private async markPublishFailed(
    event: ClaimedNotificationOutboxEvent,
    error: unknown,
    databaseNow: Date,
  ): Promise<void> {
    await this.repository.markPublishFailed(this.prisma, {
      eventId: event.id,
      nextAvailableAt: new Date(
        databaseNow.getTime() + this.resolveRetryDelayMs(event.publishAttempts),
      ),
      error: toErrorMessage(error),
    });
    this.metrics?.recordPublishFailure('notification');
    this.logger.warn(
      `[NotificationOutboxDispatcher] publish failed eventId=${event.id} attempts=${event.publishAttempts} errorType=${toErrorLogType(error)}`,
    );
  }

  private resolveRetryDelayMs(publishAttempts: number) {
    return retryDelayMs(publishAttempts, {
      baseMs: this.settings.dispatcherRetryBaseMs,
      maxMs: this.settings.dispatcherRetryMaxMs,
      maxDoublings: 8,
    });
  }
}

function toNotificationCreatedEvent(
  event: ClaimedNotificationOutboxEvent,
  notification: NotificationCreatedEvent['payload']['notification'],
): NotificationCreatedEvent {
  return notificationCreatedEventSchema.parse({
    schemaVersion: 2,
    eventId: event.id,
    eventType: 'notification.created',
    occurredAt: event.createdAt.toISOString(),
    payload: { notification },
  });
}

function toErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function toErrorLogType(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}
