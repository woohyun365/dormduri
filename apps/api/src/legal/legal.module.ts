import { Module } from '@nestjs/common';
import { PrismaModule } from '../platform/database/prisma.module.js';
import { DomainMetricDefinitionsModule } from '../platform/observability/metrics/domain-metric-definitions.module.js';
import { LegalService } from './application/legal.service.js';
import { LegalReconsentCommand } from './commands/legal-reconsent.command.js';
import { LegalRevisionNoticeCommand } from './commands/legal-revision-notice.command.js';
import { LegalConsentController } from './legal-consent.controller.js';
import { LegalController } from './legal.controller.js';
import { LEGAL_METRIC_DEFINITIONS } from './observability/legal-metric.definitions.js';
import { ReconsentCompletionPortModule } from './ports/reconsent-completion-port.module.js';
import { LegalDocumentQuery } from './queries/legal-document.query.js';
import { LegalPublishedVersionReader } from './queries/legal-published-version.reader.js';
import { LegalDocumentRepository } from './repositories/legal-document.repository.js';

@Module({
  imports: [
    PrismaModule,
    ReconsentCompletionPortModule,
    DomainMetricDefinitionsModule.register('legal', LEGAL_METRIC_DEFINITIONS),
  ],
  controllers: [LegalController, LegalConsentController],
  providers: [
    LegalService,
    LegalDocumentQuery,
    LegalPublishedVersionReader,
    LegalDocumentRepository,
    LegalReconsentCommand,
    LegalRevisionNoticeCommand,
  ],
  // The lifecycle sweep runs the revision notice (it passes the auth mail outbox in). The port goes out with the module
  // that calls it, so whatever assembles legal can register the implementation.
  exports: [LegalRevisionNoticeCommand, ReconsentCompletionPortModule],
})
export class LegalModule {}
