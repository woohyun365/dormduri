import type { ProductMetricPeriodKind } from '@repo/product-metrics-contract';
import type { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import type { CountedPeriods } from './report-plan-policy.js';

export const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** Every period that was counted. What has no row here was not, which is not the same as zero. */
export async function readCountedPeriods(prisma: BackofficeRuntimePrisma): Promise<CountedPeriods> {
  const rows = await prisma.productMetricPeriod.findMany({
    select: { kind: true, startsOn: true },
  });
  const of = (kind: ProductMetricPeriodKind) =>
    new Set(rows.filter((row) => row.kind === kind).map(({ startsOn }) => dayOf(startsOn)));
  return { VISIT_DAY: of('VISIT_DAY'), DATABASE_DAY: of('DATABASE_DAY'), WEEK: of('WEEK') };
}
