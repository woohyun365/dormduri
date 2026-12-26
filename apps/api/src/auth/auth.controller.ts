import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './application/auth.service.js';
import {
  changePasswordRequestSchema,
  changePasswordVerificationCodeRequestSchema,
  changePasswordWithEmailCodeRequestSchema,
  emailRequestSchema,
  loginRequestSchema,
  logoutRequestSchema,
  renewSessionRequestSchema,
  resetPasswordRequestSchema,
  verificationCodeRequestSchema,
  AUTH_VERIFICATION_GRANT_HEADER,
  AUTH_SESSION_ID_INVALID_CODE,
  authSessionIdSchema,
  type EmailRequest,
  type VerificationCodeRequest,
  type LoginRequest,
  type ResetPasswordRequest,
  type ChangePasswordRequest,
  type ChangePasswordVerificationCodeRequest,
  type ChangePasswordWithEmailCodeRequest,
  type RenewSessionRequest,
  type LogoutRequest,
  AUTH_SIGNUP_NOT_INVITED_CODE,
} from '@repo/account-contract';
import { parsePathParam, parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import {
  AllowPendingReconsent,
  AllowRestrictedAccount,
  AllowSyntheticAccount,
  OptionalAuth,
  Public,
  RequireCapability,
} from '#platform/security/access/auth-access.decorator.js';
import { AUTH_CAPABILITIES } from '#platform/security/access/auth-capability.js';
import {
  CurrentAuthToken,
  CurrentUser,
} from '#platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import type { AuthRequestContext } from '#platform/security/access/auth-request-context.js';
import { AuthRequestMetadata } from '#platform/security/access/auth-request-context.decorator.js';
import { EnableAuthLoginThrottle } from './login-attempts/network-throttle/auth-login-throttle.decorator.js';
import { authErrors } from './errors/auth.errors.js';
import { throwIfPasswordHashCapacityUnavailable } from './errors/password-hash-capacity.errors.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('send-signup-code')
  @Public()
  async sendSignupCode(
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(emailRequestSchema, body)))
    parsed: EmailRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    const result = await this.authService.sendSignupCode(parsed.email, requestContext);
    if (!result.success && result.code === AUTH_SIGNUP_NOT_INVITED_CODE) {
      throw authErrors.signupNotInvited();
    }
    return result;
  }

  @Post('send-reset-code')
  @Public()
  async sendResetCode(
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(emailRequestSchema, body)))
    parsed: EmailRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.sendResetCode(parsed.email, requestContext);
  }

  @Post('verify-email-code')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async verifyEmailCode(
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(verificationCodeRequestSchema, body)),
    )
    parsed: VerificationCodeRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.verifyEmailCode(parsed.email, parsed.code, requestContext);
  }

  @Post('verify-reset-code')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async verifyResetCode(
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(verificationCodeRequestSchema, body)),
    )
    parsed: VerificationCodeRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.verifyResetCode(parsed.email, parsed.code, requestContext);
  }

  @Get('session')
  @OptionalAuth()
  @AllowPendingReconsent()
  @AllowRestrictedAccount()
  @AllowSyntheticAccount()
  @HttpCode(200)
  async session(
    @CurrentAuthToken({ optional: true }) token: string | null,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.getSession(token, requestContext);
  }

  @Post('login')
  @Public()
  @EnableAuthLoginThrottle()
  @HttpCode(200)
  async login(
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(loginRequestSchema, body)))
    parsed: LoginRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    const result = await this.authService.login(
      parsed.email,
      parsed.password,
      parsed.rememberMe ?? false,
      requestContext,
    );
    throwIfPasswordHashCapacityUnavailable(result);
    return result;
  }

  @Post('reset-password')
  @Public()
  async resetPassword(
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(resetPasswordRequestSchema, body)))
    parsed: ResetPasswordRequest,
    @Headers(AUTH_VERIFICATION_GRANT_HEADER) verificationGrant: string | undefined,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    const result = await this.authService.resetPassword(
      verificationGrant ?? null,
      parsed.newPassword,
      requestContext,
    );
    throwIfPasswordHashCapacityUnavailable(result);
    return result;
  }

  @Post('change-password')
  @RequireCapability(AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF)
  @AllowSyntheticAccount()
  @HttpCode(200)
  async changePassword(
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(changePasswordRequestSchema, body)),
    )
    parsed: ChangePasswordRequest,
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    const result = await this.authService.changePassword(
      authUser,
      parsed.currentPassword,
      parsed.newPassword,
      requestContext,
    );
    if (!result.success && result.code === 'AUTH_CHANGE_PASSWORD_THROTTLED') {
      throw authErrors.changePasswordThrottled(result.retryAfterSeconds ?? 1);
    }
    throwIfPasswordHashCapacityUnavailable(result);
    return result;
  }

  // The email-code change (AU-R157). The three routes keep the default synthetic-account refusal (a synthetic
  // account receives no code, AC-R19) and stay outside the reconsent allow list.
  @Post('send-change-password-code')
  @RequireCapability(AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF)
  @HttpCode(200)
  async sendChangePasswordCode(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.sendChangePasswordCode(authUser, requestContext);
  }

  @Post('verify-change-password-code')
  @RequireCapability(AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  async verifyChangePasswordCode(
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(changePasswordVerificationCodeRequestSchema, body),
      ),
    )
    parsed: ChangePasswordVerificationCodeRequest,
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.verifyChangePasswordCode(authUser, parsed.code, requestContext);
  }

  @Post('change-password/email-code')
  @RequireCapability(AUTH_CAPABILITIES.AUTH_PASSWORD_CHANGE_SELF)
  @HttpCode(200)
  async changePasswordWithEmailCode(
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(changePasswordWithEmailCodeRequestSchema, body),
      ),
    )
    parsed: ChangePasswordWithEmailCodeRequest,
    @Headers(AUTH_VERIFICATION_GRANT_HEADER) verificationGrant: string | undefined,
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    const result = await this.authService.changePasswordWithEmailCode(
      authUser,
      verificationGrant ?? null,
      parsed.newPassword,
      requestContext,
    );
    if (!result.success && result.code === 'AUTH_CHANGE_PASSWORD_THROTTLED') {
      throw authErrors.changePasswordThrottled(result.retryAfterSeconds ?? 1);
    }
    throwIfPasswordHashCapacityUnavailable(result);
    return result;
  }

  // Members on one network renew at the same time when they come back, so they share a wider limit (AU-R165).
  @Post('renew-session')
  @Public()
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @HttpCode(200)
  async renewSession(
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(renewSessionRequestSchema, body)))
    parsed: RenewSessionRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.renewSession(parsed.renewalToken, requestContext);
  }

  @Get('sessions')
  @RequireCapability(AUTH_CAPABILITIES.USER_READ_SELF)
  @AllowSyntheticAccount()
  async listSessions(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.authService.listSessions(authUser);
  }

  @Delete('sessions/:sessionId')
  @RequireCapability(AUTH_CAPABILITIES.AUTH_SESSION_REVOKE_SELF)
  @AllowSyntheticAccount()
  @HttpCode(200)
  async revokeOtherSession(
    @Param(
      'sessionId',
      new ZodRequestPipe((sessionId: unknown) =>
        parsePathParam(authSessionIdSchema, sessionId, {
          code: AUTH_SESSION_ID_INVALID_CODE,
          errorMessage: '기기 식별자가 올바르지 않습니다.',
          fieldName: 'sessionId',
        }),
      ),
    )
    sessionId: string,
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.revokeOtherSession(authUser, sessionId, requestContext);
  }

  @Post('sessions/revoke-others')
  @RequireCapability(AUTH_CAPABILITIES.AUTH_SESSION_REVOKE_SELF)
  @AllowSyntheticAccount()
  @HttpCode(200)
  async revokeOtherDevices(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.revokeOtherDevices(authUser, requestContext);
  }

  @Post('logout')
  @OptionalAuth()
  @AllowPendingReconsent()
  @AllowRestrictedAccount()
  @AllowSyntheticAccount()
  @HttpCode(200)
  async logout(
    @CurrentAuthToken({ optional: true }) token: string | null,
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(logoutRequestSchema, body ?? {})))
    parsed: LogoutRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.authService.logout(token, parsed.renewalToken ?? null, requestContext);
  }
}
