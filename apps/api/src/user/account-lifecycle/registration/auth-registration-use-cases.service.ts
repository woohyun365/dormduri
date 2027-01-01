import { Injectable } from '@nestjs/common';
import type {
  SignupRequest,
  LoginResponse,
  SignupNicknameValidationResponse,
} from '@repo/account-contract';
import { UNKNOWN_ENTRY_SOURCE, type EntrySource } from '@repo/product-metrics-contract';
import { PrismaService } from '#platform/database/prisma.service.js';
import { DisplayIdentityNicknamePolicyService } from '../../profiles/identity/display/display-identity-nickname-policy.service.js';
import { AuthSessionService } from '../../auth/sessions/auth-session.service.js';
import { AuthVerificationService } from '../../auth/verification/auth-verification.service.js';
import { signup } from './signup.command.js';
import { AuthCredentialMetricsService } from '../../auth/credentials/auth-credential-metrics.service.js';
import { AuthRegistrationMetricsService } from './auth-registration-metrics.service.js';
import { SignupNicknameValidationQuery } from './signup-nickname-validation.query.js';
import type { AuthRequestContext } from '#platform/security/access/auth-request-context.js';
import { SignupSubmissionAdmissionService } from './signup-submission-admission.service.js';
import { AuthSecurityEventService } from '../../auth/security-events/auth-security-event.service.js';
import { AuthPasswordPolicyService } from '../../auth/credentials/password-policy/auth-password-policy.service.js';
import { AuthPasswordHasher } from '../../auth/application/auth-password-hasher.service.js';
import { SignupSourceRecordRegistry } from '../ports/signup-source.port.js';
import { AccountRejoinService } from '../rejoin/account-rejoin.service.js';
import { AuthJourneyMetricsService } from '../../auth/observability/auth-journey-metrics.service.js';

@Injectable()
export class AuthRegistrationUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly verificationService: AuthVerificationService,
    private readonly sessionService: AuthSessionService,
    private readonly passwordPolicy: AuthPasswordPolicyService,
    private readonly passwordHasher: AuthPasswordHasher,
    private readonly nicknamePolicy: DisplayIdentityNicknamePolicyService,
    private readonly signupNicknameValidationQuery: SignupNicknameValidationQuery,
    private readonly signupSubmissionAdmission: SignupSubmissionAdmissionService,
    private readonly securityEvents: AuthSecurityEventService,
    private readonly rejoin: AccountRejoinService,
    private readonly signupSources: SignupSourceRecordRegistry,
    private readonly registrationMetrics?: AuthRegistrationMetricsService,
    private readonly credentialMetrics?: AuthCredentialMetricsService,
    private readonly journeyMetrics?: AuthJourneyMetricsService,
  ) {}

  validateSignupNickname(
    nickname: string,
    verificationGrant: string | null,
  ): Promise<SignupNicknameValidationResponse> {
    return this.signupNicknameValidationQuery.execute(nickname, verificationGrant);
  }

  async signup(
    input: SignupRequest,
    verificationGrant: string | null = null,
    requestContext: AuthRequestContext = {},
    source: EntrySource = UNKNOWN_ENTRY_SOURCE,
  ): Promise<LoginResponse> {
    try {
      const result = await signup(
        {
          prisma: this.prisma,
          verificationService: this.verificationService,
          sessionService: this.sessionService,
          passwordPolicy: this.passwordPolicy,
          passwordHasher: this.passwordHasher,
          nicknamePolicy: this.nicknamePolicy,
          submissionAdmission: this.signupSubmissionAdmission,
          securityEvents: this.securityEvents,
          rejoin: this.rejoin,
          registrationMetrics: this.registrationMetrics,
          credentialMetrics: this.credentialMetrics,
        },
        input,
        verificationGrant,
        requestContext,
      );
      this.credentialMetrics?.recordTransition('signup', result.success ? 'committed' : 'rejected');
      if (result.success) {
        this.journeyMetrics?.recordSignupStep('complete');
        if (result.user) {
          this.signupSources.record({ userId: result.user.id, source });
        }
      }
      return result;
    } catch (error) {
      this.credentialMetrics?.recordTransition('signup', 'failed');
      throw error;
    }
  }
}
