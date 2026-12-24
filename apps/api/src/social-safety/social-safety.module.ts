import { Module } from '@nestjs/common';
import { BlockModule } from './blocks/block.module.js';
import { EnforcementNoticeModule } from './enforcements/enforcement-notice.module.js';
import { SafetyRecordModule } from './records/safety-record.module.js';
import { ReportModule } from './reports/report.module.js';

@Module({
  imports: [BlockModule, ReportModule, EnforcementNoticeModule, SafetyRecordModule],
  exports: [BlockModule, ReportModule, EnforcementNoticeModule, SafetyRecordModule],
})
export class SocialSafetyModule {}
