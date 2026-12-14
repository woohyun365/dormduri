import { z } from 'zod';
import { authenticatedSessionUserSchema } from '../../user/primitives.js';

export const apiSessionRejectionReasonSchema = z.enum([
  'MISSING_TOKEN',
  'MALFORMED_TOKEN',
  'SESSION_NOT_FOUND',
  'SESSION_REVOKED',
  'ACCESS_EXPIRED',
  'SESSION_EXPIRED',
  'ACCOUNT_DELETED',
  'ACCOUNT_IDENTITY_INCOMPLETE',
]);

/**
 * The API refuses a request from a member who owes reconsent (legal-basis LB-R11) with HTTP 403 and this code,
 * except the routes that sign out, renew, read the session, reconsent or delete the account.
 */
export const AUTH_RECONSENT_REQUIRED_CODE = 'AUTH_RECONSENT_REQUIRED' as const;

/**
 * The API refuses a request from a synthetic account (CD smoke, cron, Owner check) with HTTP 403 and this code on
 * every route not marked for synthetic accounts: those keep to session, password, device, current-user, reconsent
 * and home dashboard reads, and never reach another member's data. Season and notice guides are public routes.
 */
export const AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED_CODE =
  'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED' as const;

export const apiSessionResponseSchema = z.discriminatedUnion('authenticated', [
  z.strictObject({
    authenticated: z.literal(true),
    user: authenticatedSessionUserSchema,
    /**
     * Present (always `true`) only while the member owes reconsent; the client sends them to the reconsent screen.
     * Leaving it out otherwise keeps the response readable by a client built before the field.
     */
    reconsentRequired: z.literal(true).optional(),
  }),
  z.strictObject({
    authenticated: z.literal(false),
    reason: apiSessionRejectionReasonSchema,
  }),
]);

export const browserSessionResolutionSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('authenticated'),
    user: authenticatedSessionUserSchema,
    /**
     * Carries the session response's reconsent mark to the browser: present (always `true`) only while the member
     * owes reconsent, so the screen sends them to the reconsent screen. Left out otherwise, like the session response.
     */
    reconsentRequired: z.literal(true).optional(),
  }),
  z.strictObject({
    status: z.literal('unauthenticated'),
  }),
  z.strictObject({
    status: z.literal('unavailable'),
    code: z.literal('AUTH_SESSION_UNAVAILABLE'),
  }),
]);

export type ApiSessionRejectionReason = z.infer<typeof apiSessionRejectionReasonSchema>;
export type ApiSessionResponse = z.infer<typeof apiSessionResponseSchema>;
export type BrowserSessionResolution = z.infer<typeof browserSessionResolutionSchema>;
