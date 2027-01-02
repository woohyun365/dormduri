import { z } from 'zod';
import {
  campusSchema,
  collegeCodeSchema,
  genderSchema,
  isCollegeAvailableForCampus,
} from '@repo/profile-contract';

/**
 * Why the member cannot correct the campus or the gender now (docs/policies/profile-model.md PM-R171, PM-R172): no chance
 * an operator opened, or the registration of the current season, which holds an open chance until it ends.
 */
export const profileBasicsEditBlockSchema = z.enum([
  'OPERATOR_GRANT_REQUIRED',
  'CURRENT_SEASON_REGISTRATION_LOCK',
]);

/** `GET /api/users/me/profile-basics`; null: the member can correct the value now. */
export const profileBasicsEditStateSchema = z.strictObject({
  campusBlock: profileBasicsEditBlockSchema.nullable(),
  genderBlock: profileBasicsEditBlockSchema.nullable(),
});

/**
 * `PATCH /api/users/me/profile-basics`, answered with the member as `GET /api/users/me` reads. One value at a time, each
 * with a chance of its own. A college belongs to one campus, so a new campus comes with one of its colleges.
 */
export const correctProfileBasicsRequestSchema = z.union([
  z
    .strictObject({ campus: campusSchema, collegeCode: collegeCodeSchema })
    .refine(({ campus, collegeCode }) => isCollegeAvailableForCampus(campus, collegeCode), {
      path: ['collegeCode'],
      message: 'the college is not one of the campus',
    }),
  z.strictObject({ gender: genderSchema }),
]);

export type ProfileBasicsEditBlock = z.infer<typeof profileBasicsEditBlockSchema>;
export type ProfileBasicsEditState = z.infer<typeof profileBasicsEditStateSchema>;
export type CorrectProfileBasicsRequest = z.infer<typeof correctProfileBasicsRequestSchema>;
