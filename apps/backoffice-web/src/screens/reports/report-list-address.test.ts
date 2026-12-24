import { describe, expect, it } from 'vitest';
import { backofficeReportQueueQuerySchema } from '@repo/shared/backoffice';
import { readReportListAddress, reportListHref, reportQueueQuery } from './report-list-address';

// The address of the report list and the API query it reads.

describe('readReportListAddress', () => {
  it.each([
    [{}, {}],
    [
      { status: 'IN_REVIEW', riskTier: 'HIGH', cursor: 'next' },
      { status: 'IN_REVIEW', riskTier: 'HIGH', cursor: 'next' },
    ],
    // An address nobody here wrote opens the default list instead of an error.
    [{ status: 'CLOSED' }, {}],
    [{ riskTier: 'URGENT', status: 'RESOLVED' }, {}],
    [{ purpose: 'x' }, {}],
  ])('reads %j as %j', (params, address) => {
    const read = readReportListAddress(params as Record<string, string>);
    expect(read).toEqual(address);
    expect(backofficeReportQueueQuerySchema.safeParse(reportQueueQuery(read)).success).toBe(true);
    expect(
      readReportListAddress(
        Object.fromEntries(new URL(reportListHref(read), 'http://localhost').searchParams),
      ),
    ).toEqual(address);
  });
});
