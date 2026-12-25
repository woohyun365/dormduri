import { Injectable } from '@nestjs/common';
import type {
  AuthSessionListResponse,
  AuthSessionRevokeOthersResponse,
  ChangePasswordResponse,
  ChangePasswordWithEmailCodeResponse,
  GenericErrorResponse,
  LoginResponse,
  RenewSessionResponse,
  VerifyChangePasswordCodeTransportResponse,
  VerifyResetCodeTransportResponse,
  VerifySignupCodeTransportResponse,
  ApiSessionResponse,
} from '@repo/account-contract';
import { AuthCredentialUseCases } from '../credentials/auth-credential-use-cases.service.js';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import { AuthSessionUseCases } from '../sessions/auth-session-use-cases.service.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { AuthVerificationUseCases } from '../verification/auth-verification-use-cases.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly verificationUseCases: AuthVerificationUseCases,
    private readonly credentialUseCases: AuthCredentialUseCases,
    private readonly sessionUseCases: AuthSessionUseCases,
  ) {}

  sendSignupCode(
    email: string,
    requestIpOrContext: string | null | AuthRequestContext,
  ): Promise<GenericErrorResponse> {
    return this.verificationUseCases.sendSignupCode(email, requestIpOrContext);
  }

  sendResetCode(
    email: string,
    requestIpOrContext: string | null | AuthRequestContext,
  ): Promise<GenericErrorResponse> {
    return this.verificationUseCases.sendResetCode(email, requestIpOrContext);
  }

  verifyEmailCode(
    email: string,
    code: string,
    requestContext: AuthRequestContext = {},
  ): Promise<VerifySignupCodeTransportResponse> {
    return this.verificationUseCases.verifyEmailCode(email, code, requestContext);
  }

  verifyResetCode(
    email: string,
    code: string,
    requestContext: AuthRequestContext = {},
  ): Promise<VerifyResetCodeTransportResponse> {
    return this.verificationUseCases.verifyResetCode(email, code, requestContext);
  }

  sendChangePasswordCode(
    authUser: AuthenticatedUserContext,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    return this.verificationUseCases.sendChangePasswordCode(authUser, requestContext);
  }

  verifyChangePasswordCode(
    authUser: AuthenticatedUserContext,
    code: string,
    requestContext: AuthRequestContext = {},
  ): Promise<VerifyChangePasswordCodeTransportResponse> {
    return this.verificationUseCases.verifyChangePasswordCode(authUser, code, requestContext);
  }

  getSession(
    token: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<ApiSessionResponse> {
    return this.sessionUseCases.getSession(token, requestContext);
  }

  login(
    email: string,
    password: string,
    rememberMe: boolean,
    requestContext: AuthRequestContext = {},
  ): Promise<LoginResponse> {
    return this.credentialUseCases.login(email, password, rememberMe, requestContext);
  }

  resetPassword(
    verificationGrant: string | null,
    newPassword: string,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    return this.credentialUseCases.resetPassword(verificationGrant, newPassword, requestContext);
  }

  changePassword(
    authUser: AuthenticatedUserContext,
    currentPassword: string,
    newPassword: string,
    requestContext: AuthRequestContext = {},
  ): Promise<ChangePasswordResponse> {
    return this.credentialUseCases.changePassword(
      authUser,
      currentPassword,
      newPassword,
      requestContext,
    );
  }

  changePasswordWithEmailCode(
    authUser: AuthenticatedUserContext,
    verificationGrant: string | null,
    newPassword: string,
    requestContext: AuthRequestContext = {},
  ): Promise<ChangePasswordWithEmailCodeResponse> {
    return this.credentialUseCases.changePasswordWithEmailCode(
      authUser,
      verificationGrant,
      newPassword,
      requestContext,
    );
  }

  renewSession(
    renewalToken: string | null,
    requestContext: AuthRequestContext = {},
  ): Promise<RenewSessionResponse> {
    return this.sessionUseCases.renewSession(renewalToken, requestContext);
  }

  logout(
    token: string | null,
    renewalToken: string | null = null,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    return this.sessionUseCases.logout(token, renewalToken, requestContext);
  }

  listSessions(authUser: AuthenticatedUserContext): Promise<AuthSessionListResponse> {
    return this.sessionUseCases.listSessions(authUser);
  }

  revokeOtherSession(
    authUser: AuthenticatedUserContext,
    targetSessionId: string,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    return this.sessionUseCases.revokeOtherSession(authUser, targetSessionId, requestContext);
  }

  revokeOtherDevices(
    authUser: AuthenticatedUserContext,
    requestContext: AuthRequestContext = {},
  ): Promise<AuthSessionRevokeOthersResponse> {
    return this.sessionUseCases.revokeOtherDevices(authUser, requestContext);
  }
}
