import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { BackgroundJobLockService } from '../../background-jobs/background-job-lock.service.js';
import {
  BackgroundJobMetricsService,
  runBackgroundJobTick,
} from '../../background-jobs/background-job-metrics.service.js';
import {
  findActiveMemberEmail,
  isMemberRestricted,
} from '../../members/context/member-context.reader.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import {
  formatSesProviderErrorFields,
  isEmailProviderCategorizedError,
  SesEmailSenderError,
} from '../../platform/mail/ses-email-error.js';
import type { MailSendReceipt } from '../../platform/mail/ses-mail-transport.js';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '../../platform/observability/metrics/domain-metrics.port.js';
import { NOTIFICATION_ENFORCEMENT_MAILS } from '../application/ports/notification-enforcement-mail.port.js';
import { NOTIFICATION_MAIL_CHOICES } from '../application/ports/notification-mail-choice.port.js';
import notificationDispatcherConfig from '../config/notification-dispatcher.config.js';
import {
  NOTIFICATION_MAIL_DISPATCH_METRIC,
  type NotificationMailOutcome,
} from '../observability/notification-metric.definitions.js';
import type { NotificationEnforcementMails } from './notification-enforcement-mails.js';
import type { NotificationMailChoices } from './notification-mail-choices.js';
import {
  isNotificationMailKind,
  renderNotificationMail,
  type NotificationMailInput,
  type NotificationMailKind,
} from './notification-mail-content.js';
import {
  NotificationMailOutboxRepository,
  type ClaimedNotificationMail,
} from './notification-mail-outbox.repository.js';
import {
  NOTIFICATION_MAIL_SENDER,
  type NotificationMailMessage,
  type NotificationMailSender,
} from './notification-mail-sender.js';

/**
 * One batch goes out each interval, one mail after another: small enough to end inside its claim lease, and a bound on the
 * send rate this dispatcher adds to the SES account it shares with the auth mails (infra/aws/ses-setup-checklist.md).
 */
export const NOTIFICATION_MAIL_BATCH_SIZE = 5;
export const NOTIFICATION_MAIL_SEND_TIMEOUT_MS = 5_000;
/** Tries before the mail is dropped; with the delays below the last one comes about two hours after the first. */
export const NOTIFICATION_MAIL_MAX_ATTEMPTS = 8;
export const NOTIFICATION_MAIL_RETRY_BASE_MS = 60_000;
export const NOTIFICATION_MAIL_RETRY_MAX_MS = 3_600_000;

export type NotificationMailDispatchResult = Record<NotificationMailOutcome, number> & {
  claimed: number;
};

/**
 * Sends the mail copies of notifications (docs/policies/notification-inbox.md NI-R17). The outbox row names the
 * notification only: the address, whether the member takes the mail and whether the suspension or ban it tells of still
 * holds are read right before each send, and the row is deleted once nothing is left to send. The inbox already has the
 * notification, so a mail that keeps failing is dropped. Delivery is at least once: a send that timed out after the
 * provider took it, or a process that ended before the delete, is sent again. Logs carry the row id, the outcome and the provider message id, never the address or the text.
 */
@Injectable()
export class NotificationMailDispatcherService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NotificationMailDispatcherService.name);
  private readonly repository = new NotificationMailOutboxRepository();
  private interval: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(NOTIFICATION_MAIL_SENDER)
    private readonly sender: NotificationMailSender,
    @Inject(NOTIFICATION_MAIL_CHOICES)
    private readonly choices: NotificationMailChoices,
    @Inject(NOTIFICATION_ENFORCEMENT_MAILS)
    private readonly enforcementMails: Pick<NotificationEnforcementMails, 'measure'>,
    @Inject(notificationDispatcherConfig.KEY)
    private readonly settings: Pick<
      ConfigType<typeof notificationDispatcherConfig>,
      'dispatcherEnabled' | 'dispatcherIntervalMs' | 'dispatcherClaimLeaseMs'
    >,
    private readonly jobLock: BackgroundJobLockService,
    @Optional()
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics?: DomainMetricsPort,
    @Optional()
    private readonly backgroundJobMetrics?: BackgroundJobMetricsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.settings.dispatcherEnabled) {
      return;
    }
    this.interval = setInterval(() => this.runDrain(), this.settings.dispatcherIntervalMs);
    this.interval.unref?.();
    this.jobLock.join();
  }

  onModuleDestroy(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  private runDrain(): void {
    void runBackgroundJobTick(
      this.backgroundJobMetrics,
      this.jobLock,
      'notification_mail_dispatcher',
      async () => {
        if (this.running) {
          return 'skipped';
        }
        await this.dispatchOnce();
        return 'succeeded';
      },
    ).catch((error) => {
      this.logger.warn(
        `[NotificationMailDispatcher] dispatch tick failed errorType=${toErrorType(error)}`,
      );
    });
  }

  async dispatchOnce(now?: Date): Promise<NotificationMailDispatchResult> {
    const result: NotificationMailDispatchResult = {
      claimed: 0,
      accepted: 0,
      skipped: 0,
      failed: 0,
      abandoned: 0,
    };
    if (this.running) {
      return result;
    }
    this.running = true;
    try {
      const databaseNow = now ?? (await this.prisma.getDatabaseNow());
      const claimed = await this.repository.claimBatch(this.prisma, {
        limit: NOTIFICATION_MAIL_BATCH_SIZE,
        now: databaseNow,
        claimLeaseMs: this.settings.dispatcherClaimLeaseMs,
      });
      result.claimed = claimed.length;
      for (const event of claimed) {
        const outcome = await this.dispatchClaimed(event, databaseNow);
        result[outcome] += 1;
        recordDomainMetricSafely(this.domainMetrics, (metrics) =>
          metrics.incrementCounter({
            name: NOTIFICATION_MAIL_DISPATCH_METRIC,
            labels: { outcome },
          }),
        );
      }
      return result;
    } finally {
      this.running = false;
    }
  }

  private async dispatchClaimed(
    event: ClaimedNotificationMail,
    now: Date,
  ): Promise<NotificationMailOutcome> {
    let outcome: 'accepted' | 'skipped';
    try {
      const message = await this.buildMessage(event, now);
      if (message) {
        const receipt = await this.sendWithTimeout(message);
        this.logger.log(
          `[NotificationMailDispatcher] accepted eventId=${event.id} attempts=${event.sendAttempts} providerMessageId=${receipt.providerMessageId ?? 'none'}`,
        );
        outcome = 'accepted';
      } else {
        outcome = 'skipped';
      }
    } catch (error) {
      return this.handleFailure(event, error, now);
    }
    // Outside the try: a delete that fails must not count as a failed send. The claim lapses and the row is tried again.
    await this.repository.delete(this.prisma, event.id);
    return outcome;
  }

  /** The mail as it should go now, or null when none should. */
  private async buildMessage(
    event: ClaimedNotificationMail,
    now: Date,
  ): Promise<NotificationMailMessage | null> {
    const record = await this.prisma.userNotification.findUnique({
      where: { id: event.notificationId },
      select: {
        kind: true,
        recipientUserId: true,
        targetType: true,
        targetId: true,
        payload: true,
      },
    });
    if (!record || !isNotificationMailKind(record.kind)) {
      return null;
    }
    const toEmail = await findActiveMemberEmail(this.prisma, record.recipientUserId);
    if (toEmail === null) {
      return null;
    }
    const takesMail =
      record.kind === 'SUPPORT_APPEAL_RESOLVED'
        ? await this.choices.takesAppealDecisionMail(this.prisma, record)
        : await this.choices.wantsMail(this.prisma, record);
    if (!takesMail) {
      return null;
    }
    const input = await this.readMailInput({ ...record, kind: record.kind }, now);
    return (
      input && {
        toEmail,
        kind: input.kind,
        mail: renderNotificationMail(input),
        correlationId: event.id,
      }
    );
  }

  /** What the mail says, or null when what it is about no longer holds. */
  private async readMailInput(
    record: {
      kind: NotificationMailKind;
      recipientUserId: string;
      targetId: string;
      payload: unknown;
    },
    now: Date,
  ): Promise<NotificationMailInput | null> {
    switch (record.kind) {
      case 'ENFORCEMENT_APPLIED': {
        const measure = await this.enforcementMails.measure(
          this.prisma,
          { recipientUserId: record.recipientUserId, enforcementNoticeId: record.targetId },
          now,
        );
        return measure && { kind: record.kind, measure };
      }
      case 'ENFORCEMENT_LIFTED':
        // The account can be restricted again before the mail about its opening goes out.
        return (await isMemberRestricted(this.prisma, record.recipientUserId, now))
          ? null
          : { kind: record.kind };
      case 'SUPPORT_APPEAL_RESOLVED':
        return { kind: record.kind, ticketId: record.targetId };
      default:
        return { kind: record.kind, payload: record.payload, ticketId: record.targetId };
    }
  }

  private async sendWithTimeout(message: NotificationMailMessage): Promise<MailSendReceipt> {
    // A shorter configured lease shortens the wait too, so a whole batch still ends inside it.
    const timeoutMs = Math.min(
      NOTIFICATION_MAIL_SEND_TIMEOUT_MS,
      Math.floor(this.settings.dispatcherClaimLeaseMs / (NOTIFICATION_MAIL_BATCH_SIZE + 1)),
    );
    let timeout: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        this.sender.send(message),
        new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(() => reject(new NotificationMailTimeoutError()), timeoutMs);
          timeout.unref?.();
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async handleFailure(
    event: ClaimedNotificationMail,
    error: unknown,
    now: Date,
  ): Promise<'failed' | 'abandoned'> {
    const outcome = event.sendAttempts >= NOTIFICATION_MAIL_MAX_ATTEMPTS ? 'abandoned' : 'failed';
    if (outcome === 'abandoned') {
      await this.repository.delete(this.prisma, event.id);
    } else {
      await this.repository.retryLater(this.prisma, {
        eventId: event.id,
        availableAt: new Date(now.getTime() + retryDelayMs(event.sendAttempts)),
      });
    }
    this.logger.warn(
      `[NotificationMailDispatcher] send ${outcome} eventId=${event.id} attempts=${event.sendAttempts} errorType=${toErrorType(error)} category=${errorCategory(error)} ${formatSesProviderErrorFields(error instanceof SesEmailSenderError ? error.providerError : null)}`,
    );
    return outcome;
  }
}

class NotificationMailTimeoutError extends Error {
  constructor() {
    super('[NotificationMailDispatcher] provider acceptance timeout');
    this.name = 'NotificationMailTimeoutError';
  }
}

export function retryDelayMs(attempts: number): number {
  return Math.min(
    NOTIFICATION_MAIL_RETRY_MAX_MS,
    NOTIFICATION_MAIL_RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1),
  );
}

function errorCategory(error: unknown): string {
  if (error instanceof NotificationMailTimeoutError) {
    return 'TIMEOUT';
  }
  return isEmailProviderCategorizedError(error) ? error.providerErrorCategory : 'UNKNOWN';
}

function toErrorType(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
