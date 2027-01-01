import {
  MEMBER_FEEDBACK_MIN_COUNT,
  MEMBER_FEEDBACK_MIN_PERIOD_TOTAL,
  type MemberFeedbackNotesResponse,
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

export interface StoredFeedbackNotes extends StoredFeedbackPeriod {
  readonly notes: readonly { readonly id: string; readonly body: string }[];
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
    if (isShown({ counts, ...days }, today)) {
      entry.periods.push({
        startsOn: isoDate(days.startsOn),
        endsOn: isoDate(days.endsOn),
        total,
        ...withoutSmallCounts(counts),
      });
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

/**
 * The notes of the periods whose counts are shown (docs/policies/data-retention.md DR-R31), and nothing of the others. The
 * order is that of the random ids, whatever order the rows were read in.
 */
export function notesOfShownPeriods(
  stored: readonly StoredFeedbackNotes[],
  today: string,
): MemberFeedbackNotesResponse {
  return {
    periods: stored
      .filter((period) => period.notes.length > 0 && isShown(period, today))
      .map(({ survey, question, startsOn, endsOn, notes }) => ({
        survey,
        question,
        startsOn: isoDate(startsOn),
        endsOn: isoDate(endsOn),
        notes: notes
          .map(({ id, body }) => ({ id, body }))
          .sort((left, right) => (left.id < right.id ? -1 : 1)),
      })),
  };
}

/** A period is shown once it has ended with enough answers. */
function isShown(
  { endsOn, counts }: Pick<StoredFeedbackPeriod, 'endsOn' | 'counts'>,
  today: string,
): boolean {
  return isoDate(endsOn) < today && sumOf(counts) >= MEMBER_FEEDBACK_MIN_PERIOD_TOTAL;
}

/** The sum of the small counts takes in the smallest count left while it is still small itself. */
function withoutSmallCounts(
  counts: readonly StoredCount[],
): Pick<MemberFeedbackPeriod, 'choices' | 'smallChoicesTotal'> {
  const picked = counts
    .filter(({ count }) => count > 0)
    .sort((left, right) => right.count - left.count || (left.choice < right.choice ? -1 : 1));
  const choices = picked.filter(({ count }) => count >= MEMBER_FEEDBACK_MIN_COUNT);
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

export function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
