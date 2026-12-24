import { Injectable } from '@nestjs/common';
import type {
  ChangePasswordResponse,
  ChangePasswordWithEmailCodeResponse,
  GenericErrorResponse,
  LoginResponse,
} from '@repo/account-contract';
import { PrismaService } from '../../platform/database/prisma.service.js';
import {
  hasAuthRequestContext,
  type AuthRequestContext,
} from '../../platform/security/access/auth-request-context.js';
import type { AuthenticatedUserContext } from '../sessions/auth-session.service.js';
import { AuthSessionService } from '../sessions/auth-session.service.js';
import { AuthLoginAttemptService } from '../login-attempts/account-lock/auth-login-attempt.service.js';
import { AuthLoginMetricsService } from '../login-attempts/auth-login-metrics.service.js';
import { AuthSecurityEventService } from '../security-events/auth-security-event.service.js';
import { AuthVerificationService } from '../verification/auth-verification.service.js';
import { changePassword, changePasswordWithEmailCode } from './change-password.command.js';
import { AuthPasswordHashPolicy } from './password-hashing/auth-password-hash.adapter.js';
import { login } from './login.command.js';
import { resetPassword } from './reset-password.command.js';
import { AuthMailOutboxWriter } from '../mail/auth-mail-outbox-writer.service.js';
import { AuthCredentialMetricsService } from './auth-credential-metrics.service.js';
import { ChangePasswordAdmissionService } from './change-password-admission.service.js';
import { AuthPasswordPolicyService } from './password-policy/auth-password-policy.service.js';
import { AuthJourneyMetricsService } from '../observability/auth-journey-metrics.service.js';

@Injectable()
export class AuthCredentialUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loginAttemptService: AuthLoginAttemptService,
    private readonly loginMetrics: AuthLoginMetricsService,
    private readonly passwordHashPolicy: AuthPasswordHashPolicy,
    private readonly passwordPolicy: AuthPasswordPolicyService,
    private readonly sessionService: AuthSessionService,
    private readonly verificationService: AuthVerificationService,
    private readonly securityEvents: AuthSecurityEventService,
    private readonly mailOutboxWriter: AuthMailOutboxWriter,
    private readonly changePasswordAdmission: ChangePasswordAdmissionService,
    private readonly credentialMetrics?: AuthCredentialMetricsService,
    private readonly journeyMetrics?: AuthJourneyMetricsService,
  ) {}

  login(
    email: string,
    password: string,
    rememberMe: boolean,
    requestContext: AuthRequestContext = {},
  ): Promise<LoginResponse> {
    return login(
      {
        prisma: this.prisma,
        loginAttemptService: this.loginAttemptService,
        loginMetrics: this.loginMetrics,
        passwordHashPolicy: this.passwordHashPolicy,
        sessionService: this.sessionService,
        securityEvents: this.securityEvents,
        journeyMetrics: this.journeyMetrics,
      },
      email,
      password,
      rememberMe,
      hasAuthRequestContext(requestContext) ? requestContext : undefined,
    );
  }

  async resetPassword(
    verificationGrant: string | null,
    newPassword: string,
    requestContext: AuthRequestContext = {},
  ): Promise<GenericErrorResponse> {
    try {
      const result = await resetPassword(
        {
          prisma: this.prisma,
          verificationService: this.verificationService,
          passwordPolicy: this.passwordPolicy,
          sessionService: this.sessionService,
          loginAttemptService: this.loginAttemptService,
          securityEvents: this.securityEvents,
          mailOutboxWriter: this.mailOutboxWriter,
          metrics: this.credentialMetrics,
        },
        verificationGrant,
        newPassword,
        hasAuthRequestContext(requestContext) ? requestContext : undefined,
      );
      this.credentialMetrics?.recordTransition(
        'reset_password',
        result.success ? 'committed' : 'rejected',
      );
      return result;
    } catch (error) {
      this.credentialMetrics?.recordTransition('reset_password', 'failed');
      throw error;
    }
  }

  async changePassword(
    authUser: AuthenticatedUserContext,
    currentPassword: string,
    newPassword: string,
    requestContext: AuthRequestContext = {},
  ): Promise<ChangePasswordResponse> {
    try {
      const result = await changePassword(
        {
          prisma: this.prisma,
          sessionService: this.sessionService,
          securityEvents: this.securityEvents,
          mailOutboxWriter: this.mailOutboxWriter,
          admission: this.changePasswordAdmission,
          passwordPolicy: this.passwordPolicy,
          metrics: this.credentialMetrics,
        },
        authUser,
        currentPassword,
        newPassword,
        hasAuthRequestContext(requestContext) ? requestContext : undefined,
      );
      this.credentialMetrics?.recordTransition(
        'change_password',
        result.success ? 'committed' : 'rejected',
      );
      if (result.success) {
        // Counted after the change whatever way it was confirmed; members only (D-PO7, Owner DJ-Q1).
        this.journeyMetrics?.recordPasswordChangeStep('complete', authUser.accountKind);
      }
      return result;
    } catch (error) {
      this.credentialMetrics?.recordTransition('change_password', 'failed');
      throw error;
    }
  }

  /** The email-code change (AU-R157): its own route, the same change core and admission as the current-password one. */
  async changePasswordWithEmailCode(
    authUser: AuthenticatedUserContext,
    verificationGrant: string | null,
    newPassword: string,
    requestContext: AuthRequestContext = {},
  ): Promise<ChangePasswordWithEmailCodeResponse> {
    try {
      const result = await changePasswordWithEmailCode(
        {
          prisma: this.prisma,
          sessionService: this.sessionService,
          securityEvents: this.securityEvents,
          mailOutboxWriter: this.mailOutboxWriter,
          admission: this.changePasswordAdmission,
          passwordPolicy: this.passwordPolicy,
          verificationService: this.verificationService,
          metrics: this.credentialMetrics,
        },
        authUser,
        verificationGrant,
        newPassword,
        hasAuthRequestContext(requestContext) ? requestContext : undefined,
      );
      this.credentialMetrics?.recordTransition(
        'change_password',
        result.success ? 'committed' : 'rejected',
      );
      if (result.success) {
        this.journeyMetrics?.recordPasswordChangeStep('complete', authUser.accountKind);
      }
      return result;
    } catch (error) {
      this.credentialMetrics?.recordTransition('change_password', 'failed');
      throw error;
    }
  }
}
