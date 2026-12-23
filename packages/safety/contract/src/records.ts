import { z } from 'zod';

const countSchema = z.number().int().min(0);

// The member's ended reports and enforcement notices, counted per season and in one line outside seasons
// (incident-enforcement.md reporter notice). The record screen folds by season; the rows themselves come from the report
// and enforcement lists with seasonId, and the rows of the line outside seasons with seasonScope. What is still going on
// is not counted here, because the screen shows it above the seasons.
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

export type SafetyRecordSeasonSummary = z.infer<typeof safetyRecordSeasonSummarySchema>;
export type SafetyRecordSummary = z.infer<typeof safetyRecordSummarySchema>;
