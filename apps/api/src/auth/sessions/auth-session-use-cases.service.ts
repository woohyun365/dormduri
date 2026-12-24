import { Injectable } from '@nestjs/common';
import type {
  AuthSessionListResponse,
  AuthSessionRevokeOthersResponse,
  GenericErrorResponse,
  RenewSessionResponse,
  ApiSessionResponse,
} from '@repo/account-contract';
import {
  hasAuthRequestContext,
  type AuthRequestContext,
} from '../../platform/security/access/auth-request-context.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { AuthSessionService } from './auth-session.service.js';

@Injectable()
export class AuthSessionUseCases {
  constructor(private readonly sessionService: AuthSessionService) {}

  getSession(
    token: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<ApiSessionResponse> {
    if (!hasAuthRequestContext(requestContext)) {
      return this.sessionService.getSession(token);
    }
    return this.sessionService.getSession(token, requestContext);
  }

  renewSession(
    renewalToken: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<RenewSessionResponse> {
    if (!hasAuthRequestContext(requestContext)) {
      return this.sessionService.renewSession(renewalToken);
    }
    return this.sessionService.renewSession(renewalToken, requestContext);
  }

  logout(
    token: string | null,
    renewalToken: string | null = null,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    if (!hasAuthRequestContext(requestContext)) {
      return this.sessionService.logout(token, renewalToken);
    }
    return this.sessionService.logout(token, renewalToken, requestContext);
  }

  listSessions(authUser: AuthenticatedUserContext): Promise<AuthSessionListResponse> {
    return this.sessionService.listSessions(requireSessionActor(authUser));
  }

  revokeOtherSession(
    authUser: AuthenticatedUserContext,
    targetSessionId: string,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    return this.sessionService.revokeOtherSession(
      requireSessionActor(authUser),
      targetSessionId,
      requestContext,
    );
  }

  revokeOtherDevices(
    authUser: AuthenticatedUserContext,
    requestContext: AuthRequestContext = {},
  ): Promise<AuthSessionRevokeOthersResponse> {
    return this.sessionService.revokeOtherDevices(requireSessionActor(authUser), requestContext);
  }
}

// The guard resolves the actor from a session token, so a protected route always has the session id.
function requireSessionActor(authUser: AuthenticatedUserContext) {
  if (!authUser.sessionId) {
    throw new Error('[AuthSessionUseCases] session routes need the guard-resolved session id');
  }
  return { id: authUser.id, sessionId: authUser.sessionId };
}
