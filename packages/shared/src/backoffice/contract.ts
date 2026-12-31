import { z } from 'zod';
import {
  replySupportTicketRequestSchema,
  resolveSupportTicketRequestSchema,
  supportAppealCategorySchema,
  supportFaqSurfaceSchema,
  supportTicketCategorySchema,
  supportTicketStatusSchema,
} from '../support/contract.js';
import { cursorComplete, cursorMessage, pageQueryShape } from './paging.js';

/**
 * Backoffice API contract (apps/backoffice-api ↔ apps/backoffice-web BFF). The browser never calls
 * the backoffice API; the BFF forwards these bodies and keeps the session token in its own cookie.
 */

// Permissions an operator role can hold (docs/policies/operator-access.md). The restricted permissions
// (`admin:restricted:*`: retained vault read, export and hold, OA-R11) are listed so a role bundle can name them; which
// bundle holds them is `ROLE_PERMISSIONS` in the backoffice API (`permissions.ts`).
export const backofficePermissionSchema = z.enum([
  'admin:account:invite',
  'admin:account:deactivate',
  'admin:account:password-reset',
  'admin:access:request',
  'admin:access:approve',
  'admin:audit:read',
  'admin:audit:review',
  'admin:legal:edit',
  'admin:legal:approve',
  'admin:notice:edit',
  'admin:notice:publish',
  'admin:faq:edit',
  'admin:faq:publish',
  'admin:operations:read',
  'admin:support:read',
  'admin:support:reply',
  'admin:report:read',
  'admin:report:decide',
  'admin:sanction:decide',
  'admin:appeal:decide',
  'admin:user:read',
  'admin:user:session-end',
  'admin:user:nickname-enforce',
  'admin:user:academic-grant',
  'admin:moderation:term-write',
  'admin:moderation:nickname-review',
  'admin:feedback:read',
  'admin:metrics:read',
  'admin:promotion-link:write',
  'admin:retention:approve',
  'admin:restricted:retained-vault-read',
  'admin:restricted:retained-vault-export',
  'admin:restricted:retention-hold',
]);
export type BackofficePermission = z.infer<typeof backofficePermissionSchema>;

// The permissions each role holds are `ROLE_PERMISSIONS` in the backoffice API (`permissions.ts`).
export const backofficeRoleSchema = z.enum([
  'OWNER',
  'AUDITOR',
  'LEGAL_EDITOR',
  'LEGAL_APPROVER',
  'CONTENT_EDITOR',
  'SUPPORT_OPERATOR',
  'RETENTION_OFFICER',
]);
export type BackofficeRole = z.infer<typeof backofficeRoleSchema>;

export const backofficeSessionScopeSchema = z.enum(['FULL', 'RECOVERY']);
export type BackofficeSessionScope = z.infer<typeof backofficeSessionScopeSchema>;

const idSchema = z.uuid();
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const displayNameSchema = z.string().trim().min(1).max(80);
// Operators choose a long password; the second factor (passkey) carries the phishing resistance.
export const BACKOFFICE_PASSWORD_MIN_LENGTH = 12;
export const BACKOFFICE_PASSWORD_MAX_LENGTH = 128;
const passwordSchema = z
  .string()
  .min(BACKOFFICE_PASSWORD_MIN_LENGTH)
  .max(BACKOFFICE_PASSWORD_MAX_LENGTH);
const reasonSchema = z.string().trim().min(1).max(500);
const oneTimeCodeSchema = z.string().trim().min(16).max(128);
const totpCodeSchema = z.string().regex(/^\d{6}$/u);
const recoveryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/u);
const contentDigestSchema = z.string().regex(/^[a-f0-9]{64}$/u);

// WebAuthn credential JSON from the browser. The server library verifies every inner field; the
// contract only bounds the shape and size before it reaches the verifier.
const base64UrlSchema = z
  .string()
  .min(1)
  .max(16_384)
  .regex(/^[A-Za-z0-9_-]+$/u);
export const webAuthnRegistrationCredentialSchema = z.object({
  id: base64UrlSchema,
  rawId: base64UrlSchema,
  type: z.literal('public-key'),
  response: z.object({
    clientDataJSON: base64UrlSchema,
    attestationObject: base64UrlSchema,
    transports: z.array(z.string().max(32)).max(8).optional(),
  }),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
});
export const webAuthnAuthenticationCredentialSchema = z.object({
  id: base64UrlSchema,
  rawId: base64UrlSchema,
  type: z.literal('public-key'),
  response: z.object({
    clientDataJSON: base64UrlSchema,
    authenticatorData: base64UrlSchema,
    signature: base64UrlSchema,
    userHandle: base64UrlSchema.optional(),
  }),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
});

export const loginPasswordRequestSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1).max(BACKOFFICE_PASSWORD_MAX_LENGTH),
});
export const loginPasskeyRequestSchema = z.strictObject({
  challengeId: idSchema,
  credential: webAuthnAuthenticationCredentialSchema,
});
export const loginTotpRequestSchema = z.strictObject({
  challengeId: idSchema,
  code: totpCodeSchema,
});
export const loginRecoveryCodeRequestSchema = z.strictObject({
  challengeId: idSchema,
  code: recoveryCodeSchema,
});

export const registrationOptionsRequestSchema = z.strictObject({
  code: oneTimeCodeSchema,
});
export const registrationRequestSchema = z.strictObject({
  code: oneTimeCodeSchema,
  password: passwordSchema,
  challengeId: idSchema,
  credential: webAuthnRegistrationCredentialSchema,
  passkeyLabel: z.string().trim().min(1).max(60).optional(),
});

export const reauthenticationRequestSchema = z.strictObject({
  challengeId: idSchema,
  credential: webAuthnAuthenticationCredentialSchema,
});
export const passkeyRegistrationRequestSchema = z.strictObject({
  challengeId: idSchema,
  credential: webAuthnRegistrationCredentialSchema,
  label: z.string().trim().min(1).max(60).optional(),
});
export const totpConfirmRequestSchema = z.strictObject({
  code: totpCodeSchema,
});
/** The operator's own password. The recent re-authentication stands in for the current password (OA-R4). */
export const passwordChangeRequestSchema = z.strictObject({
  newPassword: passwordSchema,
});
/** Sent without a session. The code alone finds the account, so the request names none. */
export const passwordResetCompleteRequestSchema = z.strictObject({
  code: oneTimeCodeSchema,
  newPassword: passwordSchema,
});

export const invitationCreateRequestSchema = z.strictObject({
  email: emailSchema,
  displayName: displayNameSchema,
});
export const accountDeactivateRequestSchema = z.strictObject({
  reason: reasonSchema,
});

export const accessRequestKindSchema = z.enum(['ROLE_GRANT', 'ROLE_REVOKE']);
export type AccessRequestKind = z.infer<typeof accessRequestKindSchema>;
export const accessRequestStatusSchema = z.enum([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
]);
export const accessRequestCreateRequestSchema = z.strictObject({
  kind: accessRequestKindSchema,
  targetAccountId: idSchema,
  targetRole: backofficeRoleSchema,
  reason: reasonSchema.optional(),
});
export const accessRequestApproveRequestSchema = z.strictObject({
  contentDigest: contentDigestSchema,
  // Required only for the single-approver exception (operator-access.md OA-R9).
  reason: reasonSchema.optional(),
});
export const accessRequestRejectRequestSchema = z.strictObject({
  contentDigest: contentDigestSchema,
  reason: reasonSchema,
});
/** The page cursor of the newest-first lists (`paging.ts`). */
export interface PageCursor {
  readonly beforeTime: string;
  readonly beforeId: string;
}

export const accessRequestListQuerySchema = z
  .strictObject({ status: accessRequestStatusSchema.optional(), ...pageQueryShape })
  .refine(cursorComplete, cursorMessage);

export const auditEventsQuerySchema = z
  .strictObject(pageQueryShape)
  .refine(cursorComplete, cursorMessage);
export const auditReviewRequestSchema = z.strictObject({
  note: z.string().trim().min(1).max(500).optional(),
});

/** Days a privacy request may take from the day it was received (support ticket category `PRIVACY_REQUEST`). */
export const PRIVACY_REQUEST_DUE_DAYS = 10;

/**
 * Support ticket queue. The wait is the time since the last message. The appeal kind narrows appeals only, and the
 * deadline filter and order narrow privacy requests only, so each names its category. `awaitingOperator` reads the
 * tickets whose next step is an operator's. It names their statuses itself, and a deadline also runs while the member is
 * asked, so it goes with neither a status nor a deadline. The cursor is the API's own text.
 */
export const backofficeSupportTicketQueueQuerySchema = z
  .strictObject({
    status: supportTicketStatusSchema.optional(),
    awaitingOperator: z.stringbool({ truthy: ['true'], falsy: ['false'] }).optional(),
    category: supportTicketCategorySchema.optional(),
    appealCategory: supportAppealCategorySchema.optional(),
    minWaitSeconds: z.coerce.number().int().min(0).optional(),
    dueWithinDays: z.coerce.number().int().min(0).max(PRIVACY_REQUEST_DUE_DAYS).optional(),
    sort: z.enum(['LONGEST_WAIT', 'NEWEST', 'PRIVACY_REQUEST_DUE']).default('LONGEST_WAIT'),
    cursor: z.string().trim().min(1).max(512).optional(),
    limit: pageQueryShape.limit,
  })
  .refine((query) => query.appealCategory === undefined || query.category === 'APPEAL', {
    path: ['appealCategory'],
    message: 'appealCategory narrows the APPEAL category',
  })
  .refine(
    (query) =>
      (query.dueWithinDays === undefined && query.sort !== 'PRIVACY_REQUEST_DUE') ||
      query.category === 'PRIVACY_REQUEST',
    { path: ['category'], message: 'a deadline belongs to the PRIVACY_REQUEST category' },
  )
  .refine(
    (query) =>
      query.awaitingOperator !== true ||
      (query.status === undefined &&
        query.dueWithinDays === undefined &&
        query.sort !== 'PRIVACY_REQUEST_DUE'),
    {
      path: ['awaitingOperator'],
      message: 'awaitingOperator goes with neither a status nor a deadline',
    },
  );

/**
 * The operator requests of `@repo/shared/support`, with the `statusChangedAt` the operator read. The API refuses one as a
 * conflict when the member or another operator moved the ticket since, so an answer never passes a message unread.
 */
const seenTicketStateShape = { expectedStatusChangedAt: z.iso.datetime({ offset: true }) };
export const backofficeSupportTicketReplyRequestSchema =
  replySupportTicketRequestSchema.extend(seenTicketStateShape);
/** Resolves or closes the ticket without a message. */
export const backofficeSupportTicketResolveRequestSchema =
  resolveSupportTicketRequestSchema.extend(seenTicketStateShape);

const faqPlacementsSchema = z
  .array(
    z.strictObject({
      surface: supportFaqSurfaceSchema,
      sortOrder: z.number().int().min(0).max(9_999),
    }),
  )
  .refine((rows) => new Set(rows.map((row) => row.surface)).size === rows.length, {
    message: 'one placement per surface',
  });

/** A new article is a draft: it is shown only after a publication request. */
export const backofficeFaqArticleCreateRequestSchema = z.strictObject({
  category: supportTicketCategorySchema,
  question: z.string().trim().min(1).max(200),
  answer: z.string().trim().min(1).max(4_000),
  placements: faqPlacementsSchema,
});
/**
 * Replaces the content and placements. `expectedUpdatedAt` is the `updatedAt` the operator read; the API refuses the
 * request as a conflict when the article changed since, so one operator does not overwrite another.
 */
export const backofficeFaqArticleUpdateRequestSchema =
  backofficeFaqArticleCreateRequestSchema.extend({
    expectedUpdatedAt: z.iso.datetime({ offset: true }),
  });
/** Publishes (`true`) or takes down (`false`) the version the operator read. */
export const backofficeFaqPublicationRequestSchema = z.strictObject({
  published: z.boolean(),
  expectedUpdatedAt: z.iso.datetime({ offset: true }),
});
export const backofficeFaqArticleListQuerySchema = z.strictObject({
  category: supportTicketCategorySchema.optional(),
  surface: supportFaqSurfaceSchema.optional(),
  published: z.stringbool({ truthy: ['true'], falsy: ['false'] }).optional(),
});

export const backofficeSupportInquiryStatsDaysSchema = z.literal([7, 30, 90]);
export const backofficeSupportInquiryStatsQuerySchema = z.strictObject({
  days: z.coerce.number().pipe(backofficeSupportInquiryStatsDaysSchema).default(30),
});

export type BackofficeSupportTicketReplyRequest = z.infer<
  typeof backofficeSupportTicketReplyRequestSchema
>;
export type BackofficeSupportTicketResolveRequest = z.infer<
  typeof backofficeSupportTicketResolveRequestSchema
>;
export type BackofficeSupportTicketQueueQuery = z.infer<
  typeof backofficeSupportTicketQueueQuerySchema
>;
export type BackofficeFaqArticleCreateRequest = z.infer<
  typeof backofficeFaqArticleCreateRequestSchema
>;
export type BackofficeFaqArticleUpdateRequest = z.infer<
  typeof backofficeFaqArticleUpdateRequestSchema
>;
export type BackofficeFaqPublicationRequest = z.infer<typeof backofficeFaqPublicationRequestSchema>;
export type BackofficeFaqArticleListQuery = z.infer<typeof backofficeFaqArticleListQuerySchema>;
export type BackofficeSupportInquiryStatsQuery = z.infer<
  typeof backofficeSupportInquiryStatsQuerySchema
>;

export type LoginPasswordRequest = z.infer<typeof loginPasswordRequestSchema>;
export type LoginPasskeyRequest = z.infer<typeof loginPasskeyRequestSchema>;
export type LoginTotpRequest = z.infer<typeof loginTotpRequestSchema>;
export type LoginRecoveryCodeRequest = z.infer<typeof loginRecoveryCodeRequestSchema>;
export type RegistrationOptionsRequest = z.infer<typeof registrationOptionsRequestSchema>;
export type RegistrationRequest = z.infer<typeof registrationRequestSchema>;
export type ReauthenticationRequest = z.infer<typeof reauthenticationRequestSchema>;
export type PasskeyRegistrationRequest = z.infer<typeof passkeyRegistrationRequestSchema>;
export type TotpConfirmRequest = z.infer<typeof totpConfirmRequestSchema>;
export type PasswordChangeRequest = z.infer<typeof passwordChangeRequestSchema>;
export type PasswordResetCompleteRequest = z.infer<typeof passwordResetCompleteRequestSchema>;
export type InvitationCreateRequest = z.infer<typeof invitationCreateRequestSchema>;
export type AccountDeactivateRequest = z.infer<typeof accountDeactivateRequestSchema>;
export type AccessRequestCreateRequest = z.infer<typeof accessRequestCreateRequestSchema>;
export type AccessRequestApproveRequest = z.infer<typeof accessRequestApproveRequestSchema>;
export type AccessRequestRejectRequest = z.infer<typeof accessRequestRejectRequestSchema>;
export type AccessRequestListQuery = z.infer<typeof accessRequestListQuerySchema>;
export type AuditEventsQuery = z.infer<typeof auditEventsQuerySchema>;
export type AuditReviewRequest = z.infer<typeof auditReviewRequestSchema>;

/** Error codes the backoffice API returns in `{ error: { code } }`. The BFF maps them to UI text. */
export const backofficeErrorCodeSchema = z.enum([
  'invalid_request',
  'authentication_failed',
  'session_required',
  'session_expired',
  'recovery_scope',
  'reauthentication_required',
  'permission_denied',
  'not_found',
  'conflict',
  'rate_limited',
  'internal_error',
]);
export type BackofficeErrorCode = z.infer<typeof backofficeErrorCodeSchema>;
