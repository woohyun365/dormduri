import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { BackgroundJobLockService } from '#platform/background-jobs/background-job-lock.service.js';
import {
  BackgroundJobMetricsService,
  runBackgroundJobTick,
} from '#platform/background-jobs/background-job-metrics.service.js';
import authConfig from '../config/auth.config.js';
import { isLegalRevisionNoticeLive } from '#compliance/legal/queries/legal-revision-notice.query.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  EMAIL_SENDER,
  type EmailSendReceipt,
  type EmailSender,
} from '../adapters/email/email-sender.interface.js';
import {
  SesEmailSenderError,
  formatSesProviderErrorFields,
  isEmailProviderCategorizedError,
} from '#platform/mail/ses-email-error.js';
import { AuthMailEnvelopeReader } from './auth-mail-envelope-reader.service.js';
import type { AuthMailEnvelope } from './auth-mail-envelope.types.js';
import {
  AuthMailOutboxRepository,
  type ClaimedAuthMailOutboxEvent,
} from './auth-mail-outbox.repository.js';
import { AuthMailMetricsService } from './auth-mail-metrics.service.js';
import { activeMemberAccountWhere } from '../../accounts/records/account-records.reader.js';

export type AuthMailDispatchResult = {
  claimedCount: number;
  acceptedCount: number;
  failedCount: number;
  unknownCount: number;
  supersededCount: number;
};

@Injectable()
export class AuthMailDispatcherService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AuthMailDispatcherService.name);
  private interval: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly envelopeReader: AuthMailEnvelopeReader,
    private readonly repository: AuthMailOutboxRepository,
    @Inject(EMAIL_SENDER) private readonly emailSender: EmailSender,
    @Inject(authConfig.KEY)
    private readonly settings: ConfigType<typeof authConfig>,
    private readonly jobLock: BackgroundJobLockService,
    private readonly metrics?: AuthMailMetricsService,
    @Optional()
    private readonly backgroundJobMetrics?: BackgroundJobMetricsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.settings.mailDispatcherEnabled) {
      return;
    }
    this.interval = setInterval(() => {
      void runBackgroundJobTick(
        this.backgroundJobMetrics,
        this.jobLock,
        'auth_mail_dispatcher',
        async () => {
          if (this.running) {
            return 'skipped';
          }
          await this.dispatchOnce();
          return 'succeeded';
        },
      ).catch((error) => {
        this.logger.warn(
          `[AuthMailDispatcher] dispatch tick failed errorType=${toErrorType(error)}`,
        );
      });
    }, this.settings.mailDispatcherIntervalMs);
    this.interval.unref?.();
    this.jobLock.join();
  }

  onModuleDestroy(): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
  }

  async dispatchOnce(now?: Date): Promise<AuthMailDispatchResult> {
    if (this.running) {
      return emptyResult();
    }
    this.running = true;
    try {
      const databaseNow = now ?? (await this.prisma.getDatabaseNow());
      await this.repository.expirePayloads(this.prisma, databaseNow);
      const claimed = await this.repository.claimBatch(this.prisma, {
        limit: this.settings.mailDispatcherBatchSize,
        now: databaseNow,
        claimLeaseMs: this.settings.mailDispatcherClaimLeaseMs,
      });
      this.metrics?.recordOutboxLag(oldestClaimedLagSeconds(claimed, databaseNow));
      const result = emptyResult();
      result.claimedCount = claimed.length;

      for (const event of claimed) {
        await this.dispatchClaimed(event, databaseNow, result);
      }
      return result;
    } finally {
      this.running = false;
    }
  }

  private async dispatchClaimed(
    event: ClaimedAuthMailOutboxEvent,
    now: Date,
    result: AuthMailDispatchResult,
  ): Promise<void> {
    if (
      !event.payloadCiphertext ||
      !event.payloadIv ||
      !event.payloadAuthTag ||
      event.expiresAt <= now
    ) {
      await this.repository.markSuperseded(this.prisma, { eventId: event.id, now });
      result.supersededCount += 1;
      this.recordDispatchMetric('superseded');
      return;
    }

    let payload: AuthMailEnvelope;
    try {
      payload = this.envelopeReader.decrypt({
        payloadCiphertext: event.payloadCiphertext,
        payloadIv: event.payloadIv,
        payloadAuthTag: event.payloadAuthTag,
        keyVersion: event.keyVersion,
      });
      if (payload.mailKind !== event.mailKind) {
        throw new Error('[AuthMailDispatcher] envelope mail kind mismatch');
      }
    } catch (error) {
      await this.repository.markDeliveryFailure(this.prisma, {
        eventId: event.id,
        now,
        status: 'FAILED',
        providerErrorCategory: 'PAYLOAD_INVALID',
      });
      result.failedCount += 1;
      this.recordDispatchMetric('failed');
      this.logger.warn(
        `[AuthMailDispatcher] invalid envelope eventId=${event.id} errorType=${toErrorType(error)}`,
      );
      return;
    }

    // A version withdrawn during its notice sends no more notice mails, and a member who withdrew
    // before their mail's turn gets none (account deletion ends the queued ones; this catches a mail
    // claimed before the deletion committed).
    if (
      payload.mailKind === 'LEGAL_REVISION_NOTICE' &&
      !(
        (await isLegalRevisionNoticeLive(this.prisma, payload.legalVersionId)) &&
        (await this.isActiveMember(event.targetUserId))
      )
    ) {
      await this.repository.markSuperseded(this.prisma, { eventId: event.id, now });
      result.supersededCount += 1;
      this.recordDispatchMetric('superseded');
      return;
    }

    try {
      const receipt = await withTimeout(
        this.sendPayload(event.id, payload),
        this.settings.mailSendTimeoutMs,
      );
      const accepted = await this.repository.markAccepted(this.prisma, {
        eventId: event.id,
        now,
        providerMessageId: receipt.providerMessageId,
      });
      if (accepted) {
        result.acceptedCount += 1;
        this.recordDispatchMetric('accepted');
      } else {
        result.supersededCount += 1;
        this.recordDispatchMetric('superseded');
      }
    } catch (error) {
      const status = isAmbiguousDelivery(error) ? 'UNKNOWN' : 'FAILED';
      const category = providerErrorCategory(error);
      await this.repository.markDeliveryFailure(this.prisma, {
        eventId: event.id,
        now,
        status,
        providerErrorCategory: category,
      });
      if (status === 'UNKNOWN') {
        result.unknownCount += 1;
        this.recordDispatchMetric('unknown');
      } else {
        result.failedCount += 1;
        this.recordDispatchMetric('failed');
      }
      this.logger.warn(
        // The outbox row keeps the bounded category only; the provider error name, HTTP status and a fixed hint (no
        // provider text, AU-R38) go to this log line (docs/runbooks/auth-session.md Auth mail delivery).
        `[AuthMailDispatcher] provider send failed eventId=${event.id} outcome=${status} errorType=${toErrorType(error)} category=${category} ${formatSesProviderErrorFields(error instanceof SesEmailSenderError ? error.providerError : null)}`,
      );
    }
  }

  private sendPayload(eventId: string, payload: AuthMailEnvelope): Promise<EmailSendReceipt> {
    switch (payload.mailKind) {
      case 'SIGNUP_VERIFICATION':
        return this.emailSender.sendVerificationCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
        });
      case 'PASSWORD_RESET_VERIFICATION':
        return this.emailSender.sendPasswordResetCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
        });
      case 'PASSWORD_CHANGE_VERIFICATION':
        return this.emailSender.sendPasswordChangeCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
        });
      case 'RECOVERY_EMAIL_VERIFICATION':
        return this.emailSender.sendRecoveryEmailCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
        });
      case 'FIND_EMAIL_VERIFICATION':
        return this.emailSender.sendFindEmailCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
        });
      case 'PASSWORD_CHANGED':
        return this.emailSender.sendPasswordChanged({
          email: payload.email,
          correlationId: eventId,
        });
      case 'LEGAL_REVISION_NOTICE':
        return this.emailSender.sendLegalRevisionNotice({
          email: payload.email,
          documentKind: payload.documentKind,
          appliesFrom: payload.appliesFrom,
          changeSummary: payload.changeSummary,
          correlationId: eventId,
        });
    }
  }

  private async isActiveMember(userId: string | null): Promise<boolean> {
    if (userId === null) {
      return false;
    }
    const member = await this.prisma.userAccount.findFirst({
      where: { id: userId, ...activeMemberAccountWhere },
      select: { id: true },
    });
    return member !== null;
  }

  private recordDispatchMetric(outcome: 'accepted' | 'failed' | 'unknown' | 'superseded') {
    this.metrics?.recordDispatch(outcome);
  }
}

// Lag counts from when a mail could first be sent (availableAt), so revision notice mails queued for
// later seconds do not read as late.
function oldestClaimedLagSeconds(events: readonly ClaimedAuthMailOutboxEvent[], now: Date) {
  if (events.length === 0) {
    return 0;
  }

  const oldestAvailableAt = Math.min(...events.map((event) => event.availableAt.getTime()));
  return Math.max(0, (now.getTime() - oldestAvailableAt) / 1_000);
}

class AuthMailProviderTimeoutError extends Error {
  constructor() {
    super('[AuthMailDispatcher] provider acceptance timeout');
    this.name = 'AuthMailProviderTimeoutError';
  }
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timeout: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new AuthMailProviderTimeoutError()), timeoutMs);
        timeout.unref?.();
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

function isAmbiguousDelivery(error: unknown): boolean {
  if (error instanceof AuthMailProviderTimeoutError) {
    return true;
  }
  if (!isEmailProviderCategorizedError(error)) {
    return true;
  }
  return error.providerErrorCategory === 'TRANSIENT' || error.providerErrorCategory === 'UNKNOWN';
}

function providerErrorCategory(error: unknown): string {
  if (error instanceof AuthMailProviderTimeoutError) {
    return 'TIMEOUT';
  }
  if (isEmailProviderCategorizedError(error)) {
    return error.providerErrorCategory;
  }
  return 'UNKNOWN';
}

function emptyResult(): AuthMailDispatchResult {
  return {
    claimedCount: 0,
    acceptedCount: 0,
    failedCount: 0,
    unknownCount: 0,
    supersededCount: 0,
  };
}

function toErrorType(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}
