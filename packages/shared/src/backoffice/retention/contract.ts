import { z } from 'zod';
import {
  accessRequestApproveRequestSchema,
  accessRequestRejectRequestSchema,
  accessRequestStatusSchema,
} from '../contract.js';

/**
 * Retained personal data (RRPD) requests of the backoffice (docs/policies/operator-access.md OA-R11,
 * docs/policies/data-retention.md). The retention officer asks to open retained data or to place or release a hold, and an
 * approver decides the request like a role request (OA-R9: digest, seven-day expiry, single-approver exception). A
 * request carries codes, ids and an evidence document number only, never free text (OA-R7).
 */

const idSchema = z.uuid();
const isoDateTimeSchema = z.iso.datetime({ offset: true });
const digestSchema = z.string().regex(/^[a-f0-9]{64}$/u);
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const retentionRequestKindSchema = z.enum([
  'RETENTION_DISCLOSURE',
  'RETENTION_HOLD',
  'RETENTION_HOLD_RELEASE',
]);

/** Why retained data is opened; the values of the database enum `RetentionAccessReason`. */
export const retentionAccessReasonSchema = z.enum([
  'LAW_ENFORCEMENT_REQUEST',
  'REPORT_REVIEW',
  'DISPUTE_RESPONSE',
  'ENFORCEMENT_REVIEW',
  'SECURITY_AUDIT',
  'RETENTION_EXPIRY_REVIEW',
]);

/** The only reasons whose disclosure may include an export (a file the Web builds from the disclosure). */
export const RETENTION_EXPORT_REASONS = ['LAW_ENFORCEMENT_REQUEST', 'DISPUTE_RESPONSE'] as const;

/** Why a hold keeps data past its deadline: values of the database enum `RetentionCaseReason` a request may name. */
export const retentionHoldReasonSchema = z.enum([
  'LEGAL_HOLD',
  'DISPUTE_RESPONSE',
  'REPORT_REVIEW',
  'ENFORCEMENT_RECORD',
]);

/** The kind of a legal hold; the values of the database enum `LegalHoldReason`. */
export const retentionLegalHoldReasonSchema = z.enum([
  'LAW_ENFORCEMENT_REQUEST',
  'INTERNAL_DISPUTE_REVIEW',
  'SAFETY_INCIDENT',
  'ADMIN_LEGAL_REVIEW',
]);

/** Why a hold ends; the code the retention library writes as the hold's release reason. */
export const retentionHoldReleaseReasonSchema = z.enum([
  'LEGAL_HOLD_LIFTED',
  'DISPUTE_RESOLVED',
  'REPORT_CLOSED',
  'REVIEW_ENDED',
]);

/** Every reason a retention case has; the values of the database enum `RetentionCaseReason`. */
export const retentionCaseReasonSchema = z.enum([
  'ACCOUNT_DELETION',
  'REPORT_REVIEW',
  'ENFORCEMENT_RECORD',
  'DISPUTE_RESPONSE',
  'LEGAL_HOLD',
  'ADMIN_MANUAL',
  'CHAT_THREAD_ARCHIVE',
]);

/** What a vault object retains; the values of the database enum `RetainedVaultObjectTarget`. */
export const retainedVaultObjectTargetSchema = z.enum([
  'CHAT_MESSAGE_BODY',
  'SEASON_PROFILE_HISTORY',
  'MATCH_HISTORY_ENTRY',
  'NICKNAME_AUDIT_EVENT',
  'ACADEMIC_IDENTITY_AUDIT_EVENT',
  'AUTH_SECURITY_RECORD',
  'CHAT_MESSAGE_SEGMENT',
]);

/** The identifier fields a disclosure of a retained identity may open. A vault object opens whole. */
export const retainedIdentityItemSchema = z.enum(['EMAIL', 'ORIGINAL_USER_ID']);

/**
 * The number of the document the request rests on (a warrant, a dispute or a report case). Letters, digits, Hangul and
 * `._/-` only, so no sentence fits.
 */
export const retentionEvidenceDocumentNumberSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9가-힣._/-]{1,64}$/u);

/** The most targets one request names; they are opened or held together. */
export const RETENTION_REQUEST_MAX_TARGETS = 1000;

const targetIdsSchema = z
  .array(idSchema)
  .min(1)
  .max(RETENTION_REQUEST_MAX_TARGETS)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'target ids repeat' });

/** Retained identities (anchors) or vault objects; one request names one kind. */
export const retentionTargetSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('RETAINED_IDENTITY'), ids: targetIdsSchema }),
  z.strictObject({ type: z.literal('RETAINED_VAULT_OBJECT'), ids: targetIdsSchema }),
]);

const disclosureRequestCreateSchema = z
  .strictObject({
    kind: z.literal('RETENTION_DISCLOSURE'),
    reason: retentionAccessReasonSchema,
    evidenceDocumentNumber: retentionEvidenceDocumentNumberSchema,
    target: retentionTargetSchema,
    /** Required for retained identities and refused for vault objects. */
    identityItems: z.array(retainedIdentityItemSchema).min(1).optional(),
    includeExport: z.boolean().default(false),
  })
  .superRefine((request, context) => {
    const identity = request.target.type === 'RETAINED_IDENTITY';
    if (identity && request.identityItems === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['identityItems'],
        message: 'identity items required',
      });
    }
    if (!identity && request.identityItems !== undefined) {
      context.addIssue({
        code: 'custom',
        path: ['identityItems'],
        message: 'vault objects open whole',
      });
    }
    if (
      request.identityItems &&
      new Set(request.identityItems).size !== request.identityItems.length
    ) {
      context.addIssue({
        code: 'custom',
        path: ['identityItems'],
        message: 'identity items repeat',
      });
    }
    const exportReasons: readonly string[] = RETENTION_EXPORT_REASONS;
    if (request.includeExport && !exportReasons.includes(request.reason)) {
      context.addIssue({
        code: 'custom',
        path: ['includeExport'],
        message: 'export not allowed for this reason',
      });
    }
  });

/**
 * Places a hold, or continues the hold of a case under review (`retentionCaseId`). No end (`holdUntil` null) is for a
 * legal hold only; the API also refuses an end more than three years after the request.
 */
const holdRequestCreateSchema = z
  .strictObject({
    kind: z.literal('RETENTION_HOLD'),
    reason: retentionHoldReasonSchema,
    legalHoldReason: retentionLegalHoldReasonSchema.optional(),
    evidenceDocumentNumber: retentionEvidenceDocumentNumberSchema,
    target: retentionTargetSchema,
    holdUntil: isoDateTimeSchema.nullable(),
    retentionCaseId: idSchema.optional(),
  })
  .superRefine((request, context) => {
    const legal = request.reason === 'LEGAL_HOLD';
    if (legal !== (request.legalHoldReason !== undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['legalHoldReason'],
        message: 'a legal hold and only a legal hold names its kind',
      });
    }
    if (!legal && request.holdUntil === null) {
      context.addIssue({
        code: 'custom',
        path: ['holdUntil'],
        message: 'only a legal hold has no end',
      });
    }
  });

const holdReleaseRequestCreateSchema = z.strictObject({
  kind: z.literal('RETENTION_HOLD_RELEASE'),
  retentionCaseId: idSchema,
  releaseReason: retentionHoldReleaseReasonSchema,
  evidenceDocumentNumber: retentionEvidenceDocumentNumberSchema,
});

export const retentionRequestCreateSchema = z.discriminatedUnion('kind', [
  disclosureRequestCreateSchema,
  holdRequestCreateSchema,
  holdReleaseRequestCreateSchema,
]);

// Approve and reject read like the role and legal requests. The single-approver exception takes the evidence document
// number in place of a reason (OA-R11), so its reason may stay empty.
export const retentionRequestApproveRequestSchema = accessRequestApproveRequestSchema;
export const retentionRequestRejectRequestSchema = accessRequestRejectRequestSchema;

const pageQueryShape = {
  beforeTime: isoDateTimeSchema.optional(),
  beforeId: idSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
};
const cursorComplete = (query: { beforeTime?: string; beforeId?: string }) =>
  (query.beforeTime === undefined) === (query.beforeId === undefined);
const cursorMessage = { message: 'beforeTime and beforeId go together' };
const pageCursorSchema = z.object({ beforeTime: isoDateTimeSchema, beforeId: idSchema });

export const retentionRequestListQuerySchema = z
  .strictObject({
    kind: retentionRequestKindSchema.optional(),
    status: accessRequestStatusSchema.optional(),
    ...pageQueryShape,
  })
  .refine(cursorComplete, cursorMessage);

/**
 * A request as listed and decided. `content` is what the request names; the digest covers it. `consumedAt` is when the
 * approved request was opened or carried out; an approved request without it is still waiting to run.
 */
export const retentionRequestSchema = z.object({
  id: idSchema,
  kind: retentionRequestKindSchema,
  status: accessRequestStatusSchema,
  contentDigest: digestSchema,
  content: retentionRequestCreateSchema,
  requestedByAccountId: idSchema,
  expiresAt: isoDateTimeSchema,
  decidedByAccountId: idSchema.nullable(),
  closedAt: isoDateTimeSchema.nullable(),
  decisionReason: z.string().nullable(),
  selfApproved: z.boolean(),
  consumedAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
});

export const retentionRequestListResponseSchema = z.object({
  requests: z.array(retentionRequestSchema),
  nextPage: pageCursorSchema.nullable(),
});
export const retentionRequestDetailResponseSchema = z.object({ request: retentionRequestSchema });
export const retentionDecisionResponseSchema = z.object({ request: retentionRequestSchema });

/**
 * Finds the retained identities of an email, to name them in a request. The email goes in the body, so it is in no URL;
 * the API keeps only the ids it found in the audit.
 */
export const retentionLookupRequestSchema = z.strictObject({ email: emailSchema });

/** What a lookup shows: ids, deadlines and hold reasons, never the identifier payload. */
export const retentionLookupResponseSchema = z.object({
  identities: z.array(
    z.object({
      retainedIdentityId: idSchema,
      deletedAt: isoDateTimeSchema,
      /** null while an unreleased hold has no end. */
      disposeAfter: isoDateTimeSchema.nullable(),
      activeHoldReasons: z.array(retentionCaseReasonSchema),
    }),
  ),
});

/**
 * The one opening of an approved disclosure request (OA-R11): the approved targets and items in the clear, once, with the
 * operator and time the screen puts in its watermark. A target that could not be opened is listed in `unavailable` and
 * recorded as denied.
 */
export const retentionDisclosureResponseSchema = z.object({
  requestId: idSchema,
  openedAt: isoDateTimeSchema,
  openedByAccountId: idSchema,
  includeExport: z.boolean(),
  identities: z.array(
    z.object({
      retainedIdentityId: idSchema,
      email: z.string().max(254).optional(),
      originalUserId: z.string().max(128).optional(),
    }),
  ),
  vaultObjects: z.array(
    z.object({
      retainedVaultObjectId: idSchema,
      target: retainedVaultObjectTargetSchema,
      retainedAt: isoDateTimeSchema,
      payloadSchemaVersion: z.number().int().min(1),
      /** The payload as the retention library parser returns it for this target. */
      payload: z.record(z.string(), z.unknown()),
    }),
  ),
  unavailable: z.array(
    z.object({ type: z.enum(['RETAINED_IDENTITY', 'RETAINED_VAULT_OBJECT']), id: idSchema }),
  ),
});

export type RetentionRequestKind = z.infer<typeof retentionRequestKindSchema>;
export type RetentionAccessReason = z.infer<typeof retentionAccessReasonSchema>;
export type RetentionHoldReason = z.infer<typeof retentionHoldReasonSchema>;
export type RetentionLegalHoldReason = z.infer<typeof retentionLegalHoldReasonSchema>;
export type RetentionHoldReleaseReason = z.infer<typeof retentionHoldReleaseReasonSchema>;
export type RetentionCaseReason = z.infer<typeof retentionCaseReasonSchema>;
export type RetainedVaultObjectTarget = z.infer<typeof retainedVaultObjectTargetSchema>;
export type RetainedIdentityItem = z.infer<typeof retainedIdentityItemSchema>;
export type RetentionTarget = z.infer<typeof retentionTargetSchema>;
export type RetentionRequestCreate = z.infer<typeof retentionRequestCreateSchema>;
export type RetentionRequestApproveRequest = z.infer<typeof retentionRequestApproveRequestSchema>;
export type RetentionRequestRejectRequest = z.infer<typeof retentionRequestRejectRequestSchema>;
export type RetentionRequestListQuery = z.infer<typeof retentionRequestListQuerySchema>;
export type RetentionRequest = z.infer<typeof retentionRequestSchema>;
export type RetentionLookupRequest = z.infer<typeof retentionLookupRequestSchema>;
export type RetentionLookupResponse = z.infer<typeof retentionLookupResponseSchema>;
export type RetentionDisclosureResponse = z.infer<typeof retentionDisclosureResponseSchema>;
