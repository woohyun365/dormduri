import { Module } from '@nestjs/common';
import { NotificationsModule } from '#engagement/notifications/notifications.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { ProfileSafetyPortsModule } from '#user/profiles/ports/profile-safety-ports.module.js';
import { MemberAppealQuery } from '../queries/member-appeal.query.js';
import { RecordSeasonQuery } from '../queries/record-season.query.js';
import { EnforcementNoticeService } from './application/enforcement-notice.service.js';
import { EnforcementNoticeController } from './enforcement-notice.controller.js';
import { EnforcementNotificationMailRegistration } from './notifications/enforcement-notification-mail.registration.js';
import { EnforcementNoticePresenter } from './presenters/enforcement-notice.presenter.js';
import { EnforcementNoticeDetailQuery } from './queries/enforcement-notice-detail.query.js';
import { EnforcementNoticeListQuery } from './queries/enforcement-notice-list.query.js';
import { NicknameMeasureRegistration } from './queries/nickname-measure.registration.js';
import { EnforcementNoticeRepository } from './repositories/enforcement-notice.repository.js';

@Module({
  imports: [PrismaModule, NotificationsModule, ProfileSafetyPortsModule],
  controllers: [EnforcementNoticeController],
  providers: [
    EnforcementNoticeService,
    EnforcementNoticeListQuery,
    EnforcementNoticeDetailQuery,
    MemberAppealQuery,
    RecordSeasonQuery,
    EnforcementNoticeRepository,
    EnforcementNoticePresenter,
    EnforcementNotificationMailRegistration,
    NicknameMeasureRegistration,
  ],
  exports: [EnforcementNoticeRepository],
})
export class EnforcementNoticeModule {}
