import { Injectable, Optional } from '@nestjs/common';
import type { Campus, Gender, UserAccountKind } from '@repo/database/enums';
import type {
  AuthenticatedSessionUser,
  ApiSessionRejectionReason,
  ApiSessionResponse,
} from '@repo/account-contract';
import { hasUserDisplayIdentity } from '../../identity/account-identity-invariant.js';
import { toAuthenticatedSessionResult } from '../mappers/auth-response.builder.js';
import { toAuthenticatedSessionUser } from '../mappers/auth-user-view.js';
import type { AuthRequestContext } from '#platform/security/access/auth-request-context.js';
import { SELF_SERVICE_AUTH_CAPABILITIES } from '#platform/security/access/auth-capability.js';
import type { ResolvedAuthActorContext } from '#platform/security/access/auth-actor-context.types.js';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../security-events/auth-security-event.service.js';
import { AUTH_SESSION_PREVIOUS_TOKEN_GRACE_MILLISECONDS } from './auth-session.policy.js';
import { parseOpaqueToken } from './opaque-token.js';
import { AuthSessionRepository } from './auth-session.repository.js';
import {
  isReconsentCheckDue,
  resolveSessionRejectionReason,
  resolveSessionStandingRejectionReason,
} from './session-lifecycle.policy.js';
import type { AuthenticatedSessionRecord } from './auth-session.repository.js';
import {
  resolveAccountRestriction,
  type AccountRestrictionState,
  type ResolvedAccountRestriction,
} from './account-restriction.policy.js';

interface AuthenticatedSessionRef {
  userId: string;
  sessionId: string;
  reconsentRequired: boolean;
  restriction: ResolvedAccountRestriction | null;
  renewalUnconfirmed: boolean;
  user: {
    id: string;
    email: string;
    kind: UserAccountKind;
    gender: Gender;
    campus: Campus;
    deletedAt: Date | null;
    displayIdentity: {
      userId: string;
      nickname: string;
    };
  };
}

type CurrentSessionResolution =
  | { authenticated: true; session: AuthenticatedSessionRef }
  | { authenticated: false; reason: ApiSessionRejectionReason };

const SESSION_REJECTION_REASON_MAP = {
  not_found: 'SESSION_NOT_FOUND',
  revoked: 'SESSION_REVOKED',
  missing_token_expiry: 'ACCESS_EXPIRED',
  access_expired: 'ACCESS_EXPIRED',
  session_expired: 'SESSION_EXPIRED',
  deleted_user: 'ACCOUNT_DELETED',
  account_identity_incomplete: 'ACCOUNT_IDENTITY_INCOMPLETE',
  // Only for a client that does not take a restricted session (AU-R164). The session row stays: it opens again once the
  // suspension ends, so that client reads it as signed out.
  account_restricted: 'SESSION_REVOKED',
} as const satisfies Record<string, ApiSessionRejectionReason>;

@Injectable()
export class CurrentSessionQuery {
  constructor(
    private readonly repository: AuthSessionRepository,
    @Optional() private readonly securityEvents?: AuthSecurityEventService,
  ) {}

  async getSession(
    token: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<ApiSessionResponse> {
    const resolution = await this.resolveAuthenticatedSession(token, requestContext);
    if (!resolution.authenticated) {
      return resolution;
    }

    return toAuthenticatedSessionResult(
      this.toSessionUserSummary(resolution.session),
      resolution.session.reconsentRequired,
      resolution.session.restriction,
    );
  }

  async resolveCurrentUserContext(
    token: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<ResolvedAuthActorContext | null> {
    const resolution = await this.resolveAuthenticatedSession(token, requestContext);
    if (!resolution.authenticated) {
      return null;
    }
    return toResolvedActorContext(resolution.session);
  }

  /**
   * Stores the first use of a renewed access token by the client it was made for (AU-R85). Asking who is signed in
   * (`getSession`) is no such use: the Web server asks it for the browser before the browser has the token.
   */
  async confirmRenewal(token: string | null): Promise<void> {
    const parsed = parseOpaqueToken(token);
    if (!parsed) return;
    const databaseNow = await this.repository.getDatabaseNow();
    await this.repository.confirmRenewal(
      parsed.sessionId,
      parsed.tokenHash,
      new Date(databaseNow.getTime() + AUTH_SESSION_PREVIOUS_TOKEN_GRACE_MILLISECONDS),
    );
  }

  /**
   * The actor of a session by its id, judged by the session rules of the HTTP guard (revoked, absolute expiry, deleted
   * account, reconsent gate) but without an access token. The realtime ticket consumption reads it on the instance that
   * opens the socket (realtime platform plan D-RT3). A rejected session returns null, and so does a suspended or banned
   * member, whose session the HTTP guard lets through to the routes marked for it (AU-R164). A member who owes reconsent
   * comes back with `reconsentRequired` and the caller refuses them.
   */
  async resolveSessionActorContext(sessionId: string): Promise<ResolvedAuthActorContext | null> {
    const session = await this.repository.findAuthenticatedSessionById(sessionId);
    const rejectedReason =
      resolveSessionStandingRejectionReason(session) ??
      ((await this.resolveRestriction(session)) ? 'account_restricted' : null);
    if (rejectedReason || !session) {
      return null;
    }
    const authenticated = await this.toAuthenticatedSessionRef(session, null);
    return authenticated ? toResolvedActorContext(authenticated) : null;
  }

  private toSessionUserSummary(session: AuthenticatedSessionRef): AuthenticatedSessionUser {
    return toAuthenticatedSessionUser({
      id: session.user.id,
      email: session.user.email,
      nickname: session.user.displayIdentity.nickname,
      gender: session.user.gender,
      campus: session.user.campus,
    });
  }

  private async resolveAuthenticatedSession(
    token: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<CurrentSessionResolution> {
    if (!token) {
      return { authenticated: false, reason: 'MISSING_TOKEN' };
    }

    const parsedAccessToken = parseOpaqueToken(token);
    if (!parsedAccessToken) {
      await this.recordOpaqueTransportRejected('access', 'malformed_or_legacy', requestContext);
      return { authenticated: false, reason: 'MALFORMED_TOKEN' };
    }

    const session = await this.repository.findAuthenticatedSessionByAccessTokenHash(
      parsedAccessToken.tokenHash,
    );

    const sessionRejectedReason = resolveSessionRejectionReason(session);
    const restriction = sessionRejectedReason ? null : await this.resolveRestriction(session);
    const rejectedReason =
      sessionRejectedReason ??
      (restriction && !requestContext.acceptsRestrictedSession ? 'account_restricted' : null);
    if (rejectedReason) {
      await this.recordOpaqueTransportRejected('access', rejectedReason, requestContext, {
        sessionId: parsedAccessToken.sessionId,
        targetUserId: session?.userId,
      });
      return {
        authenticated: false,
        reason: SESSION_REJECTION_REASON_MAP[rejectedReason],
      };
    }

    const authenticated = session
      ? await this.toAuthenticatedSessionRef(session, restriction)
      : null;
    if (!authenticated) {
      return { authenticated: false, reason: 'ACCOUNT_IDENTITY_INCOMPLETE' };
    }
    return { authenticated: true, session: authenticated };
  }

  private async toAuthenticatedSessionRef(
    session: AuthenticatedSessionRecord,
    restriction: ResolvedAccountRestriction | null,
  ): Promise<AuthenticatedSessionRef | null> {
    const displayIdentity = session.user.displayIdentity;
    const profileBasics = session.user.profileBasics;
    if (!hasUserDisplayIdentity(session.user) || !displayIdentity || !profileBasics) {
      return null;
    }

    // Sign-in and renewal stored the gate; it is read again only after an approved version that asks again took
    // effect, so the first request after that time already meets the gate (AU-R156). A restricted member is not asked
    // meanwhile, so the read waits for the first request after the restriction (AU-R164).
    const reconsentCheckDue = !restriction && isReconsentCheckDue(session.reconsentCheckAt);
    const reconsentRequired = reconsentCheckDue
      ? (await this.repository.refreshReconsentGate(session.id, session.userId)).reconsentRequired
      : session.reconsentRequired;

    return {
      userId: session.userId,
      sessionId: session.id,
      reconsentRequired,
      restriction,
      renewalUnconfirmed: Boolean(session.renewalSeed),
      user: {
        id: session.user.id,
        email: session.user.email,
        kind: session.user.kind,
        gender: profileBasics.gender,
        campus: profileBasics.campus,
        deletedAt: session.user.deletedAt,
        displayIdentity,
      },
    };
  }

  /**
   * The restriction in force on the session's account by the database clock, the same judgment as sign-in (D-AST14).
   * Only an account that is not active reads the clock.
   */
  private async resolveRestriction(
    session: { user: AccountRestrictionState } | null,
  ): Promise<ResolvedAccountRestriction | null> {
    if (!session || session.user.status === 'ACTIVE') {
      return null;
    }
    return resolveAccountRestriction(session.user, await this.repository.getDatabaseNow());
  }

  private async recordOpaqueTransportRejected(
    tokenKind: 'access' | 'renewal',
    reason: string,
    requestContext: AuthRequestContext,
    context: { sessionId?: string; targetUserId?: string } = {},
  ) {
    await recordAuthSecurityEventSafely(this.securityEvents, {
      type: 'OPAQUE_TRANSPORT_REJECTED',
      severity: 'WARNING',
      targetUserId: context.targetUserId,
      sessionId: context.sessionId,
      requestIp: requestContext.requestIp,
      userAgent: requestContext.userAgent,
      metadata: {
        tokenKind,
        reason,
      },
    });
  }
}

function toResolvedActorContext(session: AuthenticatedSessionRef): ResolvedAuthActorContext {
  return {
    id: session.user.id,
    sessionId: session.sessionId,
    gender: session.user.gender,
    campus: session.user.campus,
    accountKind: session.user.kind,
    actorType: 'USER',
    actorId: session.user.id,
    capabilities: SELF_SERVICE_AUTH_CAPABILITIES,
    reconsentRequired: session.reconsentRequired,
    ...(session.restriction ? { restriction: session.restriction.status } : {}),
    ...(session.renewalUnconfirmed ? { renewalUnconfirmed: true as const } : {}),
  };
}
