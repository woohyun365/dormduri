import { z } from 'zod';
import { isCollegeAvailableForCampus, campusSchema, genderSchema } from '@repo/profile-contract';
import { signupLegalAcceptancesSchema } from '@repo/legal-contract';
import { userAcademicIdentitySchema } from '../../user/identity/academic.js';
import { displayIdentityNicknameSchema } from '../../user/identity/display.js';
import {
  emailSchema,
  opaqueAuthTokenSchema,
  passwordSchema,
  verificationCodeSchema,
} from './primitives.js';

export const emailRequestSchema = z.strictObject({
  email: emailSchema,
});

export const verificationCodeRequestSchema = z.strictObject({
  email: emailSchema,
  code: verificationCodeSchema,
});

export const loginRequestSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
  rememberMe: z.boolean().optional(),
});

export const signupNicknameValidationRequestSchema = z.strictObject({
  nickname: displayIdentityNicknameSchema,
});

export const signupRequestSchema = z
  .strictObject({
    email: emailSchema,
    password: passwordSchema,
    nickname: displayIdentityNicknameSchema,
    gender: genderSchema,
    campus: campusSchema,
    legalAcceptances: signupLegalAcceptancesSchema,
  })
  .extend(userAcademicIdentitySchema.shape)
  .superRefine((input, context) => {
    if (!isCollegeAvailableForCampus(input.campus, input.collegeCode)) {
      context.addIssue({
        code: 'custom',
        path: ['collegeCode'],
        message: '선택한 캠퍼스의 단과대를 다시 선택해주세요.',
      });
    }
  });

export const resetPasswordRequestSchema = z.strictObject({
  newPassword: passwordSchema,
});

export const changePasswordRequestSchema = z.strictObject({
  currentPassword: passwordSchema,
  newPassword: passwordSchema,
});

/** The code mailed to the signed-in member's own address; the address comes from the session, not the body. */
export const changePasswordVerificationCodeRequestSchema = z.strictObject({
  code: verificationCodeSchema,
});

/** The email-code change: the change grant travels in the verification grant header, never in the body. */
export const changePasswordWithEmailCodeRequestSchema = z.strictObject({
  newPassword: passwordSchema,
});

export const renewSessionRequestSchema = z.strictObject({
  renewalToken: z.string().min(1),
});

export const logoutRequestSchema = z.strictObject({
  renewalToken: opaqueAuthTokenSchema.optional(),
});

export type EmailRequest = z.infer<typeof emailRequestSchema>;
export type VerificationCodeRequest = z.infer<typeof verificationCodeRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type SignupNicknameValidationRequest = z.infer<typeof signupNicknameValidationRequestSchema>;
export type SignupRequest = z.infer<typeof signupRequestSchema>;
export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;
export type ChangePasswordVerificationCodeRequest = z.infer<
  typeof changePasswordVerificationCodeRequestSchema
>;
export type ChangePasswordWithEmailCodeRequest = z.infer<
  typeof changePasswordWithEmailCodeRequestSchema
>;
export type RenewSessionRequest = z.infer<typeof renewSessionRequestSchema>;
export type LogoutRequest = z.infer<typeof logoutRequestSchema>;

export const AUTH_VERIFICATION_GRANT_HEADER = 'X-Auth-Verification-Grant';
