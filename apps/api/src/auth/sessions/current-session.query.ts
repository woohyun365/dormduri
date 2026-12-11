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
import type { AuthRequestContext } from '../domain/auth-request-context.js';
import { SELF_SERVICE_AUTH_CAPABILITIES } from '../access/auth-capability.js';
import type { ResolvedAuthActorContext } from '../application/auth-actor-context.types.js';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../security-events/auth-security-event.service.js';
import { parseOpaqueToken } from './opaque-token.js';
import { AuthSessionRepository } from './auth-session.repository.js';
import { isReconsentCheckDue, resolveSessionRejectionReason } from './session-lifecycle.policy.js';
import {
  resolveAccountRestriction,
  type AccountRestrictionState,
} from './account-restriction.policy.js';

interface AuthenticatedSessionRef {
  userId: string;
  sessionId: string;
  reconsentRequired: boolean;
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
  // The session row stays (B-PR5-Q6): it opens again once the suspension ends, so the client reads it as signed out.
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
    const session = resolution.session;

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
    };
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

    const rejectedReason =
      resolveSessionRejectionReason(session) ??
      (await this.resolveAccountRestrictionReason(session));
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

    const displayIdentity = session?.user.displayIdentity;
    const profileBasics = session?.user.profileBasics;
    if (!session || !hasUserDisplayIdentity(session.user) || !displayIdentity || !profileBasics) {
      return { authenticated: false, reason: 'ACCOUNT_IDENTITY_INCOMPLETE' };
    }

    // Sign-in and renewal stored the gate; it is read again only after an approved version that asks again took
    // effect, so the first request after that time already meets the gate (AU-R156).
    const reconsentRequired = isReconsentCheckDue(session.reconsentCheckAt)
      ? (await this.repository.refreshReconsentGate(session.id, session.userId)).reconsentRequired
      : session.reconsentRequired;

    return {
      authenticated: true,
      session: {
        userId: session.userId,
        sessionId: session.id,
        reconsentRequired,
        user: {
          id: session.user.id,
          email: session.user.email,
          kind: session.user.kind,
          gender: profileBasics.gender,
          campus: profileBasics.campus,
          deletedAt: session.user.deletedAt,
          displayIdentity,
        },
      },
    };
  }

  /**
   * A suspended or banned account's sessions are refused while the restriction lasts by the database clock, the same
   * judgment as sign-in (D-AST14). Only an account that is not active reads the clock.
   */
  private async resolveAccountRestrictionReason(
    session: { user: AccountRestrictionState } | null,
  ): Promise<'account_restricted' | null> {
    if (!session || session.user.status === 'ACTIVE') {
      return null;
    }
    const restriction = resolveAccountRestriction(
      session.user,
      await this.repository.getDatabaseNow(),
    );
    return restriction ? 'account_restricted' : null;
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
