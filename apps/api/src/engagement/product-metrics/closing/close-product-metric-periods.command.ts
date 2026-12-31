import { Injectable } from '@nestjs/common';
import {
  addDays,
  SIGNUP_COHORT_LAST_WEEK,
  UNKNOWN_ENTRY_SOURCE,
  weekStartOf,
  type DatabaseProductMetricName,
  type ProductMetricPeriodKind,
} from '@repo/product-metrics-contract';
import { PrismaService } from '#platform/database/prisma.service.js';
import { formatKstDate, toDateColumn } from '#platform/time/kst-date.js';
import {
  countWithdrawnMembers,
  findSeenMembers,
  findSignedUpMembers,
  type TimeSpan,
} from '#user/members/activity/member-activity.query.js';
import { ProductMetricsCollection } from '../collection/product-metrics-collection.service.js';
import {
  NewBlockSourceRegistry,
  ReceivedReportSourceRegistry,
  SeasonCohortSourceRegistry,
} from '../ports/metric-sources.port.js';
import { firstDayToClose, periodsToClose, SETTLE_MS, spanOf } from './closing-plan.policy.js';
import {
  countRows,
  seasonCohortRows,
  signupCohortRows,
  totalRow,
  type ActiveMember,
  type CohortRow,
  type CountRow,
} from './metric-rows.policy.js';

export interface CloseProductMetricPeriodsResult {
  closedDays: number;
  closedWeeks: number;
}

interface EndedPeriod extends TimeSpan {
  /** The Korean day it starts on. */
  readonly startsOn: string;
}
interface EndedWeek extends EndedPeriod {
  readonly active: readonly ActiveMember[];
}
interface PeriodRows {
  readonly counts?: readonly CountRow[];
  readonly cohorts?: readonly CohortRow[];
}

const dayOf = (column: Date) => column.toISOString().slice(0, 10);

/**
 * Counts what the database knows once a day or a week has ended, and never again: a withdrawal or the deletion of old
 * login records later does not change it (docs/policies/operational-observability.md OO-R6). The row of the period and its
 * counts are written together, and a period that has its row is left alone.
 */
@Injectable()
export class CloseProductMetricPeriodsCommand {
  /** How each metric is counted. A metric of the contract without a read here does not compile. */
  private readonly dayReads: Record<
    DatabaseProductMetricName<'DATABASE_DAY'>,
    (day: EndedPeriod) => Promise<PeriodRows>
  >;
  private readonly weekReads: Record<
    DatabaseProductMetricName<'WEEK'>,
    (week: EndedWeek) => Promise<PeriodRows>
  >;

  constructor(
    private readonly prisma: PrismaService,
    private readonly collection: ProductMetricsCollection,
    reports: ReceivedReportSourceRegistry,
    blocks: NewBlockSourceRegistry,
    seasons: SeasonCohortSourceRegistry,
  ) {
    this.dayReads = {
      signed_up: async (day) => ({ counts: await this.countSignups(day) }),
    };
    this.weekReads = {
      member_active: ({ active }) =>
        Promise.resolve({ counts: countRows(active.map(({ campus }) => ({ CAMPUS: campus }))) }),
      member_stayed: async ({ startsOn, until, active }) => ({
        cohorts: [
          ...signupCohortRows(startsOn, await this.findSignupWeeks(startsOn), active),
          ...seasonCohortRows(
            startsOn,
            await seasons.findSeasonCohorts({
              firstDay: startsOn,
              lastDay: addDays(startsOn, 6),
              until,
            }),
            active,
          ),
        ],
      }),
      member_withdrew: async (week) => ({
        counts: totalRow(await countWithdrawnMembers(this.prisma, week)),
      }),
      report_received: async (week) => ({
        counts: totalRow(await reports.countReceivedReports(week)),
      }),
      member_blocked: async (week) => ({ counts: totalRow(await blocks.countNewBlocks(week)) }),
    };
  }

  async execute(now: Date): Promise<CloseProductMetricPeriodsResult> {
    const since = await this.collection.countingSince();
    const today = formatKstDate(now);
    if (since === null || today < since) {
      return { closedDays: 0, closedWeeks: 0 };
    }
    // Before anything that can fail: a visit cannot be counted later, so only a day this ran on has its row.
    await this.prisma.productMetricPeriod.createMany({
      data: [{ kind: 'VISIT_DAY', startsOn: toDateColumn(today), computedAt: now }],
      skipDuplicates: true,
    });

    const first = firstDayToClose(now, since);
    const [days, weeks] = await Promise.all([
      this.findClosed('DATABASE_DAY', first),
      this.findClosed('WEEK', first),
    ]);
    const toClose = periodsToClose(now, since, { days, weeks });
    for (const startsOn of toClose.days) {
      const day = { startsOn, ...spanOf(startsOn, 1) };
      await this.write('DATABASE_DAY', startsOn, now, await readAll(this.dayReads, day));
    }
    for (const startsOn of toClose.weeks) {
      const span = spanOf(startsOn, 7);
      const week = { startsOn, ...span, active: await this.findActive(startsOn, span) };
      await this.write('WEEK', startsOn, now, await readAll(this.weekReads, week));
    }
    return { closedDays: toClose.days.length, closedWeeks: toClose.weeks.length };
  }

  private async findClosed(kind: ProductMetricPeriodKind, first: string): Promise<Set<string>> {
    const rows = await this.prisma.productMetricPeriod.findMany({
      where: { kind, startsOn: { gte: toDateColumn(first) } },
      select: { startsOn: true },
    });
    return new Set(rows.map(({ startsOn }) => dayOf(startsOn)));
  }

  private async write(
    kind: ProductMetricPeriodKind,
    startsOn: string,
    now: Date,
    rows: Readonly<Record<string, PeriodRows>>,
  ): Promise<void> {
    const column = toDateColumn(startsOn);
    const metrics = Object.entries(rows);
    await this.prisma.runReadCommittedTransaction(async (tx) => {
      // The row of the period comes first: two runs at once wait here, and the second one finds it and writes nothing.
      const period = await tx.productMetricPeriod.createMany({
        data: [{ kind, startsOn: column, computedAt: now }],
        skipDuplicates: true,
      });
      if (period.count === 0) {
        return;
      }
      await tx.productMetricCount.createMany({
        data: metrics.flatMap(([metric, { counts = [] }]) =>
          counts.map((row) => ({ ...row, metric, startsOn: column })),
        ),
      });
      await tx.productMetricCohort.createMany({
        data: metrics.flatMap(([metric, { cohorts = [] }]) =>
          cohorts.map((row) => ({ ...row, metric, startsOn: column })),
        ),
      });
    });
  }

  private async countSignups({ from, until }: EndedPeriod): Promise<CountRow[]> {
    const members = await findSignedUpMembers(this.prisma, { from, until });
    const sources = await this.prisma.signupAttribution.findMany({
      // Written right after the signup, so one of the last minute can carry the time of the next day.
      where: { createdAt: { gte: from, lt: new Date(until.getTime() + SETTLE_MS) } },
      select: { userId: true, channel: true, promotionLinkId: true },
    });
    const sourceOf = new Map(sources.map((source) => [source.userId, source]));
    return countRows(
      members.map(({ userId, campus }) => {
        const source = sourceOf.get(userId);
        return {
          CHANNEL: source?.channel ?? UNKNOWN_ENTRY_SOURCE.channel,
          LINK: source?.promotionLinkId ?? null,
          CAMPUS: campus,
        };
      }),
    );
  }

  private async findActive(week: string, span: TimeSpan): Promise<ActiveMember[]> {
    const members = await findSeenMembers(this.prisma, span);
    const sources = await this.prisma.signupAttribution.findMany({
      where: { createdAt: { gte: spanOf(oldestSignupWeek(week), 1).from } },
      select: { userId: true, channel: true },
    });
    const channelOf = new Map(sources.map(({ userId, channel }) => [userId, channel]));
    return members.map((member) => ({
      ...member,
      channel: channelOf.get(member.userId) ?? UNKNOWN_ENTRY_SOURCE.channel,
    }));
  }

  /** The members each signup week started with. A week with a day that was not counted has no true start and is left out. */
  private async findSignupWeeks(week: string): Promise<(CountRow & { signupWeek: string })[]> {
    const startsOn = {
      gte: toDateColumn(oldestSignupWeek(week)),
      lte: toDateColumn(addDays(week, 6)),
    };
    const [closedDays, sums] = await Promise.all([
      this.prisma.productMetricPeriod.findMany({
        where: { kind: 'DATABASE_DAY', startsOn },
        select: { startsOn: true },
      }),
      this.prisma.productMetricCount.findMany({ where: { metric: 'signed_up', startsOn } }),
    ]);
    const daysClosed = new Map<string, number>();
    for (const { startsOn: day } of closedDays) {
      const signupWeek = weekStartOf(dayOf(day));
      daysClosed.set(signupWeek, (daysClosed.get(signupWeek) ?? 0) + 1);
    }
    const weeks = new Map<string, CountRow & { signupWeek: string }>();
    for (const { startsOn: day, axis, value, count } of sums) {
      const signupWeek = weekStartOf(dayOf(day));
      if (daysClosed.get(signupWeek) !== 7) continue;
      const key = [signupWeek, axis, value].join(' ');
      weeks.set(key, {
        signupWeek,
        axis: axis as CountRow['axis'],
        value,
        count: (weeks.get(key)?.count ?? 0) + count,
      });
    }
    return [...weeks.values()];
  }
}

function oldestSignupWeek(week: string): string {
  return addDays(week, -7 * SIGNUP_COHORT_LAST_WEEK);
}

async function readAll<Period>(
  reads: Readonly<Record<string, (period: Period) => Promise<PeriodRows>>>,
  period: Period,
): Promise<Record<string, PeriodRows>> {
  const rows: Record<string, PeriodRows> = {};
  // One after another: this runs beside the requests of members and may take its time.
  for (const [metric, read] of Object.entries(reads)) rows[metric] = await read(period);
  return rows;
}
