import type { Prisma } from '@repo/database/client';
import type {
  ProductMetricName,
  ProductMetricPeriodKind,
  ProductMetricsQuery,
  ProductMetricsResponse,
} from '@repo/product-metrics-contract';
import type { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { koreanToday } from './korean-day.js';
import type { Clock } from '#platform/time/clock.js';
import { planReport, type ReportPlan, type StoredSeason } from './report-plan-policy.js';
import { buildReport, memberSplit, STAYED_WEEKS } from './report-policy.js';

const column = (day: string) => new Date(day);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** Reads the stored sums a report needs (README §19). What they mean is decided in the two policies beside it. */
export class ProductMetricsReportService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly clock: Clock,
  ) {}

  async read(query: ProductMetricsQuery): Promise<ProductMetricsResponse> {
    const [counted, seasons] = await Promise.all([this.findCounted(), this.findSeasons()]);
    const plan = planReport(query, koreanToday(this.clock), counted, seasons);
    const [counts, cohorts] = await Promise.all([
      this.findCounts(query, plan),
      this.findCohorts(query, plan),
    ]);
    return buildReport(query, plan, { counted, counts, cohorts, seasons });
  }

  private async findCounted() {
    const rows = await this.prisma.productMetricPeriod.findMany({
      select: { kind: true, startsOn: true },
    });
    const of = (kind: ProductMetricPeriodKind) =>
      new Set(rows.filter((row) => row.kind === kind).map(({ startsOn }) => dayOf(startsOn)));
    return {
      VISIT_DAY: of('VISIT_DAY'),
      DATABASE_DAY: of('DATABASE_DAY'),
      WEEK: of('WEEK'),
    } satisfies Record<ProductMetricPeriodKind, ReadonlySet<string>>;
  }

  private async findSeasons(): Promise<StoredSeason[]> {
    const rows = await this.prisma.season.findMany({
      select: {
        id: true,
        name: true,
        campusCode: true,
        academicYear: true,
        semester: true,
        matchingStartDate: true,
        seasonEndDate: true,
      },
    });
    return rows.map(({ campusCode, matchingStartDate, seasonEndDate, ...season }) => ({
      ...season,
      campus: campusCode,
      matchingStartsOn: dayOf(matchingStartDate),
      endsOn: dayOf(seasonEndDate),
    }));
  }

  private async findCounts(query: ProductMetricsQuery, plan: ReportPlan) {
    if (plan.days === null) return [];
    const first = [plan.days.startsOn, ...plan.weeks].toSorted()[0]!;
    const active: ProductMetricName = 'member_active';
    const wanted: Prisma.ProductMetricCountWhereInput[] = [
      { startsOn: { gte: column(first), lte: column(plan.days.endsOn) } },
    ];
    if (plan.previousDays !== null) {
      const { startsOn, endsOn } = plan.previousDays;
      wanted.push({ axis: 'ALL', startsOn: { gte: column(startsOn), lte: column(endsOn) } });
    }
    if (plan.previousSeasonWeeks.size > 0) {
      const [axis, value] = memberSplit(query.campus);
      const startsOn = { in: [...plan.previousSeasonWeeks.values()].map(column) };
      wanted.push({ metric: active, axis, value, startsOn });
    }
    const rows = await this.prisma.productMetricCount.findMany({ where: { OR: wanted } });
    return rows.map((row) => ({ ...row, startsOn: dayOf(row.startsOn) }));
  }

  private async findCohorts(query: ProductMetricsQuery, plan: ReportPlan) {
    const [axis, value] = memberSplit(query.campus);
    const rows = await this.prisma.productMetricCohort.findMany({
      where: {
        OR: [
          { cohortKind: 'SEASON' },
          { cohortKind: 'SIGNUP_WEEK', axis, value, cohort: { in: [...plan.weeks] } },
          {
            cohortKind: 'SIGNUP_WEEK',
            weeksLater: STAYED_WEEKS,
            startsOn: { in: plan.weeks.map(column) },
            OR: [{ axis, value }, { axis: 'CHANNEL' }],
          },
        ],
      },
    });
    return rows.map((row) => ({ ...row, startsOn: dayOf(row.startsOn) }));
  }
}
