import { z } from 'zod';
import { genericErrorResponseSchema } from './base.js';

/** A code that is wrong, expired, used up or was never sent (the same answer for an unregistered find-email address). */
export const AUTH_VERIFICATION_CODE_INVALID_CODE = 'AUTH_VERIFICATION_CODE_INVALID' as const;
/** The recovery email is a school address (`KNU_EMAIL_DOMAIN`) or the member's login email (account-recovery D-K3). */
export const AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS_CODE =
  'AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS' as const;
/** An address to register without the optional consent: a first one, or a change whose earlier address was deleted meanwhile. */
export const AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED_CODE =
  'AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED' as const;
/** The address is another account's recovery email; told only after the code sent to it is right. */
export const AUTH_RECOVERY_EMAIL_IN_USE_CODE = 'AUTH_RECOVERY_EMAIL_IN_USE' as const;

/** `GET /auth/recovery-email`: none, or the one registered address, shown in full (D-K4). */
export const recoveryEmailStatusResponseSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('NONE') }),
  z.strictObject({ status: z.literal('REGISTERED'), email: z.email() }),
]);

export const recoveryEmailCodeFailureCodeSchema = z.enum([
  AUTH_RECOVERY_EMAIL_SCHOOL_ADDRESS_CODE,
  AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED_CODE,
]);

/** `POST /auth/recovery-email/code`. Too many requests answer with the 429 error envelope, not here. */
export const recoveryEmailCodeResponseSchema = z.discriminatedUnion('success', [
  z.strictObject({ success: z.literal(true) }),
  genericErrorResponseSchema.extend({
    success: z.literal(false),
    code: recoveryEmailCodeFailureCodeSchema,
  }),
]);

export const recoveryEmailSaveFailureCodeSchema = z.enum([
  AUTH_VERIFICATION_CODE_INVALID_CODE,
  AUTH_RECOVERY_EMAIL_CONSENT_REQUIRED_CODE,
  AUTH_RECOVERY_EMAIL_IN_USE_CODE,
]);

/** `POST /auth/recovery-email`: the saved address, and whether it replaced an earlier one (deleted at once). */
export const recoveryEmailSaveResponseSchema = z.discriminatedUnion('success', [
  z.strictObject({ success: z.literal(true), email: z.email(), replaced: z.boolean() }),
  genericErrorResponseSchema.extend({
    success: z.literal(false),
    code: recoveryEmailSaveFailureCodeSchema,
  }),
]);

/** `DELETE /auth/recovery-email`: the same success when nothing was registered. */
export const recoveryEmailDeleteResponseSchema = z.strictObject({ success: z.literal(true) });

/**
 * `POST /auth/find-email/code`: one success with no field that could tell a registered address from another
 * (OWASP same response, AU-R64 principle). Too many requests answer with the 429 error envelope.
 */
export const findEmailCodeResponseSchema = z.strictObject({ success: z.literal(true) });

/** `POST /auth/find-email/verify`: the login email, or one wrong-code failure whether the address is registered or not. */
export const findEmailVerifyResponseSchema = z.discriminatedUnion('success', [
  z.strictObject({ success: z.literal(true), loginEmail: z.email() }),
  genericErrorResponseSchema.extend({
    success: z.literal(false),
    code: z.literal(AUTH_VERIFICATION_CODE_INVALID_CODE),
  }),
]);

export type RecoveryEmailStatusResponse = z.infer<typeof recoveryEmailStatusResponseSchema>;
export type RecoveryEmailCodeFailureCode = z.infer<typeof recoveryEmailCodeFailureCodeSchema>;
export type RecoveryEmailCodeResponse = z.infer<typeof recoveryEmailCodeResponseSchema>;
export type RecoveryEmailSaveFailureCode = z.infer<typeof recoveryEmailSaveFailureCodeSchema>;
export type RecoveryEmailSaveResponse = z.infer<typeof recoveryEmailSaveResponseSchema>;
export type RecoveryEmailDeleteResponse = z.infer<typeof recoveryEmailDeleteResponseSchema>;
export type FindEmailCodeResponse = z.infer<typeof findEmailCodeResponseSchema>;
export type FindEmailVerifyResponse = z.infer<typeof findEmailVerifyResponseSchema>;
