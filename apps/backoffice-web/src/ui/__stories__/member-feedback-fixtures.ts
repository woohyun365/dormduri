import type { MemberFeedbackNotesResponse, MemberFeedbackResponse } from '@repo/shared/backoffice';

// Member feedback story fixtures (design guide ⑨): made-up counts and notes only.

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

/** The newest period has notes, the one before it none. */
export const memberFeedbackNotes: MemberFeedbackNotesResponse = {
  periods: [
    {
      ...reason,
      startsOn: '2027-03-01',
      endsOn: '2027-03-31',
      notes: [
        {
          id: '1a7c3e90-0000-4000-8000-00000000f001',
          body: '채팅 알림이 늦게 와서 답을 놓친 적이 많았어요. 알림을 고를 수 있으면 다시 쓸 것 같아요.',
        },
        {
          id: '3c9e50b2-0000-4000-8000-00000000f002',
          body: '기숙사에 떨어져서 더 쓸 일이 없어졌어요.',
        },
        {
          id: '5e0b7204-0000-4000-8000-00000000f003',
          body: '휴학하게 됐어요. 복학하면 다시 가입할게요.',
        },
        {
          id: '8b1d9436-0000-4000-8000-00000000f004',
          body: '생활 습관 항목이 너무 많아서 채우다가 그만뒀어요. 꼭 필요한 것만 먼저 물어봐 주세요.',
        },
        { id: 'c72fb658-0000-4000-8000-00000000f005', body: '친구랑 같이 신청하기로 했어요.' },
      ],
    },
  ],
};
export const noFeedbackNotes: MemberFeedbackNotesResponse = { periods: [] };

export const firstFeedbackPeriod: MemberFeedbackResponse = {
  surveys: [{ ...reason, collecting: true, periods: memberFeedback.surveys[0]!.periods.slice(-1) }],
};
export const collectingFeedback: MemberFeedbackResponse = {
  surveys: [{ ...reason, collecting: true, periods: [] }],
};
export const noFeedback: MemberFeedbackResponse = { surveys: [] };
