import { z } from 'zod';

/**
 * Days a match request waits for an answer; the day rooms are chosen ends it when that comes first
 * (docs/policies/matching-lifecycle.md).
 */
export const MATCH_REQUEST_VALID_DAYS = 5;

/** Why the API refuses to end a match or to take that request back. The home writes the words for each. */
export const ACTIVE_MATCH_UNMATCH_REFUSAL_CODES = [
  'ACTIVE_MATCH_NOT_FOUND',
  'ACTIVE_MATCH_UNMATCH_REQUEST_NOT_ALLOWED',
  'ACTIVE_MATCH_UNMATCH_REQUEST_ALREADY_SUBMITTED',
  'ACTIVE_MATCH_UNMATCH_REQUEST_CANCEL_NOT_ALLOWED',
] as const;
export type ActiveMatchUnmatchRefusalCode = (typeof ACTIVE_MATCH_UNMATCH_REFUSAL_CODES)[number];

export const createMatchRequestSchema = z.strictObject({
  targetUserId: z.string(),
  note: z.string().trim().max(100).nullable().optional(),
});

export type CreateMatchRequestRequest = z.infer<typeof createMatchRequestSchema>;
