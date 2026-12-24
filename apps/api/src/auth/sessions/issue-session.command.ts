import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  AUTH_ACCESS_TOKEN_TTL_SECONDS,
  AUTH_SESSION_REMEMBER_ME_TTL_SECONDS,
  AUTH_SESSION_TTL_SECONDS,
} from './auth-session.policy.js';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import { createOpaqueToken, hashOpaqueToken } from './opaque-token.js';
import { resolveSessionDevice } from './session-device.policy.js';
import {
  AuthSessionRepository,
  type AuthSessionCreateInput,
  type AuthSessionIssueClient,
} from './auth-session.repository.js';
import { evaluateSessionReconsent, type SessionReconsentGate } from './session-reconsent.js';

export interface AuthSessionTokens {
  accessToken: string;
  sessionId: string;
  renewalToken: string;
}

export interface AuthSessionIssueResult extends AuthSessionTokens {
  /** The member owes reconsent and the session starts behind the gate (AU-R156). */
  reconsentRequired: boolean;
}

export interface PreparedSessionIssue {
  persistence: AuthSessionCreateInput;
  result: AuthSessionTokens;
}

@Injectable()
export class IssueSessionCommand {
  constructor(private readonly repository: AuthSessionRepository) {}

  async execute(
    userId: string,
    _email: string,
    rememberMe: boolean,
    requestContext: AuthRequestContext = {},
  ): Promise<AuthSessionIssueResult> {
    const prepared = await this.prepareSessionIssue(userId, rememberMe, requestContext);
    // The gate read and the insert share one serializable transaction, like signup and the password change: a
    // consent committing in between makes it retry, so the new session never keeps a mark the consent cleared.
    const gate = await this.repository.runSerializableTransaction((tx) =>
      this.appendPreparedSession(tx, prepared),
    );
    return { ...prepared.result, reconsentRequired: gate.reconsentRequired };
  }

  /** The device columns come from the sign-in request; its raw user agent and IP are not kept (AU-R155). */
  async prepareSessionIssue(
    userId: string,
    rememberMe: boolean,
    requestContext: AuthRequestContext = {},
  ): Promise<PreparedSessionIssue> {
    const ttlSeconds = rememberMe ? AUTH_SESSION_REMEMBER_ME_TTL_SECONDS : AUTH_SESSION_TTL_SECONDS;
    const databaseNow = await this.repository.getDatabaseNow();
    const sessionId = randomUUID();
    const accessToken = createOpaqueToken(sessionId);
    const sessionTokenExpiresAt = new Date(
      databaseNow.getTime() + AUTH_ACCESS_TOKEN_TTL_SECONDS * 1000,
    );
    const renewalToken = createOpaqueToken(sessionId);

    return {
      persistence: {
        sessionId,
        userId,
        rememberMe,
        sessionTokenHash: hashOpaqueToken(accessToken),
        sessionTokenExpiresAt,
        refreshTokenHash: hashOpaqueToken(renewalToken),
        expiresAt: new Date(databaseNow.getTime() + ttlSeconds * 1000),
        ...resolveSessionDevice(requestContext),
        lastUsedAt: databaseNow,
      },
      result: {
        accessToken,
        sessionId,
        renewalToken,
      },
    };
  }

  /**
   * Writes the session with the reconsent gate read through the same client (AU-R156), so signup and the
   * password change replacement see the consent records their transaction wrote.
   */
  async appendPreparedSession(
    client: AuthSessionIssueClient,
    prepared: PreparedSessionIssue,
  ): Promise<SessionReconsentGate> {
    const { userId, lastUsedAt } = prepared.persistence;
    const gate = await evaluateSessionReconsent(client, userId, lastUsedAt);
    await this.repository.createSessionWithClient(client, { ...prepared.persistence, ...gate });
    return gate;
  }
}
