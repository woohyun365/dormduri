import { describe, expect, it } from 'vitest';
import { metricsHref, metricsQuery, readMetricsAddress } from './metrics-address';

describe('the address of 제품 분석', () => {
  it('reads back what it wrote', () => {
    const address = { range: 'SEASON', campus: 'DOGYE', cohort: 'SEASON' } as const;
    expect(readMetricsAddress(metricsHref(address).query)).toEqual(address);
  });

  it('opens the last four weeks of all campuses for an address nobody wrote', () => {
    const first = { range: 'FOUR_WEEKS', campus: undefined, cohort: 'WEEK' };
    expect(readMetricsAddress({})).toEqual(first);
    expect(readMetricsAddress({ range: 'YEAR', campus: 'SEOUL', cohort: 'x' })).toEqual(first);
  });

  it('asks the API for the range and the campus only', () => {
    expect(metricsQuery(readMetricsAddress({ cohort: 'SEASON' }))).toEqual({ range: 'FOUR_WEEKS' });
  });
});
