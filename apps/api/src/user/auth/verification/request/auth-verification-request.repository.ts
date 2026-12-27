import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { VerificationCodePurpose } from '@repo/database/enums';
import {
  acquireTransactionAdvisoryLock,
  getVerificationBackstopRetryAfterSeconds,
  getVerificationRetryAfterSeconds,
} from '@repo/database/sql';
import { PrismaService } from '#platform/database/prisma.service.js';
import { verificationMailKindFor } from '../../mail/auth-mail-envelope.types.js';
import {
  getVerificationCodePurposeLockKey,
  VERIFICATION_CODE_PURPOSE_LOCK_NAMESPACE,
} from '../grant/auth-verification-lock.js';

export interface PendingVerificationRequestInput {
  id: string;
  subjectKey: string;
  codeHash: string;
  ttlSeconds: number;
  requestIpKey: string | null;
  emailEnvelope: {
    payloadCiphertext: Buffer;
    payloadIv: Buffer;
    payloadAuthTag: Buffer;
    keyVersion: string;
  };
  /** The member a recovery or find-email code is issued for; null for the other purposes (AU-R161). */
  eligibleUserId?: string | null;
  /** The member agreed to the optional consent with this recovery code request (AU-R159). */
  recoveryEmailConsent?: boolean;
}

export class VerificationRequestThrottledError extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super('[AuthVerificationRequestRepository] verification request throttled');
    this.name = 'VerificationRequestThrottledError';
  }
}

@Injectable()
export class AuthVerificationRequestRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findRetryAfterSeconds(
    subjectKey: string,
    purpose: VerificationCodePurpose,
    requestIpKey: string,
    cooldownSeconds: number,
  ): Promise<number | null> {
    const [latestRequest] = await this.prisma.$queryRawTyped(
      getVerificationRetryAfterSeconds(subjectKey, purpose, requestIpKey, cooldownSeconds),
    );

    return latestRequest?.retryAfterSeconds ?? null;
  }

  async findBackstopRetryAfterSeconds(
    subjectKey: string,
    purpose: VerificationCodePurpose,
    cooldownWindowSeconds: number,
    limit: number,
  ): Promise<number | null> {
    const [recentRequests] = await this.prisma.$queryRawTyped(
      getVerificationBackstopRetryAfterSeconds(subjectKey, purpose, cooldownWindowSeconds),
    );

    if (
      !recentRequests ||
      recentRequests.requestCount == null ||
      recentRequests.requestCount < limit ||
      !recentRequests.oldestRequestAt
    ) {
      return null;
    }

    const retryAfterSeconds = Math.ceil(
      (recentRequests.oldestRequestAt.getTime() + cooldownWindowSeconds * 1000 - Date.now()) / 1000,
    );

    return retryAfterSeconds > 0 ? retryAfterSeconds : null;
  }

  async append(input: {
    subjectKey: string;
    purpose: VerificationCodePurpose;
    requestIpKey: string;
    cooldownSeconds: number;
    backstopWindowSeconds: number;
    backstopLimit: number;
    candidate: PendingVerificationRequestInput | null;
    securityEvent: Prisma.AuthSecurityEventCreateInput | null;
  }): Promise<void> {
    const issuedAt = await this.prisma.getDatabaseNow();

    await this.prisma.runReadCommittedTransaction(async (tx) => {
      await tx.$queryRawTyped(
        acquireTransactionAdvisoryLock(
          VERIFICATION_CODE_PURPOSE_LOCK_NAMESPACE,
          getVerificationCodePurposeLockKey(input.subjectKey, input.purpose),
        ),
      );

      const retryAfterSeconds = await this.findRetryAfterSecondsInTransaction(tx, input, issuedAt);
      if (retryAfterSeconds) {
        throw new VerificationRequestThrottledError(retryAfterSeconds);
      }

      await tx.verificationCodeRequestLog.create({
        data: {
          subjectKey: input.subjectKey,
          purpose: input.purpose,
          requestIpKey: input.requestIpKey,
          createdAt: issuedAt,
        },
      });

      if (input.securityEvent) {
        await tx.authSecurityEvent.create({ data: input.securityEvent });
      }

      if (!input.candidate) {
        return;
      }

      await this.supersedePendingCandidates(tx, input.subjectKey, input.purpose, issuedAt);

      const codeExpiresAt = new Date(issuedAt.getTime() + input.candidate.ttlSeconds * 1_000);
      await tx.verificationCode.create({
        data: {
          id: input.candidate.id,
          subjectKey: input.subjectKey,
          purpose: input.purpose,
          codeHash: input.candidate.codeHash,
          deliveryStatus: 'PENDING',
          issuedAt,
          codeExpiresAt,
          activatedAt: null,
          requestIpKey: input.candidate.requestIpKey,
          eligibleUserId: input.candidate.eligibleUserId ?? null,
          recoveryEmailConsent: input.candidate.recoveryEmailConsent ?? false,
          mailEvents: {
            create: {
              mailKind: verificationMailKindFor(input.purpose),
              purpose: input.purpose,
              payloadCiphertext: toPrismaBytes(input.candidate.emailEnvelope.payloadCiphertext),
              payloadIv: toPrismaBytes(input.candidate.emailEnvelope.payloadIv),
              payloadAuthTag: toPrismaBytes(input.candidate.emailEnvelope.payloadAuthTag),
              keyVersion: input.candidate.emailEnvelope.keyVersion,
              expiresAt: codeExpiresAt,
            },
          },
        },
      });
    });
  }

  private async findRetryAfterSecondsInTransaction(
    tx: Prisma.TransactionClient,
    input: {
      subjectKey: string;
      purpose: VerificationCodePurpose;
      requestIpKey: string;
      cooldownSeconds: number;
      backstopWindowSeconds: number;
      backstopLimit: number;
    },
    now: Date,
  ): Promise<number | null> {
    const [[latestRequest], [recentRequests]] = await Promise.all([
      tx.$queryRawTyped(
        getVerificationRetryAfterSeconds(
          input.subjectKey,
          input.purpose,
          input.requestIpKey,
          input.cooldownSeconds,
        ),
      ),
      tx.$queryRawTyped(
        getVerificationBackstopRetryAfterSeconds(
          input.subjectKey,
          input.purpose,
          input.backstopWindowSeconds,
        ),
      ),
    ]);
    const backstopRetryAfterSeconds =
      recentRequests?.requestCount != null &&
      recentRequests.requestCount >= input.backstopLimit &&
      recentRequests.oldestRequestAt
        ? Math.ceil(
            (recentRequests.oldestRequestAt.getTime() +
              input.backstopWindowSeconds * 1_000 -
              now.getTime()) /
              1_000,
          )
        : null;
    const candidates = [latestRequest?.retryAfterSeconds, backstopRetryAfterSeconds].filter(
      (value): value is number => typeof value === 'number' && value > 0,
    );
    return candidates.length > 0 ? Math.max(...candidates) : null;
  }

  private async supersedePendingCandidates(
    tx: Prisma.TransactionClient,
    subjectKey: string,
    purpose: VerificationCodePurpose,
    now: Date,
  ): Promise<void> {
    const pending = await tx.verificationCode.findMany({
      where: {
        subjectKey,
        purpose,
        deliveryStatus: 'PENDING',
        consumedAt: null,
      },
      select: { id: true },
    });
    const pendingIds = pending.map((record) => record.id);
    if (pendingIds.length === 0) {
      return;
    }

    await tx.authMailOutboxEvent.updateMany({
      where: {
        verificationCodeId: { in: pendingIds },
        status: { in: ['PENDING', 'PROCESSING'] },
      },
      data: {
        status: 'SUPERSEDED',
        payloadCiphertext: null,
        payloadIv: null,
        payloadAuthTag: null,
        lockedAt: null,
        lockedBy: null,
        completedAt: now,
      },
    });
    await tx.verificationCode.updateMany({
      where: { id: { in: pendingIds }, deliveryStatus: 'PENDING' },
      data: {
        deliveryStatus: 'SUPERSEDED',
        consumedAt: now,
      },
    });
  }
}

function toPrismaBytes(input: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  return copy;
}
