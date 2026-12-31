import { Injectable } from '@nestjs/common';
import { NewBlockSourceRegistry } from '#engagement/product-metrics/ports/metric-sources.port.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { findUncountedAccountIds } from '#user/members/activity/member-activity.query.js';

/** Counts the blocks members made, for the product metrics. A carried block was made before (IE-R10), so it is left out. */
@Injectable()
export class NewBlockCountRegistration {
  constructor(sources: NewBlockSourceRegistry, prisma: PrismaService) {
    sources.register({
      countNewBlocks: async ({ from, until }) =>
        prisma.userBlock.count({
          where: {
            blockedAt: { gte: from, lt: until },
            carriedFromBlockId: null,
            blockerUserId: { notIn: await findUncountedAccountIds(prisma) },
          },
        }),
    });
  }
}
