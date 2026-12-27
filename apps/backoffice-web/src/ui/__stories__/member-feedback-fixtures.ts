import type { MemberFeedbackResponse } from '@repo/shared/backoffice';

// Member feedback story fixtures (design guide ⑨): made-up counts only.

const reason = { survey: 'WITHDRAWAL', question: 'REASON' };

/** The month in progress, one ended month and the two short months before it as one period. */
export const memberFeedback: MemberFeedbackResponse = {
  surveys: [
    {
      ...reason,
      collecting: true,
      periods: [
        {
          startsOn: '2027-03-01',
          endsOn: '2027-03-31',
          total: 54,
          choices: [
            { choice: 'NO_LONGER_NEEDED', count: 14 },
            { choice: 'NOT_CHOSEN', count: 12 },
            { choice: 'NO_SUITABLE_MEMBER', count: 9 },
            { choice: 'HARD_TO_USE', count: 7 },
            { choice: 'RARELY_USED', count: 5 },
          ],
          smallChoicesTotal: 7,
        },
        {
          startsOn: '2027-01-01',
          endsOn: '2027-02-28',
          total: 44,
          choices: [
            { choice: 'NO_SUITABLE_MEMBER', count: 11 },
            { choice: 'NOT_CHOSEN', count: 10 },
            { choice: 'NO_LONGER_NEEDED', count: 9 },
            { choice: 'HARD_TO_USE', count: 6 },
          ],
          smallChoicesTotal: 8,
        },
        {
          startsOn: '2026-12-01',
          endsOn: '2026-12-31',
          total: 23,
          choices: [
            { choice: 'NO_LONGER_NEEDED', count: 12 },
            { choice: 'NOT_CHOSEN', count: 11 },
          ],
          smallChoicesTotal: null,
        },
      ],
    },
  ],
};

export const firstFeedbackPeriod: MemberFeedbackResponse = {
  surveys: [{ ...reason, collecting: true, periods: memberFeedback.surveys[0]!.periods.slice(-1) }],
};
export const collectingFeedback: MemberFeedbackResponse = {
  surveys: [{ ...reason, collecting: true, periods: [] }],
};
export const noFeedback: MemberFeedbackResponse = { surveys: [] };
