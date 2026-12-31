import { Injectable } from '@nestjs/common';
import { ReceivedReportSourceRegistry } from '#engagement/product-metrics/ports/metric-sources.port.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { findUncountedAccountIds } from '#user/members/activity/member-activity.query.js';

/** Counts the reports members sent, for the product metrics. A report keeps its sender's id without a relation. */
@Injectable()
export class ReceivedReportCountRegistration {
  constructor(sources: ReceivedReportSourceRegistry, prisma: PrismaService) {
    sources.register({
      countReceivedReports: async ({ from, until }) =>
        prisma.reportCase.count({
          where: {
            receivedAt: { gte: from, lt: until },
            reporterUserId: { notIn: await findUncountedAccountIds(prisma) },
          },
        }),
    });
  }
}
