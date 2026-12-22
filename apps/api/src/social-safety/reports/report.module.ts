import { Module } from '@nestjs/common';
import { ChatModule } from '../../chat/chat.module.js';
import { NotificationsModule } from '../../notifications/notifications.module.js';
import { PrismaModule } from '../../platform/database/prisma.module.js';
import { BlockModule } from '../blocks/block.module.js';
import { RecordSeasonQuery } from '../queries/record-season.query.js';
import { ReportIntakeService } from './application/report-intake.service.js';
import { CreateReportCommand } from './commands/create-report.command.js';
import { ReportNotificationService } from './notifications/report-notification.service.js';
import { ReportPresenter } from './presenters/report.presenter.js';
import { ReportDetailQuery } from './queries/report-detail.query.js';
import { ReportListQuery } from './queries/report-list.query.js';
import { ReportAppealRepository } from './repositories/report-appeal.repository.js';
import { ReportRepository } from './repositories/report.repository.js';
import { ReportTargetContextResolver } from './resolvers/report-target-context.resolver.js';
import { ReportRetentionReferenceService } from './retention/report-retention-reference.service.js';
import { ReportController } from './report.controller.js';

@Module({
  imports: [PrismaModule, NotificationsModule, BlockModule, ChatModule],
  controllers: [ReportController],
  providers: [
    ReportIntakeService,
    CreateReportCommand,
    ReportListQuery,
    ReportDetailQuery,
    RecordSeasonQuery,
    ReportTargetContextResolver,
    ReportRepository,
    ReportAppealRepository,
    ReportNotificationService,
    ReportRetentionReferenceService,
    ReportPresenter,
  ],
  exports: [ReportRepository, RecordSeasonQuery],
})
export class ReportModule {}
