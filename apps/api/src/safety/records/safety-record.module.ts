import { Module } from '@nestjs/common';
import { EnforcementNoticeModule } from '../enforcements/enforcement-notice.module.js';
import { ReportModule } from '../reports/report.module.js';
import { SafetyRecordSummaryQuery } from './queries/safety-record-summary.query.js';
import { SafetyRecordYearsQuery } from './queries/safety-record-years.query.js';
import { SafetyRecordController } from './safety-record.controller.js';

@Module({
  imports: [ReportModule, EnforcementNoticeModule],
  controllers: [SafetyRecordController],
  providers: [SafetyRecordSummaryQuery, SafetyRecordYearsQuery],
})
export class SafetyRecordModule {}
