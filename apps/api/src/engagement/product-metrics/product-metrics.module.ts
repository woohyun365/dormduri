import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { DomainMetricDefinitionsModule } from '#platform/observability/metrics/domain-metric-definitions.module.js';
import { AccountDeletionPortsModule } from '#user/account-lifecycle/ports/account-deletion-ports.module.js';
import { CloseProductMetricPeriodsCommand } from './closing/close-product-metric-periods.command.js';
import { ProductMetricsCollection } from './collection/product-metrics-collection.service.js';
import { PRODUCT_METRICS_METRIC_DEFINITIONS } from './observability/product-metrics-metric.definitions.js';
import { ProductMetricsMetricsService } from './observability/product-metrics-metrics.service.js';
import { MetricSourcePortsModule } from './ports/metric-source-ports.module.js';
import { CountEntrySignalCommand } from './signals/count-entry-signal.command.js';
import { EntrySignalController } from './signals/entry-signal.controller.js';
import { RefusedEntrySignalMiddleware } from './signals/refused-entry-signal.middleware.js';
import { SignupSourceRegistration } from './signup-source/signup-source.registration.js';

@Module({
  imports: [
    PrismaModule,
    AccountDeletionPortsModule,
    MetricSourcePortsModule,
    DomainMetricDefinitionsModule.register('product-metrics', PRODUCT_METRICS_METRIC_DEFINITIONS),
  ],
  controllers: [EntrySignalController],
  providers: [
    ProductMetricsCollection,
    ProductMetricsMetricsService,
    CountEntrySignalCommand,
    SignupSourceRegistration,
    CloseProductMetricPeriodsCommand,
  ],
  exports: [CloseProductMetricPeriodsCommand],
})
export class ProductMetricsModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RefusedEntrySignalMiddleware).forRoutes(EntrySignalController);
  }
}
