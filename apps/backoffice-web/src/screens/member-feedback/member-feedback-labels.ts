import type { MemberFeedbackPeriod } from '@repo/shared/backoffice';

// Names of the surveys, questions and choices the API sends as codes. A code without a name here shows as it is, so an
// answer is never left out of the sum.

const QUESTIONS: Readonly<Record<string, { title: string; column: string; notes: string }>> = {
  'WITHDRAWAL.REASON': { title: '탈퇴 이유', column: '이유', notes: "'그 밖의 이유'에 쓴 글" },
};

const CHOICES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'WITHDRAWAL.REASON': {
    NO_LONGER_NEEDED: '더 이상 필요하지 않아요',
    RARELY_USED: '자주 쓰지 않아요',
    NO_SUITABLE_MEMBER: '마음에 맞는 회원이 없어요',
    HARD_TO_USE: '사용하기 불편해요',
    FREQUENT_ERRORS: '오류가 자주 생겨요',
    UNCOMFORTABLE_WITH_MEMBER: '다른 회원 때문에 불편했어요',
    PRIVACY_CONCERN: '개인정보가 걱정돼요',
    OTHER: '그 밖의 이유',
  },
};

/** The choice a member who answered nothing is counted under. */
export const NOT_CHOSEN = 'NOT_CHOSEN';

export type QuestionKey = { readonly survey: string; readonly question: string };
const keyOf = ({ survey, question }: QuestionKey) => `${survey}.${question}`;

export const questionLabels = (question: QuestionKey) =>
  QUESTIONS[keyOf(question)] ?? { title: keyOf(question), column: '답', notes: '쓴 글' };

export const choiceLabel = (question: QuestionKey, choice: string) =>
  choice === NOT_CHOSEN ? '고르지 않음' : (CHOICES[keyOf(question)]?.[choice] ?? choice);

/** The day after an ISO date, as an ISO date. */
const dayAfter = (date: string) =>
  new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);

/** Whole months read as months (`2027년 3월`, `2027년 1~2월`), any other period as its days. */
export function periodLabel({
  startsOn,
  endsOn,
}: Pick<MemberFeedbackPeriod, 'startsOn' | 'endsOn'>): string {
  if (!startsOn.endsWith('-01') || !dayAfter(endsOn).endsWith('-01')) {
    return `${startsOn} ~ ${endsOn}`;
  }
  const [year, month] = startsOn.split('-').map(Number);
  const [lastYear, lastMonth] = endsOn.split('-').map(Number);
  if (year !== lastYear) return `${year}년 ${month}월~${lastYear}년 ${lastMonth}월`;
  return month === lastMonth ? `${year}년 ${month}월` : `${year}년 ${month}~${lastMonth}월`;
}
