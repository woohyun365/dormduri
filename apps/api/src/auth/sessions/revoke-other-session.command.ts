import { Injectable, Optional } from '@nestjs/common';
import type { GenericErrorResponse } from '@repo/account-contract';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import { authErrors } from '../errors/auth.errors.js';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../security-events/auth-security-event.service.js';
import { AuthSessionRepository } from './auth-session.repository.js';

/**
 * Ends another device from the device list (AU-R155). Only the member's own active session can be ended; the
 * requesting session ends by logout instead, so the client keeps one way to clear its own tokens.
 */
@Injectable()
export class RevokeOtherSessionCommand {
  constructor(
    private readonly repository: AuthSessionRepository,
    @Optional() private readonly securityEvents?: AuthSecurityEventService,
  ) {}

  async execute(
    actor: { id: string; sessionId: string },
    targetSessionId: string,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    if (targetSessionId === actor.sessionId) {
      throw authErrors.sessionIsCurrent();
    }

    const databaseNow = await this.repository.getDatabaseNow();
    const revoked = await this.repository.revokeActiveSessionOfUser(
      actor.id,
      targetSessionId,
      databaseNow,
    );
    if (revoked.count !== 1) {
      throw authErrors.sessionNotFound();
    }

    await recordAuthSecurityEventSafely(this.securityEvents, {
      type: 'SESSION_REVOKED',
      severity: 'INFO',
      actorUserId: actor.id,
      targetUserId: actor.id,
      sessionId: targetSessionId,
      requestIp: requestContext.requestIp,
      userAgent: requestContext.userAgent,
      metadata: { reason: 'device_list', revokedCount: revoked.count },
    });
    return { success: true };
  }
}
