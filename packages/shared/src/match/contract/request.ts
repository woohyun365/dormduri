import { z } from 'zod';

/**
 * Days a match request waits for an answer; the day rooms are chosen ends it when that comes first
 * (docs/policies/matching-lifecycle.md).
 */
export const MATCH_REQUEST_VALID_DAYS = 5;

export const createMatchRequestSchema = z.strictObject({
  targetUserId: z.string(),
  note: z.string().trim().max(100).nullable().optional(),
});

export type CreateMatchRequestRequest = z.infer<typeof createMatchRequestSchema>;
