import { z } from 'zod';
import { displayIdentityNicknameSchema } from '../../user/identity/display.js';

export const signupNicknameValidationFailureCodeSchema = z.enum([
  'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
  'AUTH_SIGNUP_NICKNAME_INVALID',
  'AUTH_SIGNUP_NICKNAME_NOT_ALLOWED',
  'AUTH_NICKNAME_ALREADY_TAKEN',
  // HTTP 200 responses no longer carry this code: the API nickname query returns it and the controller answers
  // it with the 429 error envelope and Retry-After. It stays for that query result and for a Web reading an API
  // deployed before the 429 change; remove it, with retryAfterSeconds below, once the production API answers
  // 429 and the query result has its own type.
  'AUTH_SIGNUP_NICKNAME_VALIDATION_THROTTLED',
]);

const signupNicknameValidationSuccessSchema = z.strictObject({
  success: z.literal(true),
  nickname: displayIdentityNicknameSchema,
});

const signupNicknameValidationFailureSchema = z.strictObject({
  success: z.literal(false),
  code: signupNicknameValidationFailureCodeSchema,
  error: z.string(),
  userActionable: z.boolean(),
  fieldErrors: z
    .strictObject({
      nickname: z.string().optional(),
    })
    .optional(),
  retryAfterSeconds: z.number().int().positive().optional(),
});

export const signupNicknameValidationResponseSchema = z.discriminatedUnion('success', [
  signupNicknameValidationSuccessSchema,
  signupNicknameValidationFailureSchema,
]);

export type SignupNicknameValidationFailureCode = z.infer<
  typeof signupNicknameValidationFailureCodeSchema
>;
export type SignupNicknameValidationResponse = z.infer<
  typeof signupNicknameValidationResponseSchema
>;
