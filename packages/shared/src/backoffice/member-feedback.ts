import { z } from 'zod';

/**
 * What members answered in a survey, as counts per ended period. No response carries who answered or when, and no count
 * is small enough to point at a member. Surveys, questions and choices are short codes, so a later survey does not break
 * the page. Unknown fields are refused, so one the API adds by mistake fails.
 */

const codeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/u);

/** A period with fewer answers is not shown. */
export const MEMBER_FEEDBACK_MIN_PERIOD_TOTAL = 10;
/** A choice with fewer answers is shown only in the sum of the small choices, which is never smaller itself. */
export const MEMBER_FEEDBACK_MIN_COUNT = 5;

const shownCountSchema = z.number().int().min(MEMBER_FEEDBACK_MIN_COUNT);

/** The first and last day in Korea time, both counted. */
const periodDays = { startsOn: z.iso.date(), endsOn: z.iso.date() };

const memberFeedbackPeriodSchema = z
  .strictObject({
    ...periodDays,
    total: z.number().int().min(MEMBER_FEEDBACK_MIN_PERIOD_TOTAL),
    choices: z.array(z.strictObject({ choice: codeSchema, count: shownCountSchema })),
    /** Null when no choice has too few answers to show. A choice nobody picked is left out. */
    smallChoicesTotal: shownCountSchema.nullable(),
  })
  .refine(({ startsOn, endsOn }) => startsOn <= endsOn, {
    path: ['endsOn'],
    message: 'a period ends on or after the day it starts',
  })
  .refine(({ choices }) => new Set(choices.map(({ choice }) => choice)).size === choices.length, {
    path: ['choices'],
    message: 'one count per choice',
  })
  .refine(
    ({ total, choices, smallChoicesTotal }) =>
      choices.reduce((sum, { count }) => sum + count, smallChoicesTotal ?? 0) === total,
    { path: ['total'], message: 'the counts add up to the total' },
  );

export const memberFeedbackResponseSchema = z.strictObject({
  surveys: z.array(
    z.strictObject({
      survey: codeSchema,
      question: codeSchema,
      /** Answers are coming in that no shown period has yet. It says nothing about how many. */
      collecting: z.boolean(),
      /** The newest first. */
      periods: z.array(memberFeedbackPeriodSchema),
    }),
  ),
});

/**
 * What members wrote with an answer, for the owner only, in a response of its own: the counts say nothing of it. Only the
 * periods the counts show are here, and the order of the notes tells nothing of when they came in.
 */
export const memberFeedbackNotesResponseSchema = z.strictObject({
  periods: z.array(
    z.strictObject({
      survey: codeSchema,
      question: codeSchema,
      ...periodDays,
      notes: z.array(z.strictObject({ id: z.uuid(), body: z.string().min(1) })).min(1),
    }),
  ),
});

export type MemberFeedbackNotesResponse = z.infer<typeof memberFeedbackNotesResponseSchema>;
export type MemberFeedbackPeriod = z.infer<typeof memberFeedbackPeriodSchema>;
export type MemberFeedbackResponse = z.infer<typeof memberFeedbackResponseSchema>;
