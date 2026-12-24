import { Body, Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  findEmailCodeRequestSchema,
  findEmailVerifyRequestSchema,
  recoveryEmailCodeRequestSchema,
  recoveryEmailSaveRequestSchema,
  type FindEmailCodeRequest,
  type FindEmailVerifyRequest,
  type RecoveryEmailCodeRequest,
  type RecoveryEmailSaveRequest,
} from '@repo/account-contract';
import { parseRequestBody } from '../../platform/http/zod-request.js';
import { ZodRequestPipe } from '../../platform/http/zod-request.pipe.js';
import { Public, RequireCapability } from '../../platform/security/access/auth-access.decorator.js';
import { AUTH_CAPABILITIES } from '../../platform/security/access/auth-capability.js';
import { AuthRequestMetadata } from '../../platform/security/access/auth-request-context.decorator.js';
import { CurrentUser } from '../../platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import type { AuthRequestContext } from '../../platform/security/access/auth-request-context.js';
import { AuthRecoveryEmailUseCases } from './recovery-email.use-cases.js';

/**
 * The optional recovery email and the public find-email check (authentication AU-R159~AU-R162). The four member
 * routes stay behind the reconsent gate and refuse a synthetic account (no allow marker, AC-R19).
 */
@Controller('auth')
export class AuthRecoveryEmailController {
  constructor(private readonly recoveryEmail: AuthRecoveryEmailUseCases) {}

  @Get('recovery-email')
  @RequireCapability(AUTH_CAPABILITIES.USER_READ_SELF)
  async getRecoveryEmail(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.recoveryEmail.getStatus(authUser);
  }

  // A code goes to an address the member types, so one network may ask for a few in ten minutes (AU-R162).
  @Post('recovery-email/code')
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @HttpCode(200)
  async sendRecoveryEmailCode(
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(recoveryEmailCodeRequestSchema, body)),
    )
    parsed: RecoveryEmailCodeRequest,
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.recoveryEmail.requestCode(authUser, parsed, requestContext);
  }

  @Post('recovery-email')
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  async saveRecoveryEmail(
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(recoveryEmailSaveRequestSchema, body)),
    )
    parsed: RecoveryEmailSaveRequest,
    @CurrentUser() authUser: AuthenticatedUserContext,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.recoveryEmail.save(authUser, parsed, requestContext);
  }

  @Delete('recovery-email')
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  @HttpCode(200)
  async deleteRecoveryEmail(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.recoveryEmail.remove(authUser);
  }

  @Post('find-email/code')
  @Public()
  @HttpCode(200)
  async sendFindEmailCode(
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(findEmailCodeRequestSchema, body)))
    parsed: FindEmailCodeRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.recoveryEmail.requestFindEmailCode(parsed, requestContext);
  }

  @Post('find-email/verify')
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  async verifyFindEmail(
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(findEmailVerifyRequestSchema, body)),
    )
    parsed: FindEmailVerifyRequest,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
  ) {
    return this.recoveryEmail.verifyFindEmail(parsed, requestContext);
  }
}
