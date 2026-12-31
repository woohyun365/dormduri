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
  drainBackgroundJob,
  runBackgroundJobTick,
} from '#platform/background-jobs/background-job-metrics.service.js';
import { runWithTimeLimit } from '#platform/background-jobs/time-limit.js';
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
import { SendStartWindow } from './send-start-window.js';
import { activeMemberAccountWhere } from '../../accounts/records/account-records.reader.js';

export type AuthMailDispatchResult = {
  claimedCount: number;
  acceptedCount: number;
  failedCount: number;
  unknownCount: number;
  supersededCount: number;
};

// With two batches on their way, a mail server that needs two seconds for an answer still gets a full batch each tick.
const IN_FLIGHT_BATCHES = 2;
// Longer than one send may take, and inside the compose stop_grace_period (30s).
export const SHUTDOWN_SEND_DRAIN_TIMEOUT_MS = 6_000;

/**
 * Sends the queued auth mails. Each tick claims up to a batch and starts its sends without waiting for the mails of
 * earlier ticks, up to two batches at once and a batch in any one interval. Its own database work goes one at a time, so
 * a burst takes one connection of the pool and the Serializable results do not conflict with each other.
 */
@Injectable()
export class AuthMailDispatcherService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AuthMailDispatcherService.name);
  private readonly inFlightIds = new Set<string>();
  private readonly activeRuns = new Set<Promise<unknown>>();
  private readonly sendStarts: SendStartWindow;
  private databaseLine: Promise<unknown> = Promise.resolve();
  private interval: NodeJS.Timeout | null = null;
  private claiming = false;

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
  ) {
    this.sendStarts = new SendStartWindow(
      settings.mailDispatcherBatchSize,
      settings.mailDispatcherIntervalMs,
    );
  }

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
          if (this.claimLimit() === 0) {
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

  /** Waits for the mails on their way, so their results are written before the database connections close. */
  async onModuleDestroy(): Promise<void> {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    if (this.activeRuns.size === 0) {
      return;
    }
    const runs = Promise.allSettled(this.activeRuns);
    if (!(await drainBackgroundJob(runs, SHUTDOWN_SEND_DRAIN_TIMEOUT_MS))) {
      this.logger.warn(
        `[AuthMailDispatcher] mails still on their way after ${SHUTDOWN_SEND_DRAIN_TIMEOUT_MS}ms shutdown wait count=${this.inFlightIds.size}`,
      );
    }
  }

  /** Claims one batch and ends when each of its mails has its result. A call during another claim does nothing. */
  async dispatchOnce(now?: Date): Promise<AuthMailDispatchResult> {
    const limit = this.claimLimit();
    if (limit === 0) {
      return emptyResult();
    }
    const run = this.dispatchBatch(limit, now);
    this.activeRuns.add(run);
    try {
      return await run;
    } finally {
      this.activeRuns.delete(run);
    }
  }

  private claimLimit(): number {
    if (this.claiming) {
      return 0;
    }
    const batchSize = this.settings.mailDispatcherBatchSize;
    return Math.min(batchSize, batchSize * IN_FLIGHT_BATCHES - this.inFlightIds.size);
  }

  private async dispatchBatch(limit: number, now?: Date): Promise<AuthMailDispatchResult> {
    const { events, claimedAt } = await this.claim(limit, now);
    const result = emptyResult();
    result.claimedCount = events.length;

    // One mail that cannot be finished leaves the others alone; the tick still counts as failed.
    const outcomes = await Promise.allSettled(
      events.map((event) =>
        this.dispatchClaimed(event, claimedAt, result).finally(() =>
          this.inFlightIds.delete(event.id),
        ),
      ),
    );
    const failure = outcomes.find((outcome) => outcome.status === 'rejected');
    if (failure) {
      throw failure.reason;
    }
    return result;
  }

  private async claim(limit: number, now?: Date) {
    this.claiming = true;
    try {
      return await this.inDatabaseLine(async () => {
        const claimedAt = now ?? (await this.prisma.getDatabaseNow());
        await this.repository.expirePayloads(this.prisma, claimedAt);
        // Read before the claim: a revision notice that waits behind the code mails is in no claimed batch.
        const waitingSince = await this.repository.findOldestWaitingSince(this.prisma, claimedAt);
        const claimed = await this.repository.claimBatch(this.prisma, {
          limit,
          now: claimedAt,
          claimLeaseMs: this.settings.mailDispatcherClaimLeaseMs,
        });
        // A lease that ran out while this process still sends the mail gives the row back; sending it again would
        // deliver it twice.
        const events = claimed.filter((event) => !this.inFlightIds.has(event.id));
        for (const event of events) {
          this.inFlightIds.add(event.id);
        }
        this.metrics?.recordOutboxLag(oldestLagSeconds(waitingSince, events, claimedAt));
        return { events, claimedAt };
      });
    } finally {
      this.claiming = false;
    }
  }

  private inDatabaseLine<T>(work: () => Promise<T>): Promise<T> {
    const run = this.databaseLine.then(work);
    this.databaseLine = run.catch(() => undefined);
    return run;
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
      await this.markSuperseded(event.id, now);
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
      await this.markDeliveryFailure(event.id, now, 'FAILED', 'PAYLOAD_INVALID');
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
      !(await this.isNoticeDue(payload.legalVersionId, event.targetUserId))
    ) {
      await this.markSuperseded(event.id, now);
      result.supersededCount += 1;
      this.recordDispatchMetric('superseded');
      return;
    }

    await this.sendStarts.take();
    try {
      const receipt = await this.sendWithinTimeout(event.id, payload);
      const accepted = await this.inDatabaseLine(() =>
        this.repository.markAccepted(this.prisma, {
          eventId: event.id,
          now,
          providerMessageId: receipt.providerMessageId,
        }),
      );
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
      await this.markDeliveryFailure(event.id, now, status, category);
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

  private markSuperseded(eventId: string, now: Date) {
    return this.inDatabaseLine(() => this.repository.markSuperseded(this.prisma, { eventId, now }));
  }

  private markDeliveryFailure(
    eventId: string,
    now: Date,
    status: 'FAILED' | 'UNKNOWN',
    providerErrorCategory: string,
  ) {
    return this.inDatabaseLine(() =>
      this.repository.markDeliveryFailure(this.prisma, {
        eventId,
        now,
        status,
        providerErrorCategory,
      }),
    );
  }

  private async sendWithinTimeout(
    eventId: string,
    payload: AuthMailEnvelope,
  ): Promise<EmailSendReceipt> {
    const startedAt = performance.now();
    const record = (outcome: 'accepted' | 'failed' | 'unknown') =>
      this.metrics?.recordSendDuration(outcome, (performance.now() - startedAt) / 1_000);
    try {
      const receipt = await runWithTimeLimit(
        (abortSignal) => this.sendPayload(eventId, payload, abortSignal),
        {
          timeoutMs: this.settings.mailSendTimeoutMs,
          onTimeout: () => new AuthMailProviderTimeoutError(),
        },
      );
      record('accepted');
      return receipt;
    } catch (error) {
      record(isAmbiguousDelivery(error) ? 'unknown' : 'failed');
      throw error;
    }
  }

  /**
   * A code mail is cut off at the time limit: its code no longer works then, and the member asks for a new one. The two
   * notices are never sent again, so they get no signal and a slow one can still arrive.
   */
  private sendPayload(
    eventId: string,
    payload: AuthMailEnvelope,
    abortSignal: AbortSignal,
  ): Promise<EmailSendReceipt> {
    switch (payload.mailKind) {
      case 'SIGNUP_VERIFICATION':
        return this.emailSender.sendVerificationCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
          abortSignal,
        });
      case 'PASSWORD_RESET_VERIFICATION':
        return this.emailSender.sendPasswordResetCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
          abortSignal,
        });
      case 'PASSWORD_CHANGE_VERIFICATION':
        return this.emailSender.sendPasswordChangeCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
          abortSignal,
        });
      case 'RECOVERY_EMAIL_VERIFICATION':
        return this.emailSender.sendRecoveryEmailCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
          abortSignal,
        });
      case 'FIND_EMAIL_VERIFICATION':
        return this.emailSender.sendFindEmailCode({
          email: payload.email,
          code: payload.code,
          expiresInSeconds: payload.expiresInSeconds,
          correlationId: eventId,
          abortSignal,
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

  private isNoticeDue(legalVersionId: string, userId: string | null): Promise<boolean> {
    return this.inDatabaseLine(
      async () =>
        (await isLegalRevisionNoticeLive(this.prisma, legalVersionId)) &&
        (await this.isActiveMember(userId)),
    );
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
/** The claimed mails count too: one whose lease ran out no longer waits as pending. */
function oldestLagSeconds(
  waitingSince: Date | null,
  events: readonly ClaimedAuthMailOutboxEvent[],
  now: Date,
) {
  const oldestAvailableAt = Math.min(
    now.getTime(),
    ...(waitingSince ? [waitingSince.getTime()] : []),
    ...events.map((event) => event.availableAt.getTime()),
  );
  return (now.getTime() - oldestAvailableAt) / 1_000;
}

class AuthMailProviderTimeoutError extends Error {
  constructor() {
    super('[AuthMailDispatcher] provider acceptance timeout');
    this.name = 'AuthMailProviderTimeoutError';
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
