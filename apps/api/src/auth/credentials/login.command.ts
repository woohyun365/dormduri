import type { LoginResponse } from '@repo/account-contract';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import type { AuthLoginAttemptService } from '../login-attempts/account-lock/auth-login-attempt.service.js';
import type { AuthLoginMetricsService } from '../login-attempts/auth-login-metrics.service.js';
import type { AuthJourneyMetricsService } from '../observability/auth-journey-metrics.service.js';
import type { AuthSessionService } from '../sessions/auth-session.service.js';
import { toLoginSuccessResult } from '../mappers/auth-response.builder.js';
import { toAuthenticatedSessionUser } from '../mappers/auth-user-view.js';
import { normalizeAuthEmail } from '../domain/auth-email-identity.policy.js';
import type { AuthPasswordHashPolicy } from './password-hashing/auth-password-hash.adapter.js';
import { hasUserDisplayIdentity } from '../../identity/account-identity-invariant.js';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../security-events/auth-security-event.service.js';
import {
  hasAuthRequestContext,
  type AuthRequestContext,
} from '../../platform/security/access/auth-request-context.js';
import { parseLoginPasswordInput } from '@repo/account-contract';
import { isPasswordHashCapacityUnavailableError } from './password-hashing/password-hash-admission.service.js';
import { authFailures } from '../errors/auth-failures.js';
import { AUTH_SECURITY_EVENT_METRICS } from '../security-events/auth-security-event.types.js';
import { resolveAccountRestriction } from '../sessions/account-restriction.policy.js';

interface AuthLoginOwnerDeps {
  prisma: PrismaService;
  loginAttemptService: Pick<
    AuthLoginAttemptService,
    'getActiveLock' | 'recordLoginFailure' | 'clearFailures'
  >;
  loginMetrics: Pick<AuthLoginMetricsService, 'recordAttempt'>;
  passwordHashPolicy: Pick<
    AuthPasswordHashPolicy,
    'verifyLoginPassword' | 'verifyUnavailableLogin'
  >;
  sessionService: Pick<AuthSessionService, 'issueAuthResult'>;
  securityEvents?: AuthSecurityEventService;
  /** The product journey counter (D-PO7); optional like `securityEvents`, so a command built without it works. */
  journeyMetrics?: Pick<AuthJourneyMetricsService, 'recordLoginResult'>;
}

export async function login(
  deps: AuthLoginOwnerDeps,
  email: string,
  password: string,
  rememberMe: boolean,
  requestContext: AuthRequestContext = {},
): Promise<LoginResponse> {
  const emailNormalized = normalizeAuthEmail(email);
  const activeLock = await (hasAuthRequestContext(requestContext)
    ? deps.loginAttemptService.getActiveLock(emailNormalized, requestContext)
    : deps.loginAttemptService.getActiveLock(emailNormalized));
  if (activeLock) {
    deps.loginMetrics.recordAttempt('locked');
    deps.journeyMetrics?.recordLoginResult('failure', null);
    return activeLock;
  }

  if (!parseLoginPasswordInput(password).ok) {
    const failure = hasAuthRequestContext(requestContext)
      ? deps.loginAttemptService.recordLoginFailure(emailNormalized, requestContext)
      : deps.loginAttemptService.recordLoginFailure(emailNormalized);
    const result = await failure;
    deps.loginMetrics.recordAttempt(result.code === 'AUTH_LOGIN_LOCKED' ? 'locked' : 'invalid');
    deps.journeyMetrics?.recordLoginResult('failure', null);
    return result;
  }

  const user = await deps.prisma.userAccount.findUnique({
    where: { emailNormalized },
    select: {
      id: true,
      email: true,
      deletedAt: true,
      kind: true,
      status: true,
      suspendedUntil: true,
      passwordCredential: {
        select: { passwordHash: true },
      },
      profileBasics: {
        select: { gender: true, campus: true },
      },
      displayIdentity: {
        select: {
          nickname: true,
        },
      },
    },
  });

  // A withdrawn account has no credential row (deletion removes it), so it reads like an unknown email (AU-R40).
  const credential = user?.passwordCredential;
  const profileBasics = user?.profileBasics;
  if (!user || user.deletedAt || !credential || !profileBasics || !hasUserDisplayIdentity(user)) {
    try {
      await deps.passwordHashPolicy.verifyUnavailableLogin(password);
    } catch (error) {
      if (isPasswordHashCapacityUnavailableError(error)) {
        return authFailures.passwordHashCapacityUnavailable(error.retryAfterSeconds);
      }
      throw error;
    }
    const failure = hasAuthRequestContext(requestContext)
      ? deps.loginAttemptService.recordLoginFailure(emailNormalized, requestContext)
      : deps.loginAttemptService.recordLoginFailure(emailNormalized);
    const result = await failure;
    deps.loginMetrics.recordAttempt(result.code === 'AUTH_LOGIN_LOCKED' ? 'locked' : 'invalid');
    // A row that exists but cannot sign in still has a kind, so a synthetic one stays out of the counter.
    deps.journeyMetrics?.recordLoginResult('failure', user?.kind ?? null);
    return result;
  }

  let passwordMatches: boolean;
  try {
    passwordMatches = await deps.passwordHashPolicy.verifyLoginPassword(
      credential.passwordHash,
      password,
    );
  } catch (error) {
    if (isPasswordHashCapacityUnavailableError(error)) {
      return authFailures.passwordHashCapacityUnavailable(error.retryAfterSeconds);
    }
    throw error;
  }
  if (!passwordMatches) {
    const failure = hasAuthRequestContext(requestContext)
      ? deps.loginAttemptService.recordLoginFailure(emailNormalized, requestContext)
      : deps.loginAttemptService.recordLoginFailure(emailNormalized);
    const result = await failure;
    deps.loginMetrics.recordAttempt(result.code === 'AUTH_LOGIN_LOCKED' ? 'locked' : 'invalid');
    deps.journeyMetrics?.recordLoginResult('failure', user.kind);
    return result;
  }

  await deps.loginAttemptService.clearFailures(emailNormalized);

  // Only the right password learns of the restriction; a wrong one was answered above like any account (D-AST14).
  // An active account is never restricted, so only the others read the database clock.
  const restriction =
    user.status === 'ACTIVE'
      ? null
      : resolveAccountRestriction(user, await deps.prisma.getDatabaseNow());
  // A client that does not take a restricted session is refused here and no session starts (AU-R164).
  if (restriction && !requestContext.acceptsRestrictedSession) {
    await recordAuthSecurityEventSafely(deps.securityEvents, {
      type: 'LOGIN_FAILURE',
      severity: 'WARNING',
      actorUserId: user.id,
      targetUserId: user.id,
      emailNormalized,
      requestIp: requestContext.requestIp,
      userAgent: requestContext.userAgent,
      metadata: {
        metricName: AUTH_SECURITY_EVENT_METRICS.loginFailure,
        reason: 'account_restricted',
        accountStatus: restriction.status,
      },
    });
    deps.loginMetrics.recordAttempt('restricted');
    deps.journeyMetrics?.recordLoginResult('failure', user.kind);
    return authFailures.accountRestricted(restriction);
  }

  const authResult = await deps.sessionService.issueAuthResult(
    user.id,
    user.email,
    rememberMe,
    requestContext,
  );
  await recordAuthSecurityEventSafely(deps.securityEvents, {
    type: 'LOGIN_SUCCESS',
    severity: 'INFO',
    actorUserId: user.id,
    targetUserId: user.id,
    sessionId: authResult.sessionId,
    emailNormalized,
    requestIp: requestContext.requestIp,
    userAgent: requestContext.userAgent,
    metadata: {
      rememberMe,
      ...(restriction ? { accountStatus: restriction.status } : {}),
    },
  });
  deps.loginMetrics.recordAttempt(restriction ? 'restricted' : 'success');
  deps.journeyMetrics?.recordLoginResult('success', user.kind);

  return toLoginSuccessResult(
    authResult.accessToken,
    toAuthenticatedSessionUser({
      id: user.id,
      email: user.email,
      nickname: user.displayIdentity.nickname,
      gender: profileBasics.gender,
      campus: profileBasics.campus,
    }),
    {
      renewalToken: authResult.renewalToken,
      rememberMe,
      reconsentRequired: authResult.reconsentRequired,
      restriction,
    },
  );
}
