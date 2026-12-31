import { productMetricsResponseSchema } from '@repo/product-metrics-contract';
import { metricsQuery, readMetricsAddress } from '@/screens/product-metrics/metrics-address';
import { MetricsScreen } from '@/screens/product-metrics/MetricsScreen';
import { readBackoffice } from '@/server/backoffice-read';
import { flatSearchParams, toSearchParams } from '@/server/page-query';
import { hasPermission, requireFullSession } from '@/server/session';
import { Forbidden } from '@/ui/Forbidden';

export default async function ProductMetricsPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await requireFullSession();
  if (!hasPermission(session, 'admin:metrics:read')) return <Forbidden title="제품 분석" />;
  const address = readMetricsAddress(flatSearchParams(await searchParams));
  const report = await readBackoffice(
    '/product-metrics',
    productMetricsResponseSchema,
    toSearchParams(metricsQuery(address)),
  );
  if (report.kind === 'forbidden') return <Forbidden title="제품 분석" />;
  return <MetricsScreen report={report.data} address={address} />;
}
