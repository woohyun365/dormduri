import { Injectable, Optional } from '@nestjs/common';
import {
  AuthSecurityEventService,
  recordAuthSecurityEventSafely,
} from '../security-events/auth-security-event.service.js';
import { AuthSessionRepository } from './auth-session.repository.js';

/**
 * Ends every session of one member and changes nothing else about the account (AU-R155). This is the user API
 * command that the back office user operations call for a member who reports a taken-over account; the operator
 * action, its audit and the account change history belong to the back office.
 */
@Injectable()
export class RevokeUserSessionsCommand {
  constructor(
    private readonly repository: AuthSessionRepository,
    @Optional() private readonly securityEvents?: AuthSecurityEventService,
  ) {}

  async execute(userId: string): Promise<{ revokedCount: number }> {
    const revokedAt = await this.repository.getDatabaseNow();
    const revoked = await this.repository.revokeAllSessionsOfUser(userId, revokedAt);
    await recordAuthSecurityEventSafely(this.securityEvents, {
      type: 'SESSION_REVOKE_ALL',
      severity: 'WARNING',
      targetUserId: userId,
      metadata: { reason: 'revoke_all', revokedCount: revoked.count },
    });
    return { revokedCount: revoked.count };
  }
}
