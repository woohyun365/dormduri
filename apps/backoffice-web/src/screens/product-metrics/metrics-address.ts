import {
  productMetricsQuerySchema,
  type ProductMetricsQuery,
} from '@repo/product-metrics-contract';

/** What the page shows is its address: the range, the campus and the kind of cohort. */
export type MetricsAddress = ProductMetricsQuery & { readonly cohort: 'WEEK' | 'SEASON' };

const { range, campus } = productMetricsQuerySchema.shape;

/** A value outside the lists reads as its first choice. */
export function readMetricsAddress(query: Readonly<Record<string, string>>): MetricsAddress {
  return {
    range: range.catch('FOUR_WEEKS').parse(query.range),
    campus: campus.catch(undefined).parse(query.campus),
    cohort: query.cohort === 'SEASON' ? 'SEASON' : 'WEEK',
  };
}

export function metricsQuery({ range, campus }: ProductMetricsQuery): Record<string, string> {
  return { range, ...(campus ? { campus } : {}) };
}

export function metricsHref(address: MetricsAddress) {
  return {
    pathname: '/insights/metrics' as const,
    query: {
      ...metricsQuery(address),
      ...(address.cohort === 'SEASON' ? { cohort: address.cohort } : {}),
    },
  };
}
