import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import {
  NOTIFICATION_SUBJECT_READERS,
  type NotificationReportName,
  type NotificationReportRef,
  type NotificationSubjectReaderRegistry,
} from '#engagement/notifications/application/ports/notification-subject-reader.port.js';
import { toReportTargetLabel } from '../presenters/report.presenter.js';
import { ReportTargetNameQuery } from '../queries/report-target-name.query.js';
import { ReportRepository } from '../repositories/report.repository.js';

/**
 * Registers the reader of the report names the inbox shows (docs/policies/notification-inbox.md NI-R14): the kind and the
 * name the member's own report list has, and nothing else of the report.
 */
@Injectable()
export class ReportNotificationNameRegistration implements OnModuleInit {
  constructor(
    @Inject(NOTIFICATION_SUBJECT_READERS)
    private readonly registry: NotificationSubjectReaderRegistry,
    private readonly repository: ReportRepository,
    private readonly targetNameQuery: ReportTargetNameQuery,
  ) {}

  onModuleInit(): void {
    this.registry.registerReportNames((refs) => this.read(refs));
  }

  private async read(
    refs: readonly NotificationReportRef[],
  ): Promise<Map<string, NotificationReportName>> {
    const asked = new Set(refs.map((ref) => `${ref.recipientUserId} ${ref.reportId}`));
    const records = await this.repository.findTargetsByIds([
      ...new Set(refs.map((ref) => ref.reportId)),
    ]);
    const own = records.filter((record) => asked.has(`${record.reporterUserId} ${record.id}`));
    const names = await this.targetNameQuery.findByReport(own);
    return new Map(
      own.map(({ id, targetType }) => [
        id,
        { targetType, targetLabel: toReportTargetLabel(targetType, names.get(id)) },
      ]),
    );
  }
}
