import { describe, expect, it } from 'vitest';
import { recordAddress, toRecordFilter, yearChoices } from './recordFilter';

const read = (query: string) => toRecordFilter(new URLSearchParams(query));

describe('what the address of the records picks', () => {
  it.each([
    ['', { kind: 'all', year: null }],
    ['kind=reports', { kind: 'reports', year: null }],
    ['year=2026', { kind: 'all', year: 2026 }],
    ['kind=measures&year=2026', { kind: 'measures', year: 2026 }],
  ] as const)('is the same after it is written and read again (%s)', (query, filter) => {
    expect(read(query)).toEqual(filter);
    expect(recordAddress('/account/records', filter)).toBe(
      query ? `/account/records?${query}` : '/account/records',
    );
  });

  it.each([
    'kind=warnings',
    'kind=',
    'year=',
    'year=26',
    'year=1999',
    'year=3000',
    'year=20260',
    'year=2026.5',
  ])('reads what it does not know as no pick (%s)', (query) =>
    expect(read(query)).toEqual({ kind: 'all', year: null }),
  );
});

describe('the years to choose from', () => {
  it.each([
    ['none without a record', [], null, []],
    ['none while every record is of one year', [2026], null, []],
    ['all of them, latest first', [2025, 2027], null, [2027, 2025]],
    ['the only one while it is picked', [2026], 2026, [2026]],
    ['a picked one without a record among them', [2027, 2025], 2026, [2027, 2026, 2025]],
  ])('are %s', (_what, years, picked, choices) => {
    expect(yearChoices(years, picked)).toEqual(choices);
  });
});
