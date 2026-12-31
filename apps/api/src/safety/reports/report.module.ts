import { Module } from '@nestjs/common';
import { ChatModule } from '#matching/chat/chat.module.js';
import { NotificationsModule } from '#engagement/notifications/notifications.module.js';
import { MetricSourcePortsModule } from '#engagement/product-metrics/ports/metric-source-ports.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { BlockModule } from '../blocks/block.module.js';
import { MemberAppealQuery } from '../queries/member-appeal.query.js';
import { RecordSeasonQuery } from '../queries/record-season.query.js';
import { ReportIntakeService } from './application/report-intake.service.js';
import { CreateReportCommand } from './commands/create-report.command.js';
import { ReceivedReportCountRegistration } from './metrics/received-report-count.registration.js';
import { ReportNotificationNameRegistration } from './notifications/report-notification-name.registration.js';
import { ReportNotificationService } from './notifications/report-notification.service.js';
import { ReportPresenter } from './presenters/report.presenter.js';
import { ReportDetailQuery } from './queries/report-detail.query.js';
import { ReportListQuery } from './queries/report-list.query.js';
import { ReportTargetNameQuery } from './queries/report-target-name.query.js';
import { ReportRepository } from './repositories/report.repository.js';
import { ReportTargetContextResolver } from './resolvers/report-target-context.resolver.js';
import { ReportRetentionReferenceService } from './retention/report-retention-reference.service.js';
import { ReportController } from './report.controller.js';

@Module({
  imports: [PrismaModule, MetricSourcePortsModule, NotificationsModule, BlockModule, ChatModule],
  controllers: [ReportController],
  providers: [
    ReportIntakeService,
    CreateReportCommand,
    ReportListQuery,
    ReportDetailQuery,
    ReportTargetNameQuery,
    RecordSeasonQuery,
    ReportTargetContextResolver,
    ReportRepository,
    MemberAppealQuery,
    ReportNotificationService,
    ReportNotificationNameRegistration,
    ReportRetentionReferenceService,
    ReportPresenter,
    ReceivedReportCountRegistration,
  ],
  exports: [ReportRepository, RecordSeasonQuery],
})
export class ReportModule {}
