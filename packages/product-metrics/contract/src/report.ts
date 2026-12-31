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

/** The people of one cohort and how many of them came back in one week. */
const cohortShareSchema = z
  .strictObject({ initial: countSchema, stayed: countSchema })
  .refine(({ initial, stayed }) => stayed <= initial, {
    path: ['stayed'],
    message: 'no more members stay than there were',
  });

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
  /** The first day the service counts on, or null while no privacy policy version in force lets it count. */
  countingSince: daySchema.nullable(),
  /** The ended Korean days of the range, both counted. Null while no day has ended. */
  days: z
    .strictObject({
      startsOn: daySchema,
      endsOn: daySchema,
      /** Days of the range left out of the sums because they were not counted. */
      visitDaysNotCounted: countSchema,
      signupDaysNotCounted: countSchema,
    })
    .refine(({ startsOn, endsOn }) => startsOn <= endsOn, {
      path: ['endsOn'],
      message: 'a range ends on or after the day it starts',
    })
    .nullable(),
  /** Sums of the days above. */
  steps: z.strictObject({
    visited: countSchema,
    signupOpened: countSchema,
    schoolEmailVerified: countSchema,
    signedUp: countSchema,
  }),
  channels: z.array(
    z.strictObject({
      channel: entryChannelSchema,
      visited: countSchema,
      signedUp: countSchema,
      /** Of the signup weeks in the range that are four weeks old. Null while there is none. */
      stayedAfterFourWeeks: cohortShareSchema.nullable(),
    }),
  ),
  /** Ended weeks, the oldest first. */
  weeks: z.array(
    z.strictObject({
      startsOn: daySchema,
      active: countSchema.nullable(),
      /** The same week of the season before, counted from the week the matching started. Null without a campus. */
      previousSeasonActive: countSchema.nullable(),
      withdrew: countSchema.nullable(),
      reportsReceived: countSchema.nullable(),
      blocked: countSchema.nullable(),
    }),
  ),
  signupCohorts: z.array(z.strictObject({ weekStartsOn: daySchema, weeks: cohortWeeksSchema })),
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
