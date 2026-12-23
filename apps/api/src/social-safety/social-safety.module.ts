import { Module } from '@nestjs/common';
import { BlockModule } from './blocks/block.module.js';
import { BookmarkModule } from './bookmarks/bookmark.module.js';
import { EnforcementNoticeModule } from './enforcements/enforcement-notice.module.js';
import { SafetyRecordModule } from './records/safety-record.module.js';
import { ReportModule } from './reports/report.module.js';

@Module({
  imports: [BookmarkModule, BlockModule, ReportModule, EnforcementNoticeModule, SafetyRecordModule],
  exports: [BookmarkModule, BlockModule, ReportModule, EnforcementNoticeModule, SafetyRecordModule],
})
export class SocialSafetyModule {}
