import { Injectable } from '@nestjs/common';
import type {
  FindEmailCodeRequest,
  FindEmailCodeResponse,
  FindEmailVerifyRequest,
  FindEmailVerifyResponse,
  RecoveryEmailCodeRequest,
  RecoveryEmailCodeResponse,
  RecoveryEmailDeleteResponse,
  RecoveryEmailSaveRequest,
  RecoveryEmailSaveResponse,
  RecoveryEmailStatusResponse,
} from '@repo/account-contract';
import { LegalDocumentKind } from '@repo/legal-contract';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  isPrismaKnownRequestError,
  prismaErrorTargetIncludes,
} from '#platform/database/prisma-error.js';
import { findCurrentLegalVersionId } from '#compliance/legal/queries/legal-current-version.query.js';
import { AuthAddressRecordEraser } from '../application/auth-address-record-eraser.service.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { isKnuAuthEmail, normalizeAuthEmail } from '../domain/auth-email-identity.policy.js';
import type { AuthRequestContext } from '#platform/security/access/auth-request-context.js';
import { authFailures } from '../errors/auth-failures.js';
import { AuthVerificationService } from '../verification/auth-verification.service.js';
import type { ResolvedVerificationGrant } from '../verification/grant/auth-verification-grant.repository.js';
import {
  acquireVerificationCodePurposeLock,
  consumeVerificationGrantOrThrow,
} from '../verification/grant/verification-grant-consumption.js';

const RECOVERY_EMAIL_GRANT_UNAVAILABLE = '[AuthRecoveryEmail] verification grant unavailable';
const FIND_EMAIL_ANSWER_UNAVAILABLE = '[AuthRecoveryEmail] find-email answer unavailable';

/** No code is ever issued for this owner, so checking a code for an unregistered address fails the usual way. */
const UNREGISTERED_OWNER = '';

class RecoveryEmailInUseError extends Error {
  override readonly name = 'RecoveryEmailInUseError';
}

class RecoveryEmailConsentMissingError extends Error {
  override readonly name = 'RecoveryEmailConsentMissingError';
}

/**
 * The optional recovery email of a signed-in member and the public find-email check (authentication AU-R159~AU-R161,
 * account-recovery D-K3·D-K5). Codes go to the typed address and are bound to the member from issue; the API checks a
 * code and consumes its grant in the transaction that writes, so the grant never leaves the API.
 */
@Injectable()
export class AuthRecoveryEmailUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly verificationService: AuthVerificationService,
    private readonly addressRecordEraser: AuthAddressRecordEraser,
  ) {}

  async getStatus(authUser: AuthenticatedUserContext): Promise<RecoveryEmailStatusResponse> {
    const registered = await this.prisma.userRecoveryEmail.findUnique({
      where: { userId: authUser.id },
      select: { email: true },
    });
    return registered ? { status: 'REGISTERED', email: registered.email } : { status: 'NONE' };
  }

  async requestCode(
    authUser: AuthenticatedUserContext,
    request: RecoveryEmailCodeRequest,
    requestContext: AuthRequestContext,
  ): Promise<RecoveryEmailCodeResponse> {
    const emailNormalized = normalizeAuthEmail(request.email);
    if (isKnuAuthEmail(emailNormalized)) {
      return authFailures.recoveryEmailSchoolAddress();
    }
    const [account, registered] = await Promise.all([
      this.prisma.userAccount.findUnique({
        where: { id: authUser.id },
        select: { emailNormalized: true },
      }),
      this.prisma.userRecoveryEmail.findUnique({
        where: { userId: authUser.id },
        select: { userId: true },
      }),
    ]);
    if (account?.emailNormalized === emailNormalized) {
      return authFailures.recoveryEmailSchoolAddress();
    }
    // A change keeps the item, purpose and period, so only a first registration asks for consent (D-K3).
    if (!registered && request.consent !== true) {
      return authFailures.recoveryEmailConsentRequired();
    }
    await this.verificationService.maybeSendRecoveryEmailCode(
      emailNormalized,
      { userId: authUser.id, consented: request.consent === true },
      requestContext,
    );
    return { success: true };
  }

  async save(
    authUser: AuthenticatedUserContext,
    request: RecoveryEmailSaveRequest,
    requestContext: AuthRequestContext,
  ): Promise<RecoveryEmailSaveResponse> {
    const emailNormalized = normalizeAuthEmail(request.email);
    const grant = await this.checkCode(
      emailNormalized,
      'RECOVERY_EMAIL',
      request.code,
      authUser.id,
      requestContext,
    );
    if (!grant) {
      return authFailures.verificationCodeInvalid();
    }

    const now = await this.prisma.getDatabaseNow();
    try {
      const replaced = await this.prisma.runSerializableTransaction(async (tx) => {
        await acquireVerificationCodePurposeLock(tx, grant.subjectKey, 'RECOVERY_EMAIL');
        await consumeVerificationGrantOrThrow(
          tx,
          { id: grant.id, purpose: grant.purpose, tokenHash: grant.tokenHash },
          now,
          RECOVERY_EMAIL_GRANT_UNAVAILABLE,
        );
        const holder = await tx.userRecoveryEmail.findUnique({
          where: { emailNormalized },
          select: { userId: true },
        });
        if (holder && holder.userId !== authUser.id) {
          throw new RecoveryEmailInUseError();
        }

        const current = await tx.userRecoveryEmail.findUnique({
          where: { userId: authUser.id },
          select: { emailNormalized: true },
        });
        if (current) {
          await tx.userRecoveryEmail.update({
            where: { userId: authUser.id },
            data: { email: request.email, emailNormalized, verifiedAt: now },
          });
          if (current.emailNormalized === emailNormalized) {
            return false;
          }
          // The earlier address goes at once, with the codes and request rows kept under it (D-K4).
          await this.addressRecordEraser.eraseRecoveryAddressRecordsInTransaction(
            tx,
            current.emailNormalized,
          );
          return true;
        }

        // A change asks for no consent, so when the address being changed was deleted while its code was being sent, the
        // member agrees again first. The code itself says whether they did.
        const code = await tx.verificationCode.findUnique({
          where: { id: grant.id },
          select: { recoveryEmailConsent: true },
        });
        if (!code?.recoveryEmailConsent) {
          throw new RecoveryEmailConsentMissingError();
        }
        await tx.userRecoveryEmail.create({
          data: {
            userId: authUser.id,
            email: request.email,
            emailNormalized,
            verifiedAt: now,
            consentedAt: now,
            consentPrivacyPolicyVersionId: await findCurrentLegalVersionId(
              tx,
              LegalDocumentKind.PRIVACY_POLICY,
              now,
            ),
          },
        });
        return false;
      });
      return { success: true, email: request.email, replaced };
    } catch (error) {
      if (
        error instanceof RecoveryEmailInUseError ||
        (isPrismaKnownRequestError(error, 'P2002') &&
          prismaErrorTargetIncludes(error, 'emailNormalized'))
      ) {
        return authFailures.recoveryEmailInUse();
      }
      if (error instanceof RecoveryEmailConsentMissingError) {
        return authFailures.recoveryEmailConsentRequired();
      }
      if (error instanceof Error && error.message === RECOVERY_EMAIL_GRANT_UNAVAILABLE) {
        return authFailures.verificationCodeInvalid();
      }
      throw error;
    }
  }

  async remove(authUser: AuthenticatedUserContext): Promise<RecoveryEmailDeleteResponse> {
    await this.prisma.runSerializableTransaction((tx) =>
      this.addressRecordEraser.eraseRecoveryEmailInTransaction(tx, authUser.id),
    );
    return { success: true };
  }

  /** The same answer, limits and response time whether the address is registered or not (AU-R160). */
  async requestFindEmailCode(
    request: FindEmailCodeRequest,
    requestContext: AuthRequestContext,
  ): Promise<FindEmailCodeResponse> {
    const emailNormalized = normalizeAuthEmail(request.email);
    const ownerUserId = await this.findRecoveryOwner(emailNormalized);
    await this.verificationService.maybeSendFindEmailCode(
      emailNormalized,
      ownerUserId,
      requestContext,
    );
    return { success: true };
  }

  async verifyFindEmail(
    request: FindEmailVerifyRequest,
    requestContext: AuthRequestContext,
  ): Promise<FindEmailVerifyResponse> {
    const emailNormalized = normalizeAuthEmail(request.email);
    const ownerUserId = (await this.findRecoveryOwner(emailNormalized)) ?? UNREGISTERED_OWNER;
    const grant = await this.checkCode(
      emailNormalized,
      'FIND_EMAIL',
      request.code,
      ownerUserId,
      requestContext,
    );
    if (!grant) {
      return authFailures.verificationCodeInvalid();
    }

    const now = await this.prisma.getDatabaseNow();
    try {
      const loginEmail = await this.prisma.runSerializableTransaction(async (tx) => {
        await acquireVerificationCodePurposeLock(tx, grant.subjectKey, 'FIND_EMAIL');
        await consumeVerificationGrantOrThrow(
          tx,
          { id: grant.id, purpose: grant.purpose, tokenHash: grant.tokenHash },
          now,
          FIND_EMAIL_ANSWER_UNAVAILABLE,
        );
        const registered = await tx.userRecoveryEmail.findUnique({
          where: { emailNormalized },
          select: { userId: true, user: { select: { email: true, deletedAt: true } } },
        });
        if (!registered || registered.userId !== ownerUserId || registered.user.deletedAt) {
          throw new Error(FIND_EMAIL_ANSWER_UNAVAILABLE);
        }
        return registered.user.email;
      });
      return { success: true, loginEmail };
    } catch (error) {
      if (error instanceof Error && error.message === FIND_EMAIL_ANSWER_UNAVAILABLE) {
        return authFailures.verificationCodeInvalid();
      }
      throw error;
    }
  }

  /** The account a recovery address names, while it is not withdrawn; a suspended account still counts (D-K5). */
  private async findRecoveryOwner(emailNormalized: string): Promise<string | null> {
    const registered = await this.prisma.userRecoveryEmail.findUnique({
      where: { emailNormalized },
      select: { userId: true, user: { select: { deletedAt: true } } },
    });
    return registered && !registered.user.deletedAt ? registered.userId : null;
  }

  private async checkCode(
    emailNormalized: string,
    purpose: 'RECOVERY_EMAIL' | 'FIND_EMAIL',
    code: string,
    userId: string,
    requestContext: AuthRequestContext,
  ): Promise<ResolvedVerificationGrant | null> {
    const verified = await this.verificationService.verifyBoundCode(
      emailNormalized,
      purpose,
      code,
      userId,
      requestContext,
    );
    if (!verified.success) {
      return null;
    }
    const grant = await this.verificationService.resolveVerificationGrant(
      verified.verificationGrant,
      purpose,
    );
    return grant &&
      grant.eligibleUserId === userId &&
      this.verificationService.matchesVerificationGrantSubject(grant, emailNormalized)
      ? grant
      : null;
  }
}
