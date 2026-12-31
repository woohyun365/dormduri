import { Module } from '@nestjs/common';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { AuditModule } from '#operator/audit/audit.module.js';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { Clock } from '#platform/time/clock.js';
import { ProductMetricsReportService } from './product-metrics-report.service.js';
import { ProductMetricsController } from './product-metrics.controller.js';
import { PromotionLinksController } from './promotion-links.controller.js';
import { PromotionLinksService } from './promotion-links.service.js';

/** How many came, signed up and stayed, and the links that brought them (README §19). */
@Module({
  imports: [AuditModule],
  controllers: [ProductMetricsController, PromotionLinksController],
  providers: [
    {
      provide: ProductMetricsReportService,
      useFactory: (prisma: BackofficeRuntimePrisma, clock: Clock) =>
        new ProductMetricsReportService(prisma, clock),
      inject: [BackofficeRuntimePrisma, Clock],
    },
    {
      provide: PromotionLinksService,
      useFactory: (prisma: BackofficeRuntimePrisma, audit: AdminAuditWriter, clock: Clock) =>
        new PromotionLinksService(prisma, audit, clock),
      inject: [BackofficeRuntimePrisma, AdminAuditWriter, Clock],
    },
  ],
})
export class ProductMetricsModule {}
