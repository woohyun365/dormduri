import { Module, type DynamicModule } from '@nestjs/common';
import { AccessControlModule } from '#operator/access-control/access-control.module.js';
import { AdminIdentityModule } from '#operator/admin-identity/admin-identity.module.js';
import { AppealsModule } from '#safety/appeals/appeals.module.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import { FaqModule } from '#engagement/faq/faq.module.js';
import { HealthController } from '#platform/health/health.controller.js';
import { LegalModule } from '#compliance/legal/legal.module.js';
import { MemberFeedbackModule } from '#engagement/member-feedback/member-feedback.module.js';
import { ModerationModule } from '#moderation/moderation.module.js';
import { NoticesModule } from '#engagement/notices/notices.module.js';
import { OperationsModule } from '#operations/operations.module.js';
import {
  MetricsController,
  MetricsTokenGuard,
} from '#platform/observability/metrics.controller.js';
import { PlatformModule, type PlatformOptions } from '#platform/platform.module.js';
import { ProductMetricsModule } from '#engagement/product-metrics/product-metrics.module.js';
import { ReportsModule } from '#safety/reports/reports.module.js';
import { RetentionModule } from '#compliance/retention/retention.module.js';
import { SanctionsModule } from '#safety/sanctions/sanctions.module.js';
import { SupportModule } from '#engagement/support/support.module.js';
import { UsersModule } from '#user/users/users.module.js';

@Module({})
export class BackofficeAppModule {
  static register(options: PlatformOptions): DynamicModule {
    return {
      module: BackofficeAppModule,
      imports: [
        PlatformModule.register(options),
        AuditModule,
        AdminIdentityModule,
        AccessControlModule,
        AppealsModule,
        FaqModule,
        LegalModule,
        MemberFeedbackModule,
        ModerationModule,
        NoticesModule,
        OperationsModule,
        ProductMetricsModule,
        ReportsModule,
        RetentionModule,
        SanctionsModule,
        SupportModule,
        UsersModule,
      ],
      controllers: [HealthController, MetricsController],
      providers: [MetricsTokenGuard],
    };
  }
}
