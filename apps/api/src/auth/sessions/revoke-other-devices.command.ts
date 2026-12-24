import { Injectable, Optional } from '@nestjs/common';
import type { AuthSessionRevokeOthersResponse } from '@repo/account-contract';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../security-events/auth-security-event.service.js';
import { AuthSessionRepository } from './auth-session.repository.js';

/**
 * Ends every other device of the member at once (AU-R155). The requesting session stays signed in; with no other
 * device the request still succeeds with zero, and the security event records the count either way.
 */
@Injectable()
export class RevokeOtherDevicesCommand {
  constructor(
    private readonly repository: AuthSessionRepository,
    @Optional() private readonly securityEvents?: AuthSecurityEventService,
  ) {}

  async execute(
    actor: { id: string; sessionId: string },
    requestContext: AuthRequestContext = {},
  ): Promise<AuthSessionRevokeOthersResponse> {
    const databaseNow = await this.repository.getDatabaseNow();
    const revoked = await this.repository.revokeOtherActiveSessionsOfUser(
      actor.id,
      actor.sessionId,
      databaseNow,
    );

    await recordAuthSecurityEventSafely(this.securityEvents, {
      type: 'SESSION_REVOKED',
      severity: 'INFO',
      actorUserId: actor.id,
      targetUserId: actor.id,
      requestIp: requestContext.requestIp,
      userAgent: requestContext.userAgent,
      metadata: { reason: 'other_devices', revokedCount: revoked.count },
    });
    return { success: true, revokedCount: revoked.count };
  }
}
