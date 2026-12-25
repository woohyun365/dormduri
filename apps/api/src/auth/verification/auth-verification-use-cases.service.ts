import { Injectable } from '@nestjs/common';
import type {
  GenericErrorResponse,
  VerifyChangePasswordCodeTransportResponse,
  VerifyResetCodeTransportResponse,
  VerifySignupCodeTransportResponse,
} from '@repo/account-contract';
import { authFailures } from '../errors/auth-failures.js';
import { isKnuAuthEmail, normalizeAuthEmail } from '../domain/auth-email-identity.policy.js';
import {
  hasAuthRequestContext,
  type AuthRequestContext,
} from '../../platform/security/access/auth-request-context.js';
import { AuthVerificationEligibilityQuery } from './auth-verification-eligibility.query.js';
import { AuthVerificationService } from './auth-verification.service.js';
import { AuthJourneyMetricsService } from '../observability/auth-journey-metrics.service.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';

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

    // A blocked email is handled like a registered one: the same answer, and no code goes out. Both are always read.
    const [userExists, blocked] = await Promise.all([
      this.verificationEligibilityQuery.signupUserExists(emailNormalized),
      this.verificationEligibilityQuery.signupBlocked(emailNormalized),
    ]);

    const result = await this.verificationService.maybeSendSignupCode(
      emailNormalized,
      userExists || blocked,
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

  /**
   * Mails a change code to the signed-in member's own address (AU-R157). The cooldown and backstop are the reset
   * code's. A session whose account has no usable address (withdrawn meanwhile) signs in again.
   */
  async sendChangePasswordCode(
    authUser: AuthenticatedUserContext,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    const emailNormalized = await this.verificationEligibilityQuery.findChangePasswordEmail(
      authUser.id,
    );
    if (!emailNormalized) {
      return authFailures.reauthenticationRequired();
    }

    const result = await this.verificationService.maybeSendChangePasswordCode(
      emailNormalized,
      requestContext,
    );
    if (result.success) {
      this.journeyMetrics?.recordPasswordChangeStep('code_send', authUser.accountKind);
    }
    return result;
  }

  async verifyChangePasswordCode(
    authUser: AuthenticatedUserContext,
    code: string,
    requestContext: AuthRequestContext = {},
  ): Promise<VerifyChangePasswordCodeTransportResponse> {
    const emailNormalized = await this.verificationEligibilityQuery.findChangePasswordEmail(
      authUser.id,
    );
    if (!emailNormalized) {
      return authFailures.verificationCodeInvalid();
    }

    const result = await this.verificationService.verifyChangePasswordCode(
      emailNormalized,
      code,
      authUser.id,
      requestContext,
    );
    if (result.success) {
      this.journeyMetrics?.recordPasswordChangeStep('code_verify', authUser.accountKind);
    }
    return result;
  }
}
