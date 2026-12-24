import { Injectable, Optional } from '@nestjs/common';
import type { GenericErrorResponse } from '@repo/account-contract';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../security-events/auth-security-event.service.js';
import { parseOpaqueToken, safeCompareTokenHash } from './opaque-token.js';
import { AuthSessionRepository } from './auth-session.repository.js';
import { RevokeSessionsCommand } from './revoke-sessions.command.js';

@Injectable()
export class LogoutSessionCommand {
  constructor(
    private readonly repository: AuthSessionRepository,
    private readonly revokeSessionsCommand: RevokeSessionsCommand,
    @Optional() private readonly securityEvents?: AuthSecurityEventService,
  ) {}

  async execute(
    token: string | null,
    renewalToken: string | null = null,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    const userIdBySessionId = new Map<string, string>();

    const parsedRenewalToken = parseOpaqueToken(renewalToken);
    if (parsedRenewalToken) {
      const session = await this.repository.findLogoutSessionByRenewalId(
        parsedRenewalToken.sessionId,
      );
      // A renewal that finished just before this logout has replaced the token it carries, and the member may still get
      // the new one. The replaced token proves the session too, whatever its renewal grace: it can only end it (AU-R106).
      const ownHashes = [session?.refreshTokenHash, session?.previousRefreshTokenHash];
      if (
        session &&
        ownHashes.some((hash) => hash && safeCompareTokenHash(hash, parsedRenewalToken.tokenHash))
      ) {
        userIdBySessionId.set(session.id, session.userId);
      }
    }

    const parsedAccessToken = parseOpaqueToken(token);
    if (parsedAccessToken) {
      const session = await this.repository.findLogoutSessionByAccessTokenHash(
        parsedAccessToken.tokenHash,
      );
      if (session) {
        userIdBySessionId.set(session.id, session.userId);
      }
    }

    if (userIdBySessionId.size > 0) {
      const revokedAt = await this.repository.getDatabaseNow();
      const sessionIds = [...userIdBySessionId.keys()];
      const userIds = [...new Set(userIdBySessionId.values())];
      const revokeResult = await this.revokeSessionsCommand.revokeSessionIds(
        sessionIds,
        userIds,
        revokedAt,
      );
      await recordAuthSecurityEventSafely(this.securityEvents, {
        type: 'SESSION_REVOKED',
        severity: 'INFO',
        targetUserId: userIds.length === 1 ? userIds[0] : undefined,
        sessionId: sessionIds.length === 1 ? sessionIds[0] : undefined,
        requestIp: requestContext.requestIp,
        userAgent: requestContext.userAgent,
        metadata: {
          reason: 'logout',
          revokedCount: revokeResult.count,
        },
      });
    }

    return { success: true };
  }
}
