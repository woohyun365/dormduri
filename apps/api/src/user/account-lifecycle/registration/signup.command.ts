import type { SignupRequest, LoginResponse } from '@repo/account-contract';
import { isCollegeAvailableForCampus } from '@repo/profile-contract';
import { randomUUID } from 'node:crypto';
import {
  isKnuAuthEmail,
  normalizeAuthEmail,
} from '../../auth/domain/auth-email-identity.policy.js';
import type { AuthVerificationService } from '../../auth/verification/auth-verification.service.js';
import type { AuthSessionService } from '../../auth/sessions/auth-session.service.js';
import { toLoginSuccessResult } from '../../auth/mappers/auth-response.builder.js';
import { toAuthenticatedSessionUser } from '../../auth/mappers/auth-user-view.js';
import { authFailures } from '../../auth/errors/auth-failures.js';
import {
  acquireVerificationCodePurposeLock,
  consumeVerificationGrantOrThrow,
  SIGNUP_VERIFICATION_GRANT_UNAVAILABLE,
} from '../../auth/verification/grant/verification-grant-consumption.js';
import type { PrismaService } from '#platform/database/prisma.service.js';
import {
  isPrismaKnownRequestError,
  prismaErrorTargetIncludes,
} from '#platform/database/prisma-error.js';
import {
  createSignupLegalAcceptanceRecords,
  resolveSignupLegalAcceptances,
  SIGNUP_LEGAL_ACCEPTANCE_STALE,
} from '#compliance/legal/commands/record-legal-acceptance.command.js';
import {
  DisplayIdentityNicknamePolicyError,
  type DisplayIdentityNicknamePolicyService,
  type ParsedDisplayIdentityNickname,
} from '../../profiles/identity/display/display-identity-nickname-policy.service.js';
import type { AuthRequestContext } from '#platform/security/access/auth-request-context.js';
import type { SignupSubmissionAdmissionService } from './signup-submission-admission.service.js';
import type { AuthSecurityEventService } from '../../auth/security-events/auth-security-event.service.js';
import type { AuthCredentialMetricsService } from '../../auth/credentials/auth-credential-metrics.service.js';
import type { AuthPasswordPolicyService } from '../../auth/credentials/password-policy/auth-password-policy.service.js';
import type { AuthPasswordHasher } from '../../auth/application/auth-password-hasher.service.js';
import type { AuthRegistrationMetricsService } from './auth-registration-metrics.service.js';
import type { AccountRejoinService } from '../rejoin/account-rejoin.service.js';
import { appendAccountChangeEvent } from '../../accounts/events/account-change-event.writer.js';
import { isRegistrationBlocked } from '#compliance/retention/registration-blocks/registration-block.repository.js';

const SIGNUP_COLLEGE_UNAVAILABLE = 'AUTH_SIGNUP_COLLEGE_UNAVAILABLE';
const SIGNUP_EMAIL_BLOCKED = 'AUTH_SIGNUP_EMAIL_BLOCKED';

interface AuthSignupOwnerDeps {
  prisma: PrismaService;
  verificationService: Pick<
    AuthVerificationService,
    | 'resolveVerificationGrant'
    | 'matchesVerificationGrantSubject'
    | 'wasVerificationGrantIssuedFor'
    | 'isSignupAdmitted'
  >;
  sessionService: Pick<AuthSessionService, 'prepareSessionIssue' | 'appendPreparedSession'>;
  passwordPolicy: Pick<AuthPasswordPolicyService, 'evaluateNewPassword'>;
  passwordHasher: Pick<
    AuthPasswordHasher,
    'hashSignupPassword' | 'capacityUnavailableRetryAfterSeconds'
  >;
  nicknamePolicy: Pick<DisplayIdentityNicknamePolicyService, 'validate'>;
  submissionAdmission: Pick<SignupSubmissionAdmissionService, 'consume'>;
  securityEvents: Pick<AuthSecurityEventService, 'recordInTransaction'>;
  rejoin: Pick<AccountRejoinService, 'carryOverTx'>;
  credentialMetrics?: Pick<
    AuthCredentialMetricsService,
    'recordPasswordPolicyRejected' | 'recordSensitiveMutation'
  >;
  registrationMetrics?: Pick<
    AuthRegistrationMetricsService,
    'recordFinalAdmission' | 'recordPasswordHash'
  >;
}

export async function signup(
  deps: AuthSignupOwnerDeps,
  input: SignupRequest,
  verificationGrant: string | null = null,
  requestContext: AuthRequestContext = {},
): Promise<LoginResponse> {
  const emailNormalized = normalizeAuthEmail(input.email);
  if (!isKnuAuthEmail(emailNormalized)) {
    return authFailures.invalidKnuEmail();
  }
  // An address taken off the beta allowlist cannot finish sign-up with a code it already received.
  if (!deps.verificationService.isSignupAdmitted(emailNormalized)) {
    return authFailures.signupNotInvited();
  }
  if (!isCollegeAvailableForCampus(input.campus, input.collegeCode)) {
    return authFailures.signupCollegeUnavailable();
  }

  const resolvedGrant = await deps.verificationService.resolveVerificationGrant(
    verificationGrant,
    'SIGNUP',
  );
  if (
    !resolvedGrant ||
    !deps.verificationService.matchesVerificationGrantSubject(resolvedGrant, emailNormalized)
  ) {
    deps.registrationMetrics?.recordFinalAdmission('grant_required');
    if (
      !resolvedGrant &&
      (await isRegisteredOrBlockedWithUsedGrant(deps, verificationGrant, emailNormalized))
    ) {
      return authFailures.emailAlreadyRegistered();
    }
    return authFailures.signupVerificationRequired();
  }

  const retryAfterSeconds = await deps.submissionAdmission.consume(resolvedGrant.tokenHash);
  if (retryAfterSeconds) {
    return authFailures.signupSubmissionThrottled(retryAfterSeconds);
  }

  const passwordDecision = deps.passwordPolicy.evaluateNewPassword(input.password, {
    email: emailNormalized,
    nickname: input.nickname,
  });
  if (!passwordDecision.ok) {
    deps.credentialMetrics?.recordPasswordPolicyRejected('signup', passwordDecision.reason);
    return authFailures.passwordPolicyViolation(passwordDecision.message);
  }

  let parsedNickname: ParsedDisplayIdentityNickname;
  try {
    parsedNickname = await deps.nicknamePolicy.validate(input.nickname);
  } catch (error) {
    if (!(error instanceof DisplayIdentityNicknamePolicyError)) {
      throw error;
    }
    if (error.reason === 'ALREADY_TAKEN') {
      return authFailures.nicknameAlreadyTaken();
    }
    return authFailures.signupValidation(error.message, { nickname: error.message });
  }

  const hashStartedAt = performance.now();
  deps.registrationMetrics?.recordPasswordHash('started');
  let passwordHash: string;
  try {
    passwordHash = await deps.passwordHasher.hashSignupPassword(input.password);
    deps.registrationMetrics?.recordPasswordHash(
      'completed',
      (performance.now() - hashStartedAt) / 1_000,
    );
  } catch (error) {
    deps.registrationMetrics?.recordPasswordHash(
      'failed',
      (performance.now() - hashStartedAt) / 1_000,
    );
    deps.credentialMetrics?.recordSensitiveMutation('signup', 'failed');
    const retryAfterSeconds = deps.passwordHasher.capacityUnavailableRetryAfterSeconds(error);
    if (retryAfterSeconds !== null) {
      return authFailures.passwordHashCapacityUnavailable(retryAfterSeconds);
    }
    throw error;
  }
  const emailVerifiedAt = await deps.prisma.getDatabaseNow();
  const userId = randomUUID();
  const preparedSession = await deps.sessionService.prepareSessionIssue(
    userId,
    input.email.trim(),
    false,
    requestContext,
  );

  try {
    // Read Committed: when members are few, sign-ups of different people read the same index pages, and Serializable
    // cancels some of them, at times until their retries run out (#1707). What must hold is kept by the grant lock, the
    // unique email and nickname, and the order below.
    const user = await deps.prisma.runReadCommittedTransaction(async (tx) => {
      await acquireVerificationCodePurposeLock(tx, resolvedGrant.subjectKey, 'SIGNUP');
      await consumeVerificationGrantOrThrow(
        tx,
        {
          id: resolvedGrant.id,
          purpose: resolvedGrant.purpose,
          tokenHash: resolvedGrant.tokenHash,
        },
        emailVerifiedAt,
        SIGNUP_VERIFICATION_GRANT_UNAVAILABLE,
      );

      const college = await tx.collegeMaster.findFirst({
        where: {
          code: input.collegeCode,
          campusCode: input.campus,
          isActive: true,
        },
        select: { code: true },
      });
      if (!college) {
        throw new Error(SIGNUP_COLLEGE_UNAVAILABLE);
      }

      const legalAcceptances = await resolveSignupLegalAcceptances(
        tx,
        input.legalAcceptances,
        emailVerifiedAt,
      );
      // The account, its credential, profile basics and identities commit together with the account change
      // record (D-ADB2·D-ADB3).
      const createdUser = await tx.userAccount.create({
        data: {
          id: userId,
          email: input.email.trim(),
          emailNormalized,
          emailVerifiedAt,
          passwordCredential: {
            create: { passwordHash },
          },
          profileBasics: {
            create: { gender: input.gender, campus: input.campus },
          },
          displayIdentity: {
            create: {
              nickname: parsedNickname.value,
              nicknameNormalized: parsedNickname.normalized,
            },
          },
          academicIdentity: {
            create: {
              collegeCode: input.collegeCode,
              birthYear: input.birthYear,
            },
          },
        },
        select: {
          id: true,
          email: true,
          profileBasics: {
            select: { gender: true, campus: true },
          },
          displayIdentity: {
            select: {
              nickname: true,
            },
          },
          academicIdentity: {
            select: {
              collegeCode: true,
              birthYear: true,
            },
          },
        },
      });

      // After the account row, never before: the insert waits for a withdrawal of the same email that has not committed
      // yet, and only a later statement sees the block it leaves. A blocked email gets the answer of a registered one
      // (IE-R5).
      if (await isRegistrationBlocked(tx, { email: emailNormalized, now: emailVerifiedAt })) {
        throw new Error(SIGNUP_EMAIL_BLOCKED);
      }

      if (!createdUser.displayIdentity) {
        throw new Error('[AuthSignupOwner] user display identity row is required');
      }
      if (!createdUser.profileBasics) {
        throw new Error('[AuthSignupOwner] user profile basics row is required');
      }
      const displayIdentity = createdUser.displayIdentity;
      const { gender, campus } = createdUser.profileBasics;

      await appendAccountChangeEvent(tx, {
        userId: createdUser.id,
        type: 'ACCOUNT_CREATED',
        actorType: 'USER',
        actorUserId: createdUser.id,
      });
      // Always the same statements: nothing here may tell whether the email had an account (IE-R10).
      await deps.rejoin.carryOverTx(tx, {
        userId: createdUser.id,
        email: emailNormalized,
        now: emailVerifiedAt,
      });

      await createSignupLegalAcceptanceRecords(tx, createdUser.id, legalAcceptances);
      await deps.sessionService.appendPreparedSession(tx, preparedSession);
      await deps.securityEvents.recordInTransaction(tx, {
        type: 'ACCOUNT_SIGNUP_SUCCEEDED',
        severity: 'INFO',
        actorUserId: createdUser.id,
        targetUserId: createdUser.id,
        sessionId: preparedSession.result.sessionId,
        emailNormalized,
        requestIp: requestContext.requestIp,
        userAgent: requestContext.userAgent,
        metadata: { campus },
      });

      return {
        id: createdUser.id,
        email: createdUser.email,
        gender,
        campus,
        displayIdentity,
        academicIdentity: createdUser.academicIdentity,
      };
    });

    deps.credentialMetrics?.recordSensitiveMutation('signup', 'committed');
    return toLoginSuccessResult(
      preparedSession.result.accessToken,
      toAuthenticatedSessionUser({
        id: user.id,
        email: user.email,
        nickname: user.displayIdentity.nickname,
        gender: user.gender,
        campus: user.campus,
      }),
      {
        renewalToken: preparedSession.result.renewalToken,
        rememberMe: false,
      },
    );
  } catch (error) {
    if (isPrismaKnownRequestError(error, 'P2002')) {
      if (prismaErrorTargetIncludes(error, 'emailNormalized')) {
        return authFailures.emailAlreadyRegistered();
      }
      if (prismaErrorTargetIncludes(error, 'nicknameNormalized')) {
        deps.credentialMetrics?.recordSensitiveMutation('signup', 'stale');
        return authFailures.nicknameAlreadyTaken();
      }
    }
    if (error instanceof Error && error.message === SIGNUP_EMAIL_BLOCKED) {
      return authFailures.emailAlreadyRegistered();
    }
    if (error instanceof Error && error.message === SIGNUP_VERIFICATION_GRANT_UNAVAILABLE) {
      deps.credentialMetrics?.recordSensitiveMutation('signup', 'stale');
      // A simultaneous submission with the same grant consumed it first and created the account.
      if (await isRegisteredOrBlockedWithUsedGrant(deps, verificationGrant, emailNormalized)) {
        return authFailures.emailAlreadyRegistered();
      }
      return authFailures.signupVerificationRequired();
    }
    if (error instanceof Error && error.message === SIGNUP_LEGAL_ACCEPTANCE_STALE) {
      deps.credentialMetrics?.recordSensitiveMutation('signup', 'rejected');
      return authFailures.legalAcceptanceStale();
    }
    if (error instanceof Error && error.message === SIGNUP_COLLEGE_UNAVAILABLE) {
      deps.credentialMetrics?.recordSensitiveMutation('signup', 'rejected');
      return authFailures.signupCollegeUnavailable();
    }
    deps.credentialMetrics?.recordSensitiveMutation('signup', 'failed');
    throw error;
  }
}

// A resubmission after the signup finished in another tab carries a grant that the signup consumed or that a
// newer code superseded. Its holder proved control of the address, so an existing account for it is reported
// as registered rather than asking for verification again. An address that may not open a new account yet gets the same
// answer (incident-enforcement.md IE-R5).
async function isRegisteredOrBlockedWithUsedGrant(
  deps: Pick<AuthSignupOwnerDeps, 'prisma' | 'verificationService'>,
  verificationGrant: string | null,
  emailNormalized: string,
): Promise<boolean> {
  if (
    !(await deps.verificationService.wasVerificationGrantIssuedFor(
      verificationGrant,
      'SIGNUP',
      emailNormalized,
    ))
  ) {
    return false;
  }

  const user = await deps.prisma.userAccount.findUnique({
    where: { emailNormalized },
    select: { id: true },
  });
  if (user !== null) {
    return true;
  }
  const now = await deps.prisma.getDatabaseNow();
  return isRegistrationBlocked(deps.prisma, { email: emailNormalized, now });
}
