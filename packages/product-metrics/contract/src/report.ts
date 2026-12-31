import { campusSchema } from '@repo/profile-contract';
import { z } from 'zod';
import { entryChannelSchema } from './entry-source.js';

/**
 * The product report of the backoffice. It carries counts and codes only: the page takes every share from
 * `productMetricRate`, and the wording is the page's. A null count is a period that was not counted, which is not zero.
 */

const daySchema = z.iso.date();
const countSchema = z.number().int().nonnegative();

export const productMetricsRangeSchema = z.enum(['FOUR_WEEKS', 'TWELVE_WEEKS', 'SEASON']);
export type ProductMetricsRange = z.infer<typeof productMetricsRangeSchema>;

export const productMetricsQuerySchema = z.strictObject({
  range: productMetricsRangeSchema.default('FOUR_WEEKS'),
  /** It changes the active members and the cohorts only. Every other number is of all campuses. */
  campus: campusSchema.optional(),
});
export type ProductMetricsQuery = z.infer<typeof productMetricsQuerySchema>;

/**
 * The members of one cohort and how many of them came back in one week. More can come back than there were at first in
 * one split value: a member can move to another campus after the signup.
 */
const cohortShareSchema = z.strictObject({ initial: countSchema, stayed: countSchema });

const cohortWeeksSchema = z.array(
  z.strictObject({
    weeksLater: countSchema,
    /** Null when that week was not counted. */
    share: cohortShareSchema.nullable(),
  }),
);

export const productMetricsResponseSchema = z.strictObject({
  range: productMetricsRangeSchema,
  campus: campusSchema.nullable(),
  /** The first Korean day that has a counted period, or null before it. */
  countingSince: daySchema.nullable(),
  /**
   * The ended Korean days of the range, from the first to the last, never before `countingSince`. Null while none has ended
   * and, for a season, while no season has started its matching or the season had ended before the counting began.
   */
  days: z
    .strictObject({
      startsOn: daySchema,
      endsOn: daySchema,
      /** Days left out of `steps` and `channels`, because their visits or their signups were not counted. */
      daysNotCounted: countSchema,
    })
    .refine(({ startsOn, endsOn }) => startsOn <= endsOn, {
      path: ['endsOn'],
      message: 'a range ends on or after the day it starts',
    })
    .nullable(),
  /** Sums of the days above that were counted. All four are of the same days. */
  steps: z.strictObject({
    visited: countSchema,
    signupOpened: countSchema,
    schoolEmailVerified: countSchema,
    signedUp: countSchema,
  }),
  /**
   * The sums of as many days of the range before: the days right before it, or for a season the days from the start of the
   * matching of the season before. A sum is null when one of those days was not counted.
   */
  previousSteps: z.strictObject({
    visited: countSchema.nullable(),
    signedUp: countSchema.nullable(),
  }),
  channels: z.array(
    z.strictObject({
      channel: entryChannelSchema,
      visited: countSchema,
      signedUp: countSchema,
      /** Of the signup weeks whose fourth week after is a week below. Null while there is none. */
      stayedAfterFourWeeks: cohortShareSchema.nullable(),
    }),
  ),
  /** Ended weeks, the oldest first. The first is the first whole week that could be counted. */
  weeks: z.array(
    z.strictObject({
      startsOn: daySchema,
      /** Of all campuses. Null when one of the seven days was not counted. */
      visited: countSchema.nullable(),
      signedUp: countSchema.nullable(),
      active: countSchema.nullable(),
      /** The members who signed up four weeks before this week, and how many of them came back in it. */
      stayedAfterFourWeeks: cohortShareSchema.nullable(),
      /** The same week of the season before, counted from the week the matching started. Null without a campus. */
      previousSeasonActive: countSchema.nullable(),
      withdrew: countSchema.nullable(),
      reportsReceived: countSchema.nullable(),
      blocked: countSchema.nullable(),
    }),
  ),
  /** The signup weeks of the range that have signups, the oldest first. */
  signupCohorts: z.array(z.strictObject({ weekStartsOn: daySchema, weeks: cohortWeeksSchema })),
  /** Every season that was followed, whatever the range is, the newest first. */
  seasonCohorts: z.array(
    z.strictObject({
      seasonId: z.string().min(1),
      seasonName: z.string(),
      campus: campusSchema,
      weeks: cohortWeeksSchema,
    }),
  ),
});
export type ProductMetricsResponse = z.infer<typeof productMetricsResponseSchema>;
