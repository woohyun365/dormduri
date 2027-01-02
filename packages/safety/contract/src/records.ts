import { z } from 'zod';
import { recordYearSchema } from './year.js';

const countSchema = z.number().int().min(0);

// The member's ended reports and enforcement notices, counted per season and in one line outside seasons
// (incident-enforcement.md reporter notice). The rows themselves come from the report
// and enforcement lists with seasonId, and the rows of the line outside seasons with seasonScope. What is still going on
// is not counted here.
export const safetyRecordSeasonSummarySchema = z.strictObject({
  seasonId: z.string().trim().min(1).max(128),
  seasonLabel: z.string().trim().min(1).max(80),
  reportCount: countSchema,
  enforcementCount: countSchema,
});

export const safetyRecordSummarySchema = z.strictObject({
  seasons: z.array(safetyRecordSeasonSummarySchema),
  outsideSeason: z.strictObject({
    reportCount: countSchema,
    enforcementCount: countSchema,
  }),
});

// The years the member has a report or an enforcement notice of, latest first. The record lists take one of them as `year`.
export const safetyRecordYearsSchema = z.strictObject({
  years: z.array(recordYearSchema),
});

export type SafetyRecordSeasonSummary = z.infer<typeof safetyRecordSeasonSummarySchema>;
export type SafetyRecordSummary = z.infer<typeof safetyRecordSummarySchema>;
export type SafetyRecordYears = z.infer<typeof safetyRecordYearsSchema>;
