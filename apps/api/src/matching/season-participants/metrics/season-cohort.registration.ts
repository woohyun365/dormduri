import { Injectable } from '@nestjs/common';
import { SeasonCohortSourceRegistry } from '#engagement/product-metrics/ports/metric-sources.port.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { toDateColumn } from '#platform/time/kst-date.js';
import { findUncountedAccountIds } from '#user/members/activity/member-activity.query.js';

/**
 * Tells the product metrics who registered for the seasons a week belongs to. Withdrawing from the season or the service
 * leaves the registration time, so such a member stays in the cohort.
 */
@Injectable()
export class SeasonCohortRegistration {
  constructor(sources: SeasonCohortSourceRegistry, prisma: PrismaService) {
    sources.register({
      findSeasonCohorts: async ({ firstDay, lastDay, registered }) => {
        const uncountedAccountIds = await findUncountedAccountIds(prisma);
        const seasons = await prisma.season.findMany({
          where: {
            matchingStartDate: { lte: toDateColumn(lastDay) },
            seasonEndDate: { gte: toDateColumn(firstDay) },
          },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            matchingStartDate: true,
            participants: {
              where: {
                registeredAt: { gte: registered.from, lt: registered.until },
                userId: { notIn: uncountedAccountIds },
              },
              select: { userId: true },
            },
          },
        });
        return seasons.map(({ id, matchingStartDate, participants }) => ({
          seasonId: id,
          matchingStartsOn: matchingStartDate.toISOString().slice(0, 10),
          memberIds: participants.map(({ userId }) => userId),
        }));
      },
    });
  }
}
