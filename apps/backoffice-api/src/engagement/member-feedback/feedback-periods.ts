import {
  MEMBER_FEEDBACK_MIN_COUNT,
  MEMBER_FEEDBACK_MIN_PERIOD_TOTAL,
  type MemberFeedbackPeriod,
  type MemberFeedbackResponse,
} from '@repo/shared/backoffice';

interface StoredCount {
  readonly choice: string;
  readonly count: number;
}

export interface StoredFeedbackPeriod {
  readonly survey: string;
  readonly question: string;
  /** Both days as Prisma reads a date column: 00:00 UTC of that date. */
  readonly startsOn: Date;
  readonly endsOn: Date;
  readonly counts: readonly StoredCount[];
}

/**
 * What an operator may see of the stored counts (docs/policies/data-retention.md DR-R28), whatever the survey asks: only
 * periods that ended before `today`, a date in Korea, and no number small enough to point at a member. The stored counts
 * leave this function in no other way.
 */
export function summarizeFeedback(
  stored: readonly StoredFeedbackPeriod[],
  today: string,
): MemberFeedbackResponse {
  const surveys = new Map<
    string,
    { survey: string; question: string; collecting: boolean; periods: MemberFeedbackPeriod[] }
  >();
  for (const { survey, question, counts, ...days } of stored) {
    const total = sumOf(counts);
    if (total === 0) continue;
    const key = `${survey} ${question}`;
    const entry = surveys.get(key) ?? { survey, question, collecting: false, periods: [] };
    surveys.set(key, entry);
    const startsOn = isoDate(days.startsOn);
    const endsOn = isoDate(days.endsOn);
    if (endsOn < today && total >= MEMBER_FEEDBACK_MIN_PERIOD_TOTAL) {
      entry.periods.push({ startsOn, endsOn, total, ...withoutSmallCounts(counts) });
    } else {
      entry.collecting = true;
    }
  }
  return {
    surveys: [...surveys.entries()]
      .sort(([left], [right]) => (left < right ? -1 : 1))
      .map(([, { periods, ...entry }]) => ({
        ...entry,
        periods: periods.sort((left, right) => (left.startsOn < right.startsOn ? 1 : -1)),
      })),
  };
}

/** The sum of the small counts takes in the smallest count left while it is still small itself. */
function withoutSmallCounts(
  counts: readonly StoredCount[],
): Pick<MemberFeedbackPeriod, 'choices' | 'smallChoicesTotal'> {
  const picked = counts
    .filter(({ count }) => count > 0)
    .sort((left, right) => right.count - left.count || (left.choice < right.choice ? -1 : 1));
  const isShown = ({ count }: StoredCount) => count >= MEMBER_FEEDBACK_MIN_COUNT;
  const choices = picked.filter(isShown);
  let small = sumOf(picked) - sumOf(choices);
  while (small > 0 && small < MEMBER_FEEDBACK_MIN_COUNT && choices.length > 0) {
    small += choices.pop()?.count ?? 0;
  }
  return {
    choices: choices.map(({ choice, count }) => ({ choice, count })),
    smallChoicesTotal: small === 0 ? null : small,
  };
}

function sumOf(counts: readonly StoredCount[]): number {
  return counts.reduce((sum, { count }) => sum + count, 0);
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
