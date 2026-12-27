import { memberFeedbackResponseSchema } from '@repo/shared/backoffice';
import { describe, expect, it } from 'vitest';
import { summarizeFeedback, type StoredFeedbackPeriod } from './feedback-periods.js';

const TODAY = '2027-04-15';

const period = (
  counts: Record<string, number>,
  { startsOn = '2027-03-01', endsOn = '2027-03-31', question = 'REASON' } = {},
): StoredFeedbackPeriod => ({
  survey: 'WITHDRAWAL',
  question,
  startsOn: new Date(startsOn),
  endsOn: new Date(endsOn),
  counts: Object.entries(counts).map(([choice, count]) => ({ choice, count })),
});
const only = (counts: Record<string, number>) =>
  summarizeFeedback([period(counts)], TODAY).surveys[0]?.periods[0];

describe('member feedback periods (DR-R28)', () => {
  it('shows each choice with five answers or more, the most picked first', () => {
    expect(only({ A: 5, B: 14, C: 9 })).toEqual({
      startsOn: '2027-03-01',
      endsOn: '2027-03-31',
      total: 28,
      choices: [
        { choice: 'B', count: 14 },
        { choice: 'C', count: 9 },
        { choice: 'A', count: 5 },
      ],
      smallChoicesTotal: null,
    });
  });

  it('puts the choices with fewer than five answers in one sum', () => {
    expect(only({ A: 10, B: 4, C: 3, D: 0 })).toMatchObject({
      total: 17,
      choices: [{ choice: 'A', count: 10 }],
      smallChoicesTotal: 7,
    });
  });

  it('adds the smallest choice left while the sum itself is under five', () => {
    expect(only({ A: 10, B: 6, C: 1 })).toMatchObject({
      total: 17,
      choices: [{ choice: 'A', count: 10 }],
      smallChoicesTotal: 7,
    });
    expect(only({ B: 6, A: 6, C: 4 })).toMatchObject({
      choices: [{ choice: 'A', count: 6 }],
      smallChoicesTotal: 10,
    });
  });

  it('never shows a number under five, whatever the counts are, and keeps the total', () => {
    for (let a = 0; a <= 11; a += 1) {
      for (let b = 0; b <= 11; b += 1) {
        for (let c = 0; c <= 11; c += 1) {
          const counts = { A: a, B: b, C: c, D: 1 };
          const answer = summarizeFeedback([period(counts)], TODAY);
          expect(
            memberFeedbackResponseSchema.safeParse(answer).success,
            JSON.stringify(counts),
          ).toBe(true);
          expect(answer.surveys[0]?.periods).toHaveLength(a + b + c + 1 >= 10 ? 1 : 0);
        }
      }
    }
  });

  it('says only that answers are coming in for a period under ten answers', () => {
    expect(summarizeFeedback([period({ A: 9 })], TODAY)).toEqual({
      surveys: [{ survey: 'WITHDRAWAL', question: 'REASON', collecting: true, periods: [] }],
    });
  });

  it('keeps a period back until its last day is over', () => {
    const month = period({ A: 40 }, { startsOn: '2027-04-01', endsOn: '2027-04-30' });
    const at = (today: string) => summarizeFeedback([month], today).surveys[0];
    expect(at('2027-04-30')).toMatchObject({ collecting: true, periods: [] });
    expect(at('2027-05-01')).toMatchObject({ collecting: false, periods: [{ total: 40 }] });
  });

  it('puts the newest period first and keeps questions apart', () => {
    const answer = summarizeFeedback(
      [
        period({ A: 10 }, { startsOn: '2027-01-01', endsOn: '2027-02-28' }),
        period({ A: 20 }, { question: 'SATISFACTION' }),
        period({ A: 30 }),
      ],
      TODAY,
    );
    expect(
      answer.surveys.map(({ question, periods }) => [question, periods.map(({ total }) => total)]),
    ).toEqual([
      ['REASON', [30, 10]],
      ['SATISFACTION', [20]],
    ]);
  });

  it('leaves out a question nobody answered', () => {
    expect(summarizeFeedback([period({ A: 0 }), period({}, { question: 'EMPTY' })], TODAY)).toEqual(
      {
        surveys: [],
      },
    );
  });
});
