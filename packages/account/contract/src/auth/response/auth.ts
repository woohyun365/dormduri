import { z } from 'zod';
import {
  authenticatedSessionUserSchema,
  type AuthenticatedSessionUser,
} from '../../user/primitives.js';
import { opaqueAuthTokenSchema } from '../contract/primitives.js';
import { genericErrorResponseSchema } from './base.js';

const verificationGrantExpirySchema = z.number().int().positive();
export const AUTH_RESET_RESTART_REQUIRED_CODE = 'AUTH_RESET_RESTART_REQUIRED' as const;
/**
 * The email-code password change needs a new code: the change grant is missing, of another purpose or member,
 * expired or already used (authentication AU-R157).
 */
export const AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE =
  'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED' as const;
export const AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE =
  'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE' as const;
/**
 * During the beta, a school address outside the operator's allowlist gets no sign-up code and cannot finish
 * sign-up (authentication beta allowlist rule).
 */
export const AUTH_SIGNUP_NOT_INVITED_CODE = 'AUTH_SIGNUP_NOT_INVITED' as const;
/**
 * A suspended or banned account (authentication AU-R40·AU-R164): sign-in with the right password from a client that
 * does not take a restricted session, and HTTP 403 on every route a restricted session does not reach.
 */
export const AUTH_ACCOUNT_RESTRICTED_CODE = 'AUTH_ACCOUNT_RESTRICTED' as const;

/**
 * What a restricted sign-in or session tells the screen: the state and, for a suspension, its end time (`null` when it has
 * none). A ban has no end. How to appeal is the screen's to say, so the response carries no path.
 */
export const accountRestrictionSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('SUSPENDED'),
    suspendedUntil: z.iso.datetime({ offset: true }).nullable(),
  }),
  z.strictObject({ status: z.literal('BANNED') }),
]);

const authSessionIssueResponseFields = {
  accessToken: opaqueAuthTokenSchema.optional(),
  renewalToken: opaqueAuthTokenSchema.optional(),
  rememberMe: z.boolean().optional(),
};

export const loginResponseSchema = genericErrorResponseSchema.extend({
  ...authSessionIssueResponseFields,
  user: authenticatedSessionUserSchema.optional(),
  /**
   * On success, present (always `true`) only while the member owes reconsent: the new session is limited until they
   * consent. Left out otherwise, like the session response.
   */
  reconsentRequired: z.literal(true).optional(),
  locked: z.boolean().optional(),
  remainingSeconds: z.number().int().nonnegative().optional(),
  /** Present with `AUTH_ACCOUNT_RESTRICTED`, and on success when the new session is a restricted one (AU-R164). */
  restriction: accountRestrictionSchema.optional(),
});

export const verifyCodeResponseSchema = genericErrorResponseSchema.extend({
  grantExpiresInSeconds: verificationGrantExpirySchema.optional(),
});
export const verifySignupCodeTransportResponseSchema = genericErrorResponseSchema
  .extend({
    signupGrant: opaqueAuthTokenSchema.optional(),
    grantExpiresInSeconds: verificationGrantExpirySchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.success && (!value.signupGrant || !value.grantExpiresInSeconds)) {
      context.addIssue({
        code: 'custom',
        message: 'Successful signup code verification requires a bounded grant.',
      });
    }
  });
export const verifyResetCodeTransportResponseSchema = genericErrorResponseSchema
  .extend({
    resetGrant: opaqueAuthTokenSchema.optional(),
    grantExpiresInSeconds: verificationGrantExpirySchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.success && (!value.resetGrant || !value.grantExpiresInSeconds)) {
      context.addIssue({
        code: 'custom',
        message: 'Successful reset code verification requires a bounded grant.',
      });
    }
  });
export const verifyChangePasswordCodeTransportResponseSchema = genericErrorResponseSchema
  .extend({
    changePasswordGrant: opaqueAuthTokenSchema.optional(),
    grantExpiresInSeconds: verificationGrantExpirySchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.success && (!value.changePasswordGrant || !value.grantExpiresInSeconds)) {
      context.addIssue({
        code: 'custom',
        message: 'Successful change password code verification requires a bounded grant.',
      });
    }
  });
export const signupFailureCodeSchema = z.enum([
  'AUTH_INVALID_EMAIL_FORMAT',
  'AUTH_SIGNUP_COLLEGE_UNAVAILABLE',
  'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
  'AUTH_PASSWORD_POLICY_VIOLATION',
  'AUTH_NICKNAME_ALREADY_TAKEN',
  'AUTH_SIGNUP_VALIDATION_FAILED',
  'AUTH_EMAIL_ALREADY_REGISTERED',
  'AUTH_LEGAL_ACCEPTANCE_STALE',
  'AUTH_SIGNUP_SUBMISSION_THROTTLED',
  AUTH_SIGNUP_NOT_INVITED_CODE,
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
]);
export const signupFailureResponseSchema = genericErrorResponseSchema.extend({
  success: z.literal(false),
  code: signupFailureCodeSchema,
});
export const signupSuccessResponseSchema = z.strictObject({
  success: z.literal(true),
  accessToken: opaqueAuthTokenSchema,
  renewalToken: opaqueAuthTokenSchema,
  rememberMe: z.boolean(),
  user: authenticatedSessionUserSchema,
});
export const signupResponseSchema = z.discriminatedUnion('success', [
  signupSuccessResponseSchema,
  signupFailureResponseSchema,
]);
export const resetPasswordResponseSchema = genericErrorResponseSchema;
export const changePasswordFailureCodeSchema = z.enum([
  'AUTH_REAUTHENTICATION_REQUIRED',
  'AUTH_CURRENT_PASSWORD_INVALID',
  'AUTH_PASSWORD_POLICY_VIOLATION',
  'AUTH_PASSWORD_UNCHANGED',
  'AUTH_CHANGE_PASSWORD_THROTTLED',
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
]);
export const changePasswordFailureResponseSchema = genericErrorResponseSchema.extend({
  success: z.literal(false),
  code: changePasswordFailureCodeSchema,
});
export const changePasswordSuccessResponseSchema = z.strictObject({
  success: z.literal(true),
  accessToken: opaqueAuthTokenSchema,
  renewalToken: opaqueAuthTokenSchema,
  rememberMe: z.boolean(),
});
export const changePasswordResponseSchema = z.discriminatedUnion('success', [
  changePasswordSuccessResponseSchema,
  changePasswordFailureResponseSchema,
]);
/** The current-password change answers stay as they are; the email-code change has its own failure codes. */
export const changePasswordWithEmailCodeFailureCodeSchema = z.enum([
  'AUTH_REAUTHENTICATION_REQUIRED',
  AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE,
  'AUTH_PASSWORD_POLICY_VIOLATION',
  'AUTH_PASSWORD_UNCHANGED',
  'AUTH_CHANGE_PASSWORD_THROTTLED',
  AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE_CODE,
]);
export const changePasswordWithEmailCodeFailureResponseSchema = genericErrorResponseSchema.extend({
  success: z.literal(false),
  code: changePasswordWithEmailCodeFailureCodeSchema,
});
export const changePasswordWithEmailCodeResponseSchema = z.discriminatedUnion('success', [
  changePasswordSuccessResponseSchema,
  changePasswordWithEmailCodeFailureResponseSchema,
]);
export const authSessionRenewalFailureCodeSchema = z.enum([
  'AUTH_SESSION_RENEWAL_STALE',
  'AUTH_SESSION_RENEWAL_REQUIRED',
  'AUTH_SESSION_RENEWAL_REUSED',
]);
export const renewSessionStaleResponseSchema = z.strictObject({
  success: z.literal(false),
  code: z.literal('AUTH_SESSION_RENEWAL_STALE'),
  error: z.string().optional(),
  userActionable: z.boolean().optional(),
  retryAfterMilliseconds: z.number().int().positive(),
});
const renewSessionSuccessResponseSchema = z.strictObject({
  success: z.literal(true),
  accessToken: opaqueAuthTokenSchema,
  renewalToken: opaqueAuthTokenSchema,
  rememberMe: z.boolean(),
});
const renewSessionTerminalFailureResponseSchema = genericErrorResponseSchema.extend({
  success: z.literal(false),
  code: z.enum(['AUTH_SESSION_RENEWAL_REQUIRED', 'AUTH_SESSION_RENEWAL_REUSED']),
});
export const renewSessionResponseSchema = z.union([
  renewSessionSuccessResponseSchema,
  renewSessionStaleResponseSchema,
  renewSessionTerminalFailureResponseSchema,
]);

export type LoginResponse = z.infer<typeof loginResponseSchema>;
export type AccountRestriction = z.infer<typeof accountRestrictionSchema>;
export type VerifyCodeResponse = z.infer<typeof verifyCodeResponseSchema>;
export type VerifySignupCodeTransportResponse = z.infer<
  typeof verifySignupCodeTransportResponseSchema
>;
export type VerifyResetCodeTransportResponse = z.infer<
  typeof verifyResetCodeTransportResponseSchema
>;
export type SignupResponse = z.infer<typeof signupResponseSchema>;
export type SignupFailureCode = z.infer<typeof signupFailureCodeSchema>;
export type SignupFailureResponse = z.infer<typeof signupFailureResponseSchema>;
export type ResetPasswordResponse = z.infer<typeof resetPasswordResponseSchema>;
export type ChangePasswordResponse = z.infer<typeof changePasswordResponseSchema>;
export type ChangePasswordFailureCode = z.infer<typeof changePasswordFailureCodeSchema>;
export type ChangePasswordFailureResponse = z.infer<typeof changePasswordFailureResponseSchema>;
export type VerifyChangePasswordCodeTransportResponse = z.infer<
  typeof verifyChangePasswordCodeTransportResponseSchema
>;
export type ChangePasswordWithEmailCodeFailureCode = z.infer<
  typeof changePasswordWithEmailCodeFailureCodeSchema
>;
export type ChangePasswordWithEmailCodeResponse = z.infer<
  typeof changePasswordWithEmailCodeResponseSchema
>;
export type AuthSessionRenewalFailureCode = z.infer<typeof authSessionRenewalFailureCodeSchema>;
export type RenewSessionStaleResponse = z.infer<typeof renewSessionStaleResponseSchema>;
export type RenewSessionResponse = z.infer<typeof renewSessionResponseSchema>;
export type { AuthenticatedSessionUser };
