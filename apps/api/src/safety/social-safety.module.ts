import { Module } from '@nestjs/common';
import { AccountDeletionPortsModule } from '#user/account-lifecycle/ports/account-deletion-ports.module.js';
import { BlockModule } from './blocks/block.module.js';
import { EnforcementNoticeModule } from './enforcements/enforcement-notice.module.js';
import { SafetyRecordModule } from './records/safety-record.module.js';
import { ReportModule } from './reports/report.module.js';
import { SafetyAccountDeletionSourcesRegistration } from './retention/account-deletion-sources.registration.js';

@Module({
  imports: [
    BlockModule,
    ReportModule,
    EnforcementNoticeModule,
    SafetyRecordModule,
    AccountDeletionPortsModule,
  ],
  providers: [SafetyAccountDeletionSourcesRegistration],
  exports: [BlockModule, ReportModule, EnforcementNoticeModule, SafetyRecordModule],
})
export class SocialSafetyModule {}
