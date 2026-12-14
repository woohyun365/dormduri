import { Injectable } from '@nestjs/common';
import type {
  GenericErrorResponse,
  VerifyResetCodeTransportResponse,
  VerifySignupCodeTransportResponse,
} from '@repo/account-contract';
import { authFailures } from '../errors/auth-failures.js';
import { isKnuAuthEmail, normalizeAuthEmail } from '../domain/auth-email-identity.policy.js';
import { hasAuthRequestContext, type AuthRequestContext } from '../domain/auth-request-context.js';
import { AuthVerificationEligibilityQuery } from './auth-verification-eligibility.query.js';
import { AuthVerificationService } from './auth-verification.service.js';
import { AuthJourneyMetricsService } from '../observability/auth-journey-metrics.service.js';

@Injectable()
export class AuthVerificationUseCases {
  constructor(
    private readonly verificationService: AuthVerificationService,
    private readonly verificationEligibilityQuery: AuthVerificationEligibilityQuery,
    private readonly journeyMetrics?: AuthJourneyMetricsService,
  ) {}

  async sendSignupCode(
    email: string,
    requestIpOrContext: string | null | AuthRequestContext,
  ): Promise<GenericErrorResponse> {
    const emailNormalized = normalizeAuthEmail(email);
    if (!isKnuAuthEmail(emailNormalized)) {
      return authFailures.invalidKnuEmail();
    }

    const userExists = await this.verificationEligibilityQuery.signupUserExists(emailNormalized);

    const result = await this.verificationService.maybeSendSignupCode(
      emailNormalized,
      userExists,
      requestIpOrContext,
    );
    // The success answer is the same whether a code went out (no account enumeration), so the step counts it.
    if (result.success) {
      this.journeyMetrics?.recordSignupStep('code_send');
    }
    return result;
  }

  async sendResetCode(
    email: string,
    requestIpOrContext: string | null | AuthRequestContext,
  ): Promise<GenericErrorResponse> {
    const emailNormalized = normalizeAuthEmail(email);
    const resetEligible =
      await this.verificationEligibilityQuery.passwordResetEligible(emailNormalized);

    return this.verificationService.maybeSendResetCode(
      emailNormalized,
      resetEligible,
      requestIpOrContext,
    );
  }

  async verifyEmailCode(
    email: string,
    code: string,
    requestContext: AuthRequestContext = {},
  ): Promise<VerifySignupCodeTransportResponse> {
    const result = await (hasAuthRequestContext(requestContext)
      ? this.verificationService.verifyEmailCode(email, code, requestContext)
      : this.verificationService.verifyEmailCode(email, code));
    if (result.success) {
      this.journeyMetrics?.recordSignupStep('code_verify');
    }
    return result;
  }

  async verifyResetCode(
    email: string,
    code: string,
    requestContext: AuthRequestContext = {},
  ): Promise<VerifyResetCodeTransportResponse> {
    const emailNormalized = normalizeAuthEmail(email);
    const eligibleUserId =
      await this.verificationEligibilityQuery.findPasswordResetEligibleUserId(emailNormalized);

    if (!eligibleUserId) {
      return authFailures.verificationCodeInvalid();
    }

    if (!hasAuthRequestContext(requestContext)) {
      return this.verificationService.verifyResetCode(email, code, eligibleUserId);
    }
    return this.verificationService.verifyResetCode(email, code, eligibleUserId, requestContext);
  }
}
