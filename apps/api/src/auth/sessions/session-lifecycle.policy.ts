import { hasUserDisplayIdentity } from '../../identity/account-identity-invariant.js';
import { safeCompareTokenHash } from './opaque-token.js';
import {
  resolveAccountRestriction,
  type AccountRestrictionState,
} from './account-restriction.policy.js';

export interface SessionUserIdentityProjection {
  deletedAt: Date | null;
  displayIdentity: object | null;
}

export interface AuthenticatedSessionPolicyProjection {
  sessionTokenExpiresAt?: Date | null;
  expiresAt: Date;
  revokedAt: Date | null;
  user: SessionUserIdentityProjection;
}

export interface RenewalSessionPolicyProjection {
  rememberMe: boolean;
  refreshTokenHash: string | null;
  previousRefreshTokenHash: string | null;
  previousRefreshTokenValidUntil: Date | null;
  expiresAt: Date;
  revokedAt: Date | null;
  user: SessionUserIdentityProjection & AccountRestrictionState;
}

export function resolveSessionRejectionReason(
  session: AuthenticatedSessionPolicyProjection | null,
  now: Date = new Date(),
) {
  if (!session) {
    return 'not_found';
  }
  if (session.revokedAt) {
    return 'revoked';
  }
  if (!session.sessionTokenExpiresAt) {
    return 'missing_token_expiry';
  }
  if (session.sessionTokenExpiresAt <= now) {
    return 'access_expired';
  }
  return resolveSessionStandingRejectionReason(session, now);
}

/**
 * The session's own standing without its access token: revoked, past its absolute expiry, a deleted account or an
 * incomplete identity. A realtime ticket carries the session, not the access token, so its consumption reads only this
 * (realtime platform plan D-RT3); the access token may expire while the ticket is still valid.
 */
export function resolveSessionStandingRejectionReason(
  session: Omit<AuthenticatedSessionPolicyProjection, 'sessionTokenExpiresAt'> | null,
  now: Date = new Date(),
) {
  if (!session) {
    return 'not_found';
  }
  if (session.revokedAt) {
    return 'revoked';
  }
  if (session.expiresAt <= now) {
    return 'session_expired';
  }
  if (session.user.deletedAt) {
    return 'deleted_user';
  }
  if (!hasUserDisplayIdentity(session.user)) {
    return 'account_identity_incomplete';
  }

  return null;
}

export function resolveRenewalRejectionReason(
  session: RenewalSessionPolicyProjection | null,
  now: Date,
) {
  if (!session) {
    return 'not_found';
  }
  if (!session.refreshTokenHash) {
    return 'missing_renewal_token';
  }
  if (session.revokedAt) {
    return 'revoked';
  }
  if (session.expiresAt <= now) {
    return 'session_expired';
  }
  if (session.user.deletedAt) {
    return 'deleted_user';
  }
  if (!hasUserDisplayIdentity(session.user)) {
    return 'account_identity_incomplete';
  }
  // The same restriction judgment as sign-in and the session check, on the database clock (D-AST14). The session row
  // is kept, so renewal works again once a suspension ends.
  if (resolveAccountRestriction(session.user, now)) {
    return 'account_restricted';
  }

  return null;
}

/** The guard reads the reconsent gate again once the stored check time has passed (AU-R156). */
export function isReconsentCheckDue(
  reconsentCheckAt: Date | null,
  now: Date = new Date(),
): boolean {
  return reconsentCheckAt !== null && reconsentCheckAt <= now;
}

export type RenewalTokenClassification = 'current' | 'previous' | 'unknown';

export function classifyRenewalToken(
  session: Pick<
    RenewalSessionPolicyProjection,
    'refreshTokenHash' | 'previousRefreshTokenHash' | 'previousRefreshTokenValidUntil'
  >,
  presentedTokenHash: string,
  databaseNow: Date,
  previousTokenGraceEnabled: boolean,
): RenewalTokenClassification {
  if (
    session.refreshTokenHash &&
    safeCompareTokenHash(session.refreshTokenHash, presentedTokenHash)
  ) {
    return 'current';
  }

  if (
    previousTokenGraceEnabled &&
    session.previousRefreshTokenHash &&
    session.previousRefreshTokenValidUntil &&
    session.previousRefreshTokenValidUntil > databaseNow &&
    safeCompareTokenHash(session.previousRefreshTokenHash, presentedTokenHash)
  ) {
    return 'previous';
  }

  return 'unknown';
}
