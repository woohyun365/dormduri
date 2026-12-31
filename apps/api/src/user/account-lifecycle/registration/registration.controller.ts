import { Body, Controller, Headers, HttpCode, Post } from '@nestjs/common';
import {
  AUTH_SIGNUP_NOT_INVITED_CODE,
  AUTH_VERIFICATION_GRANT_HEADER,
  signupNicknameValidationRequestSchema,
  signupRequestSchema,
  type SignupNicknameValidationRequest,
  type SignupRequest,
} from '@repo/account-contract';
import { parseSignupSource, SIGNUP_SOURCE_HEADER } from '@repo/product-metrics-contract';
import { Public } from '#platform/security/access/auth-access.decorator.js';
import { AuthRequestMetadata } from '#platform/security/access/auth-request-context.decorator.js';
import type { AuthRequestContext } from '#platform/security/access/auth-request-context.js';
import { authErrors } from '../../auth/errors/auth.errors.js';
import { throwIfPasswordHashCapacityUnavailable } from '../../auth/errors/password-hash-capacity.errors.js';
import { parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import { AuthRegistrationUseCases } from './auth-registration-use-cases.service.js';

// Signup routes. Registration orchestrates accounts, auth credentials and sessions, profiles identity and
// legal acceptance in one transaction, so it sits in account-lifecycle while keeping the `auth/*` paths.
@Controller('auth')
export class RegistrationController {
  constructor(private readonly registrationUseCases: AuthRegistrationUseCases) {}

  @Post('signup/validate-nickname')
  @Public()
  @HttpCode(200)
  async validateSignupNickname(
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(signupNicknameValidationRequestSchema, body),
      ),
    )
    parsed: SignupNicknameValidationRequest,
    @Headers(AUTH_VERIFICATION_GRANT_HEADER) verificationGrant?: string,
  ) {
    const result = await this.registrationUseCases.validateSignupNickname(
      parsed.nickname,
      verificationGrant ?? null,
    );
    // Same 429 conversion as the signup submission budget, so clients use the common rate limit path.
    if (!result.success && result.code === 'AUTH_SIGNUP_NICKNAME_VALIDATION_THROTTLED') {
      throw authErrors.signupNicknameValidationThrottled(result.retryAfterSeconds ?? 1);
    }
    return result;
  }

  @Post('signup')
  @Public()
  async signup(
    @Body(new ZodRequestPipe((body: unknown) => parseRequestBody(signupRequestSchema, body)))
    parsed: SignupRequest,
    @Headers(AUTH_VERIFICATION_GRANT_HEADER) verificationGrant: string | undefined,
    @AuthRequestMetadata() requestContext: AuthRequestContext,
    @Headers(SIGNUP_SOURCE_HEADER) signupSource?: string,
  ) {
    const result = await this.registrationUseCases.signup(
      parsed,
      verificationGrant ?? null,
      requestContext,
      parseSignupSource(signupSource),
    );
    if (!result.success && result.code === 'AUTH_SIGNUP_SUBMISSION_THROTTLED') {
      throw authErrors.signupSubmissionThrottled(result.retryAfterSeconds ?? 1);
    }
    if (!result.success && result.code === AUTH_SIGNUP_NOT_INVITED_CODE) {
      throw authErrors.signupNotInvited();
    }
    throwIfPasswordHashCapacityUnavailable(result);
    return result;
  }
}
