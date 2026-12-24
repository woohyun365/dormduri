import type { Route } from 'next';
import { z } from 'zod';
import {
  backofficeReportStatusSchema,
  operationsReportRiskTierSchema,
  type BackofficeReportQueueQuery,
} from '@repo/shared/backoffice';

/** What the report list keeps in its address. Without a status it shows the open reports, the highest risk first. */
const listAddressSchema = z.object({
  status: backofficeReportStatusSchema.optional(),
  riskTier: operationsReportRiskTierSchema.optional(),
  cursor: z.string().min(1).max(512).optional(),
});

export type ReportListAddress = z.infer<typeof listAddressSchema>;

/** An address the list does not know opens the default list. */
export function readReportListAddress(params: Record<string, string>): ReportListAddress {
  const parsed = listAddressSchema.safeParse(params);
  return parsed.success ? parsed.data : {};
}

export function reportQueueQuery(address: ReportListAddress): Partial<BackofficeReportQueueQuery> {
  return address;
}

export function reportListHref({ status, riskTier, cursor }: ReportListAddress): Route {
  const query = new URLSearchParams({
    ...(status ? { status } : {}),
    ...(riskTier ? { riskTier } : {}),
    ...(cursor ? { cursor } : {}),
  }).toString();
  return (query ? `/reports?${query}` : '/reports') as Route;
}
