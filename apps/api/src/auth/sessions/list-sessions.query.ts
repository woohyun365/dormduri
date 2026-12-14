import { Injectable } from '@nestjs/common';
import type { AuthSessionListResponse } from '@repo/account-contract';
import { AuthSessionRepository } from './auth-session.repository.js';

/** The device list: the member's active sessions with the requesting one marked current (AU-R155). */
@Injectable()
export class ListSessionsQuery {
  constructor(private readonly repository: AuthSessionRepository) {}

  async execute(actor: { id: string; sessionId: string }): Promise<AuthSessionListResponse> {
    const databaseNow = await this.repository.getDatabaseNow();
    const sessions = await this.repository.listActiveSessions(actor.id, databaseNow);
    return {
      sessions: sessions.map((session) => ({
        id: session.id,
        clientKind: session.clientKind,
        deviceName: session.deviceName,
        createdAt: session.createdAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
        current: session.id === actor.sessionId,
      })),
    };
  }
}
