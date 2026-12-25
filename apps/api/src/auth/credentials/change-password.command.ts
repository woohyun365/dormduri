import type {
  ChangePasswordResponse,
  ChangePasswordWithEmailCodeResponse,
} from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import type {
  AuthenticatedUserContext,
  AuthSessionService,
} from '../sessions/auth-session.service.js';
import { authFailures } from '../errors/auth-failures.js';
import { hashPassword, verifyPasswordHash } from './password-hashing/password-hash.js';
import { isPasswordHashCapacityUnavailableError } from './password-hashing/password-hash-admission.service.js';
import type { AuthSecurityEventService } from '../security-events/auth-security-event.service.js';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import type { AuthMailOutboxWriter } from '../mail/auth-mail-outbox-writer.service.js';
import type { ChangePasswordAdmissionService } from './change-password-admission.service.js';
import type { AuthCredentialMetricsService } from './auth-credential-metrics.service.js';
import type { AuthPasswordPolicyService } from './password-policy/auth-password-policy.service.js';
import type { AuthVerificationService } from '../verification/auth-verification.service.js';
import type { ResolvedVerificationGrant } from '../verification/grant/auth-verification-grant.repository.js';
import {
  acquireVerificationCodePurposeLock,
  CHANGE_PASSWORD_VERIFICATION_GRANT_UNAVAILABLE,
  consumeVerificationGrantOrThrow,
} from '../verification/grant/verification-grant-consumption.js';
import { appendAccountChangeEvent } from '../../accounts/events/account-change-event.writer.js';

const CHANGE_PASSWORD_SESSION_UNAVAILABLE =
  '[AuthChangePasswordOwner] current authenticated session unavailable';
const CHANGE_PASSWORD_OWNER_STALE = '[AuthChangePasswordOwner] observed password owner is stale';

interface AuthChangePasswordOwnerDeps {
  prisma: PrismaService;
  sessionService: Pick<
    AuthSessionService,
    'prepareSessionIssue' | 'appendPreparedSession' | 'signalSessionEnd'
  >;
  securityEvents: Pick<AuthSecurityEventService, 'recordInTransaction'>;
  mailOutboxWriter: Pick<AuthMailOutboxWriter, 'appendPasswordChanged'>;
  admission: Pick<ChangePasswordAdmissionService, 'consume'>;
  passwordPolicy: Pick<AuthPasswordPolicyService, 'evaluateNewPassword'>;
  metrics?: Pick<
    AuthCredentialMetricsService,
    'recordPasswordPolicyRejected' | 'recordSensitiveMutation'
  >;
}

interface AuthChangePasswordWithEmailCodeDeps extends AuthChangePasswordOwnerDeps {
  verificationService: Pick<
    AuthVerificationService,
    'resolveVerificationGrant' | 'matchesVerificationGrantSubject'
  >;
}

interface ChangePasswordAccount {
  id: string;
  email: string;
  emailNormalized: string;
  passwordHash: string;
  nickname: string | null | undefined;
}

/**
 * How the member proved the change: the current password, or a change grant from a code mailed to their own
 * address (AU-R157). Everything else about the change is the same for both (AU-R68·AU-R100·AU-R116).
 */
interface ChangePasswordProof<TFailure> {
  /** The answer when the account or its credential is gone. */
  accountUnavailable(): TFailure;
  /** Null when the proof holds, otherwise the answer. */
  check(account: ChangePasswordAccount): Promise<TFailure | null>;
  /** Runs first in the change transaction; it throws when the proof is no longer usable. */
  consumeInTransaction(tx: Prisma.TransactionClient, now: Date): Promise<void>;
  /** The answer when the transaction found the proof no longer usable. */
  unavailableInTransaction(error: unknown): TFailure | null;
  /** Added to the two security events of the change. */
  eventMetadata: Record<string, string>;
}

type SharedChangePasswordFailure =
  | ReturnType<typeof authFailures.reauthenticationRequired>
  | ReturnType<typeof authFailures.changePasswordThrottled>
  | ReturnType<typeof authFailures.passwordHashCapacityUnavailable>
  | ReturnType<typeof authFailures.passwordPolicyViolation>
  | ReturnType<typeof authFailures.samePasswordNotAllowed>;

type ChangePasswordSuccess = Extract<ChangePasswordResponse, { success: true }>;

export async function changePassword(
  deps: AuthChangePasswordOwnerDeps,
  authUser: AuthenticatedUserContext,
  currentPassword: string,
  newPassword: string,
  requestContext: AuthRequestContext = {},
): Promise<ChangePasswordResponse> {
  return commitPasswordChange(
    deps,
    authUser,
    newPassword,
    requestContext,
    currentPasswordProof(deps, currentPassword),
  );
}

/**
 * The email-code change (AU-R157): the change grant must be of the change purpose, issued for this member's
 * address and this member, unexpired and unused. It is consumed inside the change transaction, so a failed
 * replacement session or outbox write leaves it usable. Login failures are not cleared, as with the current-password
 * change.
 */
export async function changePasswordWithEmailCode(
  deps: AuthChangePasswordWithEmailCodeDeps,
  authUser: AuthenticatedUserContext,
  verificationGrant: string | null,
  newPassword: string,
  requestContext: AuthRequestContext = {},
): Promise<ChangePasswordWithEmailCodeResponse> {
  return commitPasswordChange(
    deps,
    authUser,
    newPassword,
    requestContext,
    emailCodeProof(deps, authUser, verificationGrant),
  );
}

function currentPasswordProof(
  deps: AuthChangePasswordOwnerDeps,
  currentPassword: string,
): ChangePasswordProof<
  | ReturnType<typeof authFailures.currentPasswordInvalid>
  | ReturnType<typeof authFailures.passwordHashCapacityUnavailable>
> {
  return {
    accountUnavailable: () => authFailures.currentPasswordInvalid(),
    async check(account) {
      let matches: boolean;
      try {
        matches = await verifyPasswordHash(account.passwordHash, currentPassword, 'change_verify');
      } catch (error) {
        if (isPasswordHashCapacityUnavailableError(error)) {
          return authFailures.passwordHashCapacityUnavailable(error.retryAfterSeconds);
        }
        throw error;
      }
      if (!matches) {
        deps.metrics?.recordSensitiveMutation('change_password', 'rejected');
        return authFailures.currentPasswordInvalid();
      }
      return null;
    },
    consumeInTransaction: () => Promise.resolve(),
    unavailableInTransaction: () => null,
    eventMetadata: {},
  };
}

function emailCodeProof(
  deps: AuthChangePasswordWithEmailCodeDeps,
  authUser: AuthenticatedUserContext,
  verificationGrant: string | null,
): ChangePasswordProof<ReturnType<typeof authFailures.changePasswordRestartRequired>> {
  let resolvedGrant: ResolvedVerificationGrant | null = null;
  return {
    accountUnavailable: () => authFailures.changePasswordRestartRequired(),
    async check(account) {
      resolvedGrant = await deps.verificationService.resolveVerificationGrant(
        verificationGrant,
        'CHANGE_PASSWORD',
      );
      if (
        !resolvedGrant ||
        resolvedGrant.eligibleUserId !== authUser.id ||
        !deps.verificationService.matchesVerificationGrantSubject(
          resolvedGrant,
          account.emailNormalized,
        )
      ) {
        deps.metrics?.recordSensitiveMutation('change_password', 'rejected');
        return authFailures.changePasswordRestartRequired();
      }
      return null;
    },
    async consumeInTransaction(tx, now) {
      if (!resolvedGrant) {
        throw new Error(CHANGE_PASSWORD_VERIFICATION_GRANT_UNAVAILABLE);
      }
      await acquireVerificationCodePurposeLock(tx, resolvedGrant.subjectKey, 'CHANGE_PASSWORD');
      await consumeVerificationGrantOrThrow(
        tx,
        {
          id: resolvedGrant.id,
          purpose: resolvedGrant.purpose,
          tokenHash: resolvedGrant.tokenHash,
        },
        now,
        CHANGE_PASSWORD_VERIFICATION_GRANT_UNAVAILABLE,
      );
    },
    unavailableInTransaction: (error) =>
      error instanceof Error && error.message === CHANGE_PASSWORD_VERIFICATION_GRANT_UNAVAILABLE
        ? authFailures.changePasswordRestartRequired()
        : null,
    eventMetadata: { method: 'email_code' },
  };
}

async function commitPasswordChange<TFailure>(
  deps: AuthChangePasswordOwnerDeps,
  authUser: AuthenticatedUserContext,
  newPassword: string,
  requestContext: AuthRequestContext,
  proof: ChangePasswordProof<TFailure>,
): Promise<ChangePasswordSuccess | SharedChangePasswordFailure | TFailure> {
  if (!authUser.sessionId) {
    deps.metrics?.recordSensitiveMutation('change_password', 'session_required');
    return authFailures.reauthenticationRequired();
  }

  // Both ways share one member and session admission key (AU-R116).
  const retryAfterSeconds = await deps.admission.consume(authUser.id, authUser.sessionId);
  if (retryAfterSeconds) {
    return authFailures.changePasswordThrottled(retryAfterSeconds);
  }

  const user = await deps.prisma.userAccount.findUnique({
    where: { id: authUser.id },
    select: {
      id: true,
      email: true,
      emailNormalized: true,
      deletedAt: true,
      passwordCredential: {
        select: { passwordHash: true },
      },
      displayIdentity: {
        select: { nickname: true },
      },
    },
  });

  const credential = user?.passwordCredential;
  if (!user || user.deletedAt || !credential) {
    deps.metrics?.recordSensitiveMutation('change_password', 'rejected');
    return proof.accountUnavailable();
  }
  const account: ChangePasswordAccount = {
    id: user.id,
    email: user.email,
    emailNormalized: user.emailNormalized,
    passwordHash: credential.passwordHash,
    nickname: user.displayIdentity?.nickname,
  };

  const proofFailure = await proof.check(account);
  if (proofFailure !== null) {
    return proofFailure;
  }

  const passwordDecision = deps.passwordPolicy.evaluateNewPassword(newPassword, {
    email: account.email,
    nickname: account.nickname,
  });
  if (!passwordDecision.ok) {
    deps.metrics?.recordPasswordPolicyRejected('change_password', passwordDecision.reason);
    deps.metrics?.recordSensitiveMutation('change_password', 'rejected');
    return authFailures.passwordPolicyViolation(passwordDecision.message, 'newPassword');
  }

  let samePassword: boolean;
  try {
    samePassword = await verifyPasswordHash(account.passwordHash, newPassword, 'change_verify');
  } catch (error) {
    if (isPasswordHashCapacityUnavailableError(error)) {
      return authFailures.passwordHashCapacityUnavailable(error.retryAfterSeconds);
    }
    throw error;
  }
  if (samePassword) {
    deps.metrics?.recordSensitiveMutation('change_password', 'rejected');
    return authFailures.samePasswordNotAllowed();
  }

  const databaseNow = await deps.prisma.getDatabaseNow();
  const observedSession = await deps.prisma.authSession.findFirst({
    where: {
      id: authUser.sessionId,
      userId: account.id,
      revokedAt: null,
      expiresAt: { gt: databaseNow },
    },
    select: { rememberMe: true },
  });
  if (!observedSession) {
    deps.metrics?.recordSensitiveMutation('change_password', 'session_required');
    return authFailures.reauthenticationRequired();
  }

  let passwordHash: string;
  try {
    passwordHash = await hashPassword(newPassword, 'change_hash');
  } catch (error) {
    if (isPasswordHashCapacityUnavailableError(error)) {
      return authFailures.passwordHashCapacityUnavailable(error.retryAfterSeconds);
    }
    throw error;
  }
  const preparedSession = await deps.sessionService.prepareSessionIssue(
    account.id,
    account.email,
    observedSession.rememberMe,
    requestContext,
  );

  try {
    const commit = await deps.prisma.runSerializableTransaction(async (tx) => {
      await proof.consumeInTransaction(tx, databaseNow);

      const currentSession = await tx.authSession.findFirst({
        where: {
          id: authUser.sessionId,
          userId: account.id,
          rememberMe: observedSession.rememberMe,
          revokedAt: null,
          expiresAt: {
            gt: databaseNow,
          },
        },
        select: { id: true },
      });

      if (!currentSession) {
        throw new Error(CHANGE_PASSWORD_SESSION_UNAVAILABLE);
      }

      const passwordUpdate = await tx.userPasswordCredential.updateMany({
        where: {
          userId: account.id,
          passwordHash: account.passwordHash,
          user: { deletedAt: null },
        },
        data: { passwordHash, passwordChangedAt: databaseNow },
      });
      if (passwordUpdate.count !== 1) {
        throw new Error(CHANGE_PASSWORD_OWNER_STALE);
      }
      await appendAccountChangeEvent(tx, {
        userId: account.id,
        type: 'PASSWORD_CHANGED',
        actorType: 'USER',
        actorUserId: account.id,
      });

      const revokeResult = await tx.authSession.updateMany({
        where: { userId: account.id, revokedAt: null },
        data: { revokedAt: databaseNow },
      });
      if (revokeResult.count > 0) {
        await deps.sessionService.signalSessionEnd(tx, account.id);
      }
      try {
        await deps.sessionService.appendPreparedSession(tx, preparedSession);
      } catch (error) {
        deps.metrics?.recordSensitiveMutation('change_password', 'replacement_session_failed');
        throw error;
      }
      try {
        await deps.mailOutboxWriter.appendPasswordChanged(tx, {
          targetUserId: account.id,
          email: account.email,
          now: databaseNow,
        });
      } catch (error) {
        deps.metrics?.recordSensitiveMutation('change_password', 'outbox_append_failed');
        throw error;
      }
      try {
        await deps.securityEvents.recordInTransaction(tx, {
          type: 'SESSION_REVOKE_ALL',
          severity: 'INFO',
          actorUserId: account.id,
          targetUserId: account.id,
          sessionId: authUser.sessionId,
          emailNormalized: account.email,
          requestIp: requestContext.requestIp,
          userAgent: requestContext.userAgent,
          metadata: {
            reason: 'change_password',
            revokedCount: revokeResult.count,
            ...proof.eventMetadata,
          },
        });
        await deps.securityEvents.recordInTransaction(tx, {
          type: 'CHANGE_PASSWORD_SUCCEEDED',
          severity: 'INFO',
          actorUserId: account.id,
          targetUserId: account.id,
          sessionId: preparedSession.result.sessionId,
          emailNormalized: account.email,
          requestIp: requestContext.requestIp,
          userAgent: requestContext.userAgent,
          ...(Object.keys(proof.eventMetadata).length > 0
            ? { metadata: { ...proof.eventMetadata } }
            : {}),
        });
      } catch (error) {
        deps.metrics?.recordSensitiveMutation('change_password', 'audit_append_failed');
        throw error;
      }

      return {
        rememberMe: observedSession.rememberMe,
        revokedSessionCount: revokeResult.count,
        replacementSessionId: preparedSession.result.sessionId,
      } as const;
    });

    deps.metrics?.recordSensitiveMutation('change_password', 'committed');
    return {
      success: true,
      accessToken: preparedSession.result.accessToken,
      renewalToken: preparedSession.result.renewalToken,
      rememberMe: commit.rememberMe,
    };
  } catch (error) {
    if (
      error instanceof Error &&
      [CHANGE_PASSWORD_SESSION_UNAVAILABLE, CHANGE_PASSWORD_OWNER_STALE].includes(error.message)
    ) {
      deps.metrics?.recordSensitiveMutation('change_password', 'stale');
      return authFailures.reauthenticationRequired();
    }
    const proofUnavailable = proof.unavailableInTransaction(error);
    if (proofUnavailable !== null) {
      deps.metrics?.recordSensitiveMutation('change_password', 'stale');
      return proofUnavailable;
    }

    deps.metrics?.recordSensitiveMutation('change_password', 'failed');
    throw error;
  }
}
