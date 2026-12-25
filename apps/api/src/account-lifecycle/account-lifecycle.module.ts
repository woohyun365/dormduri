import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../platform/database/prisma.module.js';
import { DomainMetricDefinitionsModule } from '../platform/observability/metrics/domain-metric-definitions.module.js';
import { DisplayIdentityModule } from '../profiles/identity/display/display-identity.module.js';
import { RetentionModule } from '../retention/retention.module.js';
import { SeasonsModule } from '../seasons/seasons.module.js';
import { AccountDeletionController } from './account-deletion/account-deletion.controller.js';
import { AccountDeletionService } from './account-deletion/account-deletion.service.js';
import { ACCOUNT_LIFECYCLE_METRIC_DEFINITIONS } from './observability/account-lifecycle-metric.definitions.js';
import { AuthRegistrationMetricsService } from './registration/auth-registration-metrics.service.js';
import { AuthRegistrationUseCases } from './registration/auth-registration-use-cases.service.js';
import { RegistrationController } from './registration/registration.controller.js';
import { SignupNicknameValidationAdmissionService } from './registration/signup-nickname-validation-admission.service.js';
import { SignupNicknameValidationQuery } from './registration/signup-nickname-validation.query.js';
import { SignupSubmissionAdmissionService } from './registration/signup-submission-admission.service.js';
import { AccountIdentifierSourceRegistration } from './retention/account-identifier-source.registration.js';
import { AccountLifecycleRetentionTargetRegistration } from './retention/account-lifecycle-retention-targets.js';
import { SyntheticAccountService } from './synthetic-accounts/synthetic-account.service.js';

// Top account module: signup, account deletion and the synthetic account commands orchestrate the owner modules below it (accounts,
// auth, profiles, retention) in one transaction. Nothing below imports this module.
@Module({
  imports: [
    PrismaModule,
    SeasonsModule,
    AuthModule,
    DisplayIdentityModule,
    RetentionModule,
    DomainMetricDefinitionsModule.register(
      'account-lifecycle',
      ACCOUNT_LIFECYCLE_METRIC_DEFINITIONS,
    ),
  ],
  controllers: [RegistrationController, AccountDeletionController],
  providers: [
    AccountDeletionService,
    AccountIdentifierSourceRegistration,
    AccountLifecycleRetentionTargetRegistration,
    AuthRegistrationUseCases,
    AuthRegistrationMetricsService,
    SignupNicknameValidationAdmissionService,
    SignupNicknameValidationQuery,
    SignupSubmissionAdmissionService,
    SyntheticAccountService,
  ],
  exports: [AccountDeletionService, SyntheticAccountService],
})
export class AccountLifecycleModule {}
