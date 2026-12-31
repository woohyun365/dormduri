import { Inject, Injectable, Optional } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { RenewSessionResponse } from '@repo/account-contract';
import authConfig from '../config/auth.config.js';
import {
  AUTH_ACCESS_TOKEN_TTL_SECONDS,
  AUTH_SESSION_PREVIOUS_TOKEN_GRACE_MILLISECONDS,
  AUTH_SESSION_RENEWAL_STALE_RETRY_AFTER_MILLISECONDS,
} from './auth-session.policy.js';
import type { AuthRequestContext } from '#platform/security/access/auth-request-context.js';
import { authFailures } from '../errors/auth-failures.js';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../security-events/auth-security-event.service.js';
import { AUTH_SECURITY_EVENT_METRICS } from '../security-events/auth-security-event.types.js';
import { parseOpaqueToken } from './opaque-token.js';
import {
  createRenewalSeed,
  deriveRenewedTokens,
  findUnusedRenewedTokens,
} from './renewed-tokens.js';
import { AuthSessionRepository } from './auth-session.repository.js';
import { AuthSessionMetricsService } from './auth-session-metrics.service.js';
import { classifyRenewalToken, resolveRenewalRejectionReason } from './session-lifecycle.policy.js';
import { evaluateSessionReconsent } from './session-reconsent.js';

@Injectable()
export class RenewSessionCommand {
  constructor(
    private readonly repository: AuthSessionRepository,
    @Inject(authConfig.KEY)
    private readonly authSettings: ConfigType<typeof authConfig>,
    @Optional() private readonly securityEvents?: AuthSecurityEventService,
    @Optional() private readonly sessionMetrics?: AuthSessionMetricsService,
  ) {}

  async execute(
    renewalToken: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<RenewSessionResponse> {
    const parsedRenewalToken = parseOpaqueToken(renewalToken);
    if (!renewalToken || !parsedRenewalToken) {
      this.sessionMetrics?.recordRenewal('required');
      await this.recordOpaqueTransportRejected('renewal', 'malformed_or_legacy', requestContext);
      return authFailures.sessionRenewalRequired();
    }

    const databaseNow = await this.repository.getDatabaseNow();
    const renewalSeed = createRenewalSeed();
    const nextTokens = deriveRenewedTokens(parsedRenewalToken.sessionId, renewalToken, renewalSeed);
    const nextAccessTokenExpiresAt = new Date(
      databaseNow.getTime() + AUTH_ACCESS_TOKEN_TTL_SECONDS * 1000,
    );
    const previousRefreshTokenValidUntil = new Date(
      databaseNow.getTime() + AUTH_SESSION_PREVIOUS_TOKEN_GRACE_MILLISECONDS,
    );

    const renewalAttempt = await this.repository.runSerializableTransaction(async (tx) => {
      const session = await this.repository.findRenewalSessionById(
        tx,
        parsedRenewalToken.sessionId,
      );
      const rejectedReason = resolveRenewalRejectionReason(session, databaseNow);
      // A restricted account keeps its session row (D-AST14), so its renewal token is still classified: reuse of an
      // old token revokes the family as for any account (AU-R45).
      if (rejectedReason && rejectedReason !== 'account_restricted') {
        return null;
      }

      const currentRefreshTokenHash = session?.refreshTokenHash;
      if (!session || !currentRefreshTokenHash) {
        return null;
      }

      const tokenClassification = classifyRenewalToken(
        session,
        parsedRenewalToken.tokenHash,
        databaseNow,
        this.authSettings.renewalPreviousTokenGraceEnabled,
      );

      // The renewal that replaced this token answered with tokens nobody has used yet, so the client may not have got
      // them: the same ones are its answer again (AU-R45).
      const unusedTokens = this.authSettings.renewalPreviousTokenGraceEnabled
        ? findUnusedRenewedTokens(session, {
            token: renewalToken,
            tokenHash: parsedRenewalToken.tokenHash,
          })
        : null;

      if (tokenClassification === 'unknown' && !unusedTokens) {
        await this.repository.revokeSessionById(tx, session, databaseNow);
        return { kind: 'reused' as const, userId: session.userId };
      }

      // The current or the previous token of a restricted account renews only for a client that takes a restricted
      // session (AU-R164); any other client is refused and the row stays (D-AST14).
      if (rejectedReason && !requestContext.acceptsRestrictedSession) {
        return null;
      }

      if (unusedTokens) {
        // Asked again at once, as by several tabs, the row already says all of this.
        const answeredJustNow =
          session.previousRefreshTokenValidUntil !== null &&
          session.previousRefreshTokenValidUntil > databaseNow;
        if (!answeredJustNow) {
          const reconsentGate = await evaluateSessionReconsent(tx, session.userId, databaseNow);
          const extension = await this.repository.extendUnusedRenewal(tx, {
            ...reconsentGate,
            sessionId: session.id,
            userId: session.userId,
            refreshTokenHash: currentRefreshTokenHash,
            accessTokenExpiresAt: nextAccessTokenExpiresAt,
            previousRefreshTokenValidUntil,
            databaseNow,
          });
          if (extension.count !== 1) {
            return null;
          }
        }
        return {
          kind: 'recovered' as const,
          userId: session.userId,
          rememberMe: session.rememberMe,
          tokens: unusedTokens,
        };
      }

      if (tokenClassification === 'previous') {
        return { kind: 'stale' as const };
      }

      // Renewal reads the gate again, so a version that took effect since sign-in applies now (AU-R156).
      const reconsentGate = await evaluateSessionReconsent(tx, session.userId, databaseNow);
      const rotation = await this.repository.rotateRenewalToken(tx, {
        ...reconsentGate,
        sessionId: session.id,
        userId: session.userId,
        currentRefreshTokenHash,
        nextRenewalTokenHash: nextTokens.renewalTokenHash,
        nextAccessTokenHash: nextTokens.accessTokenHash,
        nextAccessTokenExpiresAt,
        renewalSeed,
        previousRefreshTokenValidUntil,
        rememberMe: session.rememberMe,
        databaseNow,
      });

      if (rotation.count !== 1) {
        return null;
      }

      return {
        kind: 'renewed' as const,
        userId: session.userId,
        rememberMe: session.rememberMe,
        tokens: nextTokens,
      };
    });

    if (!renewalAttempt) {
      this.sessionMetrics?.recordRenewal('required');
      return authFailures.sessionRenewalRequired();
    }

    if (renewalAttempt.kind === 'reused') {
      this.sessionMetrics?.recordRenewal('reused');
      await recordAuthSecurityEventSafely(this.securityEvents, {
        type: 'SESSION_TOKEN_REUSE_DETECTED',
        severity: 'WARNING',
        targetUserId: renewalAttempt.userId,
        sessionId: parsedRenewalToken.sessionId,
        requestIp: requestContext.requestIp,
        userAgent: requestContext.userAgent,
        metadata: {
          metricName: AUTH_SECURITY_EVENT_METRICS.tokenReuse,
          tokenKind: 'renewal',
        },
      });
      return authFailures.sessionRenewalReused();
    }

    if (renewalAttempt.kind === 'stale') {
      this.sessionMetrics?.recordRenewal('stale');
      return authFailures.sessionRenewalStale(AUTH_SESSION_RENEWAL_STALE_RETRY_AFTER_MILLISECONDS);
    }

    this.sessionMetrics?.recordRenewal(renewalAttempt.kind);
    await recordAuthSecurityEventSafely(this.securityEvents, {
      type: 'SESSION_REFRESH_SUCCESS',
      severity: 'INFO',
      targetUserId: renewalAttempt.userId,
      sessionId: parsedRenewalToken.sessionId,
      requestIp: requestContext.requestIp,
      userAgent: requestContext.userAgent,
      metadata: {
        rememberMe: renewalAttempt.rememberMe,
      },
    });

    return {
      success: true,
      accessToken: renewalAttempt.tokens.accessToken,
      renewalToken: renewalAttempt.tokens.renewalToken,
      rememberMe: renewalAttempt.rememberMe,
    };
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
