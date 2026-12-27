import { describe, expect, it } from 'vitest';
import { memberFeedbackResponseSchema } from '@repo/shared/backoffice';

const period = {
  startsOn: '2027-01-01',
  endsOn: '2027-02-28',
  total: 27,
  choices: [
    { choice: 'NO_LONGER_NEEDED', count: 12 },
    { choice: 'NOT_CHOSEN', count: 8 },
  ],
  smallChoicesTotal: 7,
};
const survey = {
  survey: 'WITHDRAWAL',
  question: 'REASON',
  collecting: true,
  periods: [period],
};

const accepts = (value: unknown) => memberFeedbackResponseSchema.safeParse(value).success;
const withPeriod = (changed: Record<string, unknown>) =>
  accepts({ surveys: [{ ...survey, periods: [{ ...period, ...changed }] }] });

describe('member feedback contract', () => {
  it('reads the ended periods of a survey and one that is still collecting', () => {
    const response = { surveys: [survey, { ...survey, survey: 'LATER_SURVEY', periods: [] }] };
    expect(memberFeedbackResponseSchema.parse(response)).toEqual(response);
  });

  it('reads a period with no small choice and one with small choices only', () => {
    expect(withPeriod({ total: 20, smallChoicesTotal: null })).toBe(true);
    expect(withPeriod({ total: 10, choices: [], smallChoicesTotal: 10 })).toBe(true);
  });

  it.each([
    [
      'a choice below five answers',
      {
        total: 23,
        choices: [
          { choice: 'NO_LONGER_NEEDED', count: 12 },
          { choice: 'NOT_CHOSEN', count: 4 },
        ],
      },
    ],
    ['a sum of small choices below five', { total: 24, smallChoicesTotal: 4 }],
    [
      'a period below ten answers',
      { total: 9, choices: [{ choice: 'NOT_CHOSEN', count: 9 }], smallChoicesTotal: null },
    ],
    ['counts that do not add up to the total', { total: 28 }],
    [
      'a choice named twice',
      {
        choices: [
          { choice: 'NOT_CHOSEN', count: 12 },
          { choice: 'NOT_CHOSEN', count: 8 },
        ],
      },
    ],
    ['a period that ends before it starts', { endsOn: '2026-12-31' }],
    ['who answered', { userIds: ['user-1'] }],
  ])('refuses %s', (_, changed) => {
    expect(withPeriod(changed)).toBe(false);
  });

  it.each(['한 줄 의견', 'no_longer_needed', 'member@school.test', ''])(
    'refuses %j where a code belongs',
    (text) => {
      const [first, ...others] = period.choices;
      expect(withPeriod({ choices: [{ ...first, choice: text }, ...others] })).toBe(false);
      expect(accepts({ surveys: [{ ...survey, survey: text }] })).toBe(false);
      expect(accepts({ surveys: [{ ...survey, question: text }] })).toBe(false);
    },
  );

  it('refuses an unknown field at every level', () => {
    const [first, ...others] = period.choices;
    const unknown = { note: '글' };
    expect(accepts({ surveys: [survey] })).toBe(true);
    expect(accepts({ surveys: [survey], ...unknown })).toBe(false);
    expect(accepts({ surveys: [{ ...survey, ...unknown }] })).toBe(false);
    expect(withPeriod(unknown)).toBe(false);
    expect(withPeriod({ choices: [{ ...first, ...unknown }, ...others] })).toBe(false);
  });
});
