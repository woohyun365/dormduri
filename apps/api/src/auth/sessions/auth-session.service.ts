import { Injectable } from '@nestjs/common';
import type {
  AuthSessionListResponse,
  AuthSessionRevokeOthersResponse,
  GenericErrorResponse,
  RenewSessionResponse,
  ApiSessionResponse,
} from '@repo/account-contract';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import {
  AccountSessionEndSignal,
  type AccountSessionEndSignalClient,
} from './account-session-end-signal.js';
import { CurrentSessionQuery } from './current-session.query.js';
import { IssueSessionCommand } from './issue-session.command.js';
import type { AuthSessionIssueResult, PreparedSessionIssue } from './issue-session.command.js';
import type { AuthSessionIssueClient } from './auth-session.repository.js';
import { RenewSessionCommand } from './renew-session.command.js';
import { LogoutSessionCommand } from './logout-session.command.js';
import { ListSessionsQuery } from './list-sessions.query.js';
import { RevokeOtherSessionCommand } from './revoke-other-session.command.js';
import { RevokeOtherDevicesCommand } from './revoke-other-devices.command.js';
import type { ResolvedAuthActorContext } from '../../platform/security/access/auth-actor-context.types.js';
export type {
  AuthenticatedUserContext,
  ResolvedAuthActorContext,
} from '../../platform/security/access/auth-actor-context.types.js';

@Injectable()
export class AuthSessionService {
  constructor(
    private readonly currentSessionQuery: CurrentSessionQuery,
    private readonly issueSessionCommand: IssueSessionCommand,
    private readonly renewSessionCommand: RenewSessionCommand,
    private readonly logoutSessionCommand: LogoutSessionCommand,
    private readonly listSessionsQuery: ListSessionsQuery,
    private readonly revokeOtherSessionCommand: RevokeOtherSessionCommand,
    private readonly revokeOtherDevicesCommand: RevokeOtherDevicesCommand,
    private readonly sessionEndSignal: AccountSessionEndSignal,
  ) {}

  getSession(
    token: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<ApiSessionResponse> {
    return this.currentSessionQuery.getSession(token, requestContext);
  }

  resolveCurrentUserContext(
    token: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<ResolvedAuthActorContext | null> {
    return this.currentSessionQuery.resolveCurrentUserContext(token, requestContext);
  }

  issueAuthResult(
    userId: string,
    email: string,
    rememberMe: boolean,
    requestContext: AuthRequestContext = {},
  ): Promise<AuthSessionIssueResult> {
    return this.issueSessionCommand.execute(userId, email, rememberMe, requestContext);
  }

  prepareSessionIssue(
    userId: string,
    _email: string,
    rememberMe: boolean,
    requestContext: AuthRequestContext = {},
  ): Promise<PreparedSessionIssue> {
    return this.issueSessionCommand.prepareSessionIssue(userId, rememberMe, requestContext);
  }

  async appendPreparedSession(
    client: AuthSessionIssueClient,
    prepared: PreparedSessionIssue,
  ): Promise<void> {
    await this.issueSessionCommand.appendPreparedSession(client, prepared);
  }

  /** For a credential change that ends the member's sessions in its own transaction (AU-R163). */
  signalSessionEnd(tx: AccountSessionEndSignalClient, userId: string): Promise<void> {
    return this.sessionEndSignal.send(tx, [userId]);
  }

  renewSession(
    renewalToken: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<RenewSessionResponse> {
    return this.renewSessionCommand.execute(renewalToken, requestContext);
  }

  logout(
    token: string | null,
    renewalToken: string | null = null,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    return this.logoutSessionCommand.execute(token, renewalToken, requestContext);
  }

  listSessions(actor: { id: string; sessionId: string }): Promise<AuthSessionListResponse> {
    return this.listSessionsQuery.execute(actor);
  }

  revokeOtherSession(
    actor: { id: string; sessionId: string },
    targetSessionId: string,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    return this.revokeOtherSessionCommand.execute(actor, targetSessionId, requestContext);
  }

  revokeOtherDevices(
    actor: { id: string; sessionId: string },
    requestContext: AuthRequestContext = {},
  ): Promise<AuthSessionRevokeOthersResponse> {
    return this.revokeOtherDevicesCommand.execute(actor, requestContext);
  }
}
