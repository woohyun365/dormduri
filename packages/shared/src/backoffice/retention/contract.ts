import { z } from 'zod';
import { accessRequestStatusSchema } from '../contract.js';
import { cursorComplete, cursorMessage, pageQueryShape } from '../paging.js';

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

/** How long after its approval a disclosure request can be opened, once (OA-R11). */
export const RETENTION_DISCLOSURE_WINDOW_HOURS = 24;

/** A hold that is not a legal hold ends within this many years of its request (docs/policies/data-retention.md). */
export const RETENTION_HOLD_MAX_YEARS = 3;
/** A hold with no end or a later one is reviewed again this many years after its decision. */
export const RETENTION_HOLD_REVIEW_YEARS = 1;
/** An approved hold request that has not reached its targets is tried again this often. */
export const RETENTION_HOLD_RETRY_MINUTES = 10;
/** One that still waits after this long raises the alert (infra/observability/prometheus/rules/retention-alerts.yml). */
export const RETENTION_HOLD_OVERDUE_MINUTES = 30;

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

/** Why an approver rejects a request. A code, so no personal data slips into a sentence (OA-R7). */
export const retentionRequestRejectReasonSchema = z.enum([
  'EVIDENCE_NOT_CONFIRMED',
  'REASON_TARGET_MISMATCH',
  'TARGET_TOO_BROAD',
  'WRONG_TARGET',
  'DUPLICATE_REQUEST',
]);

// An approval has no reason to write: the single-approver exception takes the evidence document number of the request in
// its place (OA-R11).
export const retentionRequestApproveRequestSchema = z.strictObject({ contentDigest: digestSchema });
export const retentionRequestRejectRequestSchema = z.strictObject({
  contentDigest: digestSchema,
  reason: retentionRequestRejectReasonSchema,
});

const pageCursorSchema = z.object({ beforeTime: isoDateTimeSchema, beforeId: idSchema });

export const retentionRequestListQuerySchema = z
  .strictObject({
    kind: retentionRequestKindSchema.optional(),
    /** Only the requests that place, continue or release a hold (two kinds). */
    holds: z.stringbool().optional(),
    /** Only approved requests that were not carried out yet. */
    waiting: z.stringbool().optional(),
    status: accessRequestStatusSchema.optional(),
    ...pageQueryShape,
  })
  .refine(cursorComplete, cursorMessage);

/**
 * A request as listed and decided. `content` is what the request names; the digest covers it. `consumedAt` is when the
 * approved request was opened or carried out; an approved request without it is still waiting to run.
 */
export const retentionRequestSchema = z
  .object({
    id: idSchema,
    kind: retentionRequestKindSchema,
    status: accessRequestStatusSchema,
    contentDigest: digestSchema,
    content: retentionRequestCreateSchema,
    /**
     * How many vault objects of each kind the request named when it was made, so an approver who cannot look them up can
     * judge the request. Empty for retained identities and releases, and for an old request whose audit event, which
     * keeps the counts, is gone.
     */
    vaultObjectCounts: z.array(
      z.object({ target: retainedVaultObjectTargetSchema, count: z.number().int().min(1) }),
    ),
    requestedByAccountId: idSchema,
    expiresAt: isoDateTimeSchema,
    decidedByAccountId: idSchema.nullable(),
    closedAt: isoDateTimeSchema.nullable(),
    decisionReason: retentionRequestRejectReasonSchema.nullable(),
    selfApproved: z.boolean(),
    consumedAt: isoDateTimeSchema.nullable(),
    /**
     * Requests to place or continue a hold only. The earliest disposal among the targets when the request was made, null
     * when none has a deadline: a target disposed before the hold is carried out is not kept.
     */
    earliestDisposeAfter: isoDateTimeSchema.nullable().optional(),
    /**
     * Hold requests that were carried out only: how many retained identities and vault objects the hold or its release
     * reached. A hold that found every target disposed reached none.
     */
    appliedTargetCount: z.number().int().min(0).optional(),
    createdAt: isoDateTimeSchema,
  })
  .refine((request) => request.kind === request.content.kind, {
    path: ['content', 'kind'],
    message: 'the content is of another kind',
  });

export const retentionRequestListResponseSchema = z.object({
  requests: z.array(retentionRequestSchema),
  nextPage: pageCursorSchema.nullable(),
});
export const retentionRequestDetailResponseSchema = z.object({ request: retentionRequestSchema });
export const retentionDecisionResponseSchema = z.object({ request: retentionRequestSchema });

export const retentionHoldListQuerySchema = z
  .strictObject({
    /** Only the holds whose yearly review is due. */
    reviewDue: z.stringbool().optional(),
    ...pageQueryShape,
  })
  .refine(cursorComplete, cursorMessage);

/** A hold an approved request placed and nobody released yet: codes, counts and times, never the retained data. */
export const retentionHoldSchema = z.object({
  retentionCaseId: idSchema,
  reason: retentionHoldReasonSchema,
  legalHoldReason: retentionLegalHoldReasonSchema.nullable(),
  /** What the hold names. A hold on a retained identity also covers the vault objects of that member. */
  targetType: z.enum(['RETAINED_IDENTITY', 'RETAINED_VAULT_OBJECT']),
  identityCount: z.number().int().min(0),
  vaultObjectCounts: z.array(
    z.object({ target: retainedVaultObjectTargetSchema, count: z.number().int().min(1) }),
  ),
  /** null: no end, a legal hold only. */
  holdUntil: isoDateTimeSchema.nullable(),
  /** null: a hold of a year or less is not reviewed. */
  reviewDueAt: isoDateTimeSchema.nullable(),
  reviewDue: z.boolean(),
  /** The document of the last approved request; null once that request was purged. */
  evidenceDocumentNumber: retentionEvidenceDocumentNumberSchema.nullable(),
  placedAt: isoDateTimeSchema,
  /**
   * A request about this hold that waits for its decision or for its execution, the one that placed it included. No
   * other request about the hold is taken while there is one.
   */
  openRequest: z
    .object({ id: idSchema, kind: retentionRequestKindSchema, status: accessRequestStatusSchema })
    .nullable(),
});

export const retentionHoldListResponseSchema = z.object({
  holds: z.array(retentionHoldSchema),
  /** What waits over every page: holds whose review is due, and approved requests that were not carried out yet. */
  attention: z.object({
    reviewDue: z.number().int().min(0),
    waiting: z.number().int().min(0),
  }),
  nextPage: pageCursorSchema.nullable(),
});
/** One hold with the targets a request to continue it names again. */
export const retentionHoldDetailResponseSchema = z.object({
  hold: retentionHoldSchema,
  target: retentionTargetSchema,
});

/**
 * Finds the retained identities of an email, or one by its id, to name them in a request. The email and the ids go in the
 * body, so they are in no URL; the API keeps only the ids it found in the audit.
 */
export const retentionLookupRequestSchema = z.union([
  z.strictObject({ email: emailSchema }),
  z.strictObject({ retainedIdentityId: idSchema }),
]);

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
 * Finds the vault objects of one kind that a retained identity has, newest first, or one object by its id. Sent in the
 * body like the identity lookup, so `limit` is a number and not query text.
 */
export const retentionVaultObjectLookupRequestSchema = z.union([
  z
    .strictObject({
      retainedIdentityId: idSchema,
      target: retainedVaultObjectTargetSchema,
      ...pageQueryShape,
      limit: z.number().int().min(1).max(100).default(50),
    })
    .refine(cursorComplete, cursorMessage),
  z.strictObject({ retainedVaultObjectId: idSchema }),
]);

/** What a vault object lookup shows: id, kind, times and hold reasons, never the retained payload or another id. */
export const retentionVaultObjectLookupResponseSchema = z.object({
  objects: z.array(
    z.object({
      retainedVaultObjectId: idSchema,
      target: retainedVaultObjectTargetSchema,
      retainedAt: isoDateTimeSchema,
      /** null while an unreleased hold has no end. */
      disposeAfter: isoDateTimeSchema.nullable(),
      activeHoldReasons: z.array(retentionCaseReasonSchema),
    }),
  ),
  nextPage: pageCursorSchema.nullable(),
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

export type RetentionHoldListQuery = z.infer<typeof retentionHoldListQuerySchema>;
export type RetentionHold = z.infer<typeof retentionHoldSchema>;
export type RetentionHoldListResponse = z.infer<typeof retentionHoldListResponseSchema>;
export type RetentionHoldDetailResponse = z.infer<typeof retentionHoldDetailResponseSchema>;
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
export type RetentionRequestRejectReason = z.infer<typeof retentionRequestRejectReasonSchema>;
export type RetentionRequestApproveRequest = z.infer<typeof retentionRequestApproveRequestSchema>;
export type RetentionRequestRejectRequest = z.infer<typeof retentionRequestRejectRequestSchema>;
export type RetentionRequestListQuery = z.infer<typeof retentionRequestListQuerySchema>;
export type RetentionRequest = z.infer<typeof retentionRequestSchema>;
export type RetentionLookupRequest = z.infer<typeof retentionLookupRequestSchema>;
export type RetentionLookupResponse = z.infer<typeof retentionLookupResponseSchema>;
export type RetentionVaultObjectLookupRequest = z.infer<
  typeof retentionVaultObjectLookupRequestSchema
>;
export type RetentionVaultObjectLookupResponse = z.infer<
  typeof retentionVaultObjectLookupResponseSchema
>;
export type RetentionDisclosureResponse = z.infer<typeof retentionDisclosureResponseSchema>;
