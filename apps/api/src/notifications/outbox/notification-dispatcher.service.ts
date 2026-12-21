import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { notificationCreatedRealtimeEventSchema } from '@repo/shared/notifications';
import {
  BackgroundJobMetricsService,
  runBackgroundJobTick,
} from '../../background-jobs/background-job-metrics.service.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import {
  REALTIME_LISTEN_PORT,
  type RealtimeListenPort,
  type RealtimeListenSubscription,
} from '../../realtime/listen/realtime-listen.port.js';
import {
  REALTIME_DISPATCH_METRICS_PORT,
  type RealtimeDispatcherConfigPort,
  type RealtimeDispatchMetricsPort,
} from '../../realtime/realtime.tokens.js';
import {
  NOTIFICATION_REALTIME_PUBLISHER,
  type NotificationRealtimePublisherPort,
} from '../application/ports/notification-realtime-publisher.port.js';
import notificationDispatcherConfig from '../config/notification-dispatcher.config.js';
import { isNotificationPayloadPrivacySafe } from '../policies/notification-payload.policy.js';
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
 * retry time came, wait for the next of these.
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
    void runBackgroundJobTick(this.backgroundJobMetrics, 'notification_dispatcher', () =>
      this.drain(),
    ).catch((error) => {
      this.logger.warn(
        `[NotificationOutboxDispatcher] dispatch tick failed: ${toErrorMessage(error)}`,
      );
    });
  }

  /**
   * Claims until a claim comes back short of the batch size and no signal arrived meanwhile. A dispatch that throws ends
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
      } while (!this.stopped && (this.signalledWhileDraining || result.claimedCount >= batchSize));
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

      for (const event of claimed) {
        try {
          const realtimeEvent = toNotificationCreatedRealtimeEvent(event);
          this.publisher.publishNotificationCreated({
            recipientUserId: event.recipientUserId,
            event: realtimeEvent,
          });
          await this.repository.markPublished(this.prisma, {
            eventId: event.id,
            now: databaseNow,
          });
          publishedCount += 1;
        } catch (error) {
          const nextAvailableAt = new Date(
            databaseNow.getTime() + this.resolveRetryDelayMs(event.publishAttempts),
          );
          const errorMessage = toErrorMessage(error);
          await this.repository.markPublishFailed(this.prisma, {
            eventId: event.id,
            now: databaseNow,
            nextAvailableAt,
            error: errorMessage,
          });
          this.metrics?.recordPublishFailure('notification');
          failedCount += 1;
          this.logger.warn(
            `[NotificationOutboxDispatcher] publish failed eventId=${event.id} eventType=${event.eventType} attempts=${event.publishAttempts} errorType=${toErrorLogType(error)}`,
          );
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

  private resolveRetryDelayMs(publishAttempts: number) {
    const exponent = Math.max(0, Math.min(publishAttempts - 1, 8));
    return Math.min(
      this.settings.dispatcherRetryMaxMs,
      this.settings.dispatcherRetryBaseMs * 2 ** exponent,
    );
  }
}

function toNotificationCreatedRealtimeEvent(event: ClaimedNotificationOutboxEvent) {
  if (event.eventType !== 'notification.created' || event.schemaVersion !== 1) {
    throw new Error('[NotificationOutboxDispatcher] unsupported event type or schema version');
  }
  if (!isNotificationPayloadPrivacySafe(event.payload)) {
    throw new Error('[NotificationOutboxDispatcher] unsafe notification payload');
  }

  return notificationCreatedRealtimeEventSchema.parse({
    schemaVersion: 1,
    eventId: event.id,
    eventType: 'notification.created',
    occurredAt: event.createdAt.toISOString(),
    cursor: event.id,
    payload: event.payload,
  });
}

function toErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function toErrorLogType(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}
