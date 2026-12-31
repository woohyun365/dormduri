import { describe, expect, it } from 'vitest';
import { firstDayToClose, periodsToClose, spanOf } from './closing-plan.policy.js';

const kst = (day: string, time: string) => new Date(`${day}T${time}+09:00`);
const nothingClosed = { days: new Set<string>(), weeks: new Set<string>() };

describe('spanOf', () => {
  it('runs from one Korean midnight up to another', () => {
    expect(spanOf('2027-01-04', 7)).toEqual({
      from: kst('2027-01-04', '00:00:00'),
      until: kst('2027-01-11', '00:00:00'),
    });
  });
});

describe('periodsToClose', () => {
  it('waits an hour after a day ends, for what is still written late', () => {
    const daysAt = (time: string) =>
      periodsToClose(kst('2027-01-06', time), '2027-01-04', nothingClosed).days;

    expect(daysAt('00:59:59')).toEqual(['2027-01-04']);
    expect(daysAt('01:00:00')).toEqual(['2027-01-04', '2027-01-05']);
  });

  it('closes a week an hour after its Sunday ends', () => {
    const weeksAt = (time: string) =>
      periodsToClose(kst('2027-01-11', time), '2027-01-04', nothingClosed).weeks;

    expect(weeksAt('00:59:59')).toEqual([]);
    expect(weeksAt('01:00:00')).toEqual(['2027-01-04']);
  });

  it('counts the days of the week the counting starts in, and only the weeks after it', () => {
    const plan = periodsToClose(kst('2027-01-11', '12:00:00'), '2027-01-01', nothingClosed);

    expect(plan.days[0]).toBe('2027-01-01');
    expect(plan.days).toHaveLength(10);
    expect(plan.weeks).toEqual(['2027-01-04']);
  });

  it('leaves out what is counted already', () => {
    expect(
      periodsToClose(kst('2027-01-18', '12:00:00'), '2027-01-04', {
        days: new Set(['2027-01-04', '2027-01-06']),
        weeks: new Set(['2027-01-04']),
      }),
    ).toEqual({
      days: [
        '2027-01-05',
        ...['07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17'].map(
          (day) => `2027-01-${day}`,
        ),
      ],
      weeks: ['2027-01-11'],
    });
  });

  it('makes up missed periods for twelve weeks and never before the policy', () => {
    const now = kst('2027-07-01', '12:00:00');

    expect(firstDayToClose(now, '2027-01-01')).toBe('2027-04-08');
    expect(firstDayToClose(now, '2027-06-20')).toBe('2027-06-20');
  });
});
