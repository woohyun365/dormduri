import { z } from 'zod';
import {
  lifestyleSchema,
  additionalProfileSchema,
  seasonAdditionalProfileDraftSchema,
} from '@repo/profile-contract';
import { contentMeasureNoticeSchema } from '../../social-safety/content-measure-notice.js';
import { seasonParticipationCompletionStateSchema, seasonProfileStateSchema } from './state.js';

export const SEASON_PROFILE_INTRO_MAX_LENGTH = 200;

export const seasonProfileDraftRequestSchema = z.strictObject({
  lifestyle: lifestyleSchema,
  intro: z.string().trim().max(SEASON_PROFILE_INTRO_MAX_LENGTH).optional().default(''),
  additional: additionalProfileSchema,
});

export const createSeasonProfileRequestSchema = seasonProfileDraftRequestSchema;
export const updateSeasonProfileRequestSchema = seasonProfileDraftRequestSchema;

export const seasonProfileDraftResponseSchema = z.strictObject({
  participantId: z.string().nullable(),
  seasonId: z.string(),
  state: seasonProfileStateSchema,
  lifestyle: lifestyleSchema,
  intro: z.string(),
  /** 소개가 임시조치로 숨겨졌을 때만 낸다. `intro`는 원문 그대로다. */
  introMeasure: contentMeasureNoticeSchema.optional(),
  additional: seasonAdditionalProfileDraftSchema,
  completion: seasonParticipationCompletionStateSchema,
  draftWritable: z.boolean(),
});

export type SeasonProfileDraftRequest = z.infer<typeof seasonProfileDraftRequestSchema>;
export type CreateSeasonProfileRequest = z.infer<typeof createSeasonProfileRequestSchema>;
export type UpdateSeasonProfileRequest = z.infer<typeof updateSeasonProfileRequestSchema>;
export type SeasonProfileDraftResponse = z.infer<typeof seasonProfileDraftResponseSchema>;
