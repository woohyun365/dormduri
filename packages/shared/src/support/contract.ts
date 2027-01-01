import { z } from 'zod';
import { isoDateTimeStringSchema } from '../date/primitives.js';

export const supportTicketCategorySchema = z.enum([
  'ACCOUNT',
  'SEASON',
  'MATCHING',
  'REPORT_OR_BLOCK',
  'APPEAL',
  // Access, correction, deletion or suspension of the member's own personal data.
  'PRIVACY_REQUEST',
  'BUG',
  'OTHER',
]);
export const SupportTicketCategory = supportTicketCategorySchema.enum;

/** Where a published FAQ article is shown. */
export const supportFaqSurfaceSchema = z.enum(['SUPPORT_CENTER', 'LANDING']);
export const SupportFaqSurface = supportFaqSurfaceSchema.enum;

export const supportTicketStatusSchema = z.enum([
  'OPEN',
  'WAITING_USER',
  'WAITING_OPERATOR',
  'RESOLVED',
  'CLOSED',
]);
export const SupportTicketStatus = supportTicketStatusSchema.enum;

export const supportAppealCategorySchema = z.enum([
  'SANCTION',
  'TEMPORARY_RESTRICTION',
  'REPORT_RESULT',
  'CONTENT_ACTION',
]);
export const SupportAppealCategory = supportAppealCategorySchema.enum;

/** Days an appeal may take from the time it was received (docs/policies/incident-enforcement.md 이의 신청). */
export const APPEAL_DUE_DAYS = 7;

/** Days a privacy request may take from the day it was received (docs/policies/support-communication.md SC-R4). */
export const PRIVACY_REQUEST_DUE_DAYS = 10;

/**
 * A ticket whose next step is the member's closes after this many days without one. An appeal that waits for the member
 * does not: an operator decides it (docs/policies/support-communication.md SC-R2, closeIdleSupportTickets.sql).
 */
export const SUPPORT_TICKET_AUTO_CLOSE_DAYS = 14;

export const supportMessageSenderTypeSchema = z.enum(['USER', 'OPERATOR', 'SYSTEM']);
export const SupportMessageSenderType = supportMessageSenderTypeSchema.enum;

/**
 * What a restricted member's withdrawal request points at (support-communication SC-R4): a `PRIVACY_REQUEST` ticket
 * with this `relatedEntityId`. Only the withdrawal request route writes the value.
 */
export const SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID = 'account-withdrawal';

/** HTTP 403: a suspended or banned member opens only appeals and privacy requests (SC-R7). */
export const SUPPORT_TICKET_CATEGORY_RESTRICTED_CODE =
  'SUPPORT_TICKET_CATEGORY_RESTRICTED' as const;
/** HTTP 409: the member has appealed this measure already; a measure takes one appeal (incident-enforcement IE-R9). */
export const SUPPORT_APPEAL_ALREADY_SUBMITTED_CODE = 'SUPPORT_APPEAL_ALREADY_SUBMITTED' as const;
/** HTTP 409: the measure came from the decision on an appeal, which is final (incident-enforcement IE-R9). */
export const SUPPORT_APPEAL_DECISION_FINAL_CODE = 'SUPPORT_APPEAL_DECISION_FINAL' as const;

/** What an operator decided on an appeal against a measure: it stands, was taken back, or another took its place. */
export const supportAppealOutcomeSchema = z.enum(['UPHELD', 'REVOKED', 'CHANGED']);

/** The longest subject of a new inquiry (support-communication SC-R8). An older, longer one is still read whole. */
export const SUPPORT_SUBJECT_MAX_LENGTH = 50;
export const supportSubjectSchema = z.string().trim().min(1).max(SUPPORT_SUBJECT_MAX_LENGTH);
/** The longest text a member writes at once (SC-R8): an inquiry or what follows it. More goes in another message. */
export const SUPPORT_MESSAGE_MAX_LENGTH = 1_000;
/** The longest appeal (SC-R8), as long as a report's text: an appeal against a measure takes no second message. */
export const SUPPORT_APPEAL_MAX_LENGTH = 2_000;
/** What an operator writes: an answer, or an appeal that came by mail and is written down whole (SC-R8). */
export const supportOperatorBodySchema = z.string().trim().min(1).max(4_000);
const memberMessageBodySchema = z.string().trim().min(1).max(SUPPORT_MESSAGE_MAX_LENGTH);

/** How long the text of a new inquiry of this kind may be. */
export function supportBodyMaxLength(category: SupportTicketCategory | null): number {
  return category === SupportTicketCategory.APPEAL
    ? SUPPORT_APPEAL_MAX_LENGTH
    : SUPPORT_MESSAGE_MAX_LENGTH;
}
const supportTicketIdSchema = z.string().trim().min(1).max(128);
const supportCursorSchema = z.string().trim().min(1).max(512);

/** The appeals against a measure on the member; each points at the member's own enforcement notice. */
export function isEnforcementAppealCategory(
  appealCategory: SupportAppealCategory | null | undefined,
): appealCategory is 'SANCTION' | 'TEMPORARY_RESTRICTION' {
  return (
    appealCategory === SupportAppealCategory.SANCTION ||
    appealCategory === SupportAppealCategory.TEMPORARY_RESTRICTION
  );
}

function requireTicketRelations(
  value: {
    category: SupportTicketCategory;
    appealCategory?: SupportAppealCategory | null;
    relatedEntityId?: string | null;
  },
  ctx: z.RefinementCtx,
) {
  if (value.category === SupportTicketCategory.APPEAL && !value.appealCategory) {
    ctx.addIssue({
      code: 'custom',
      path: ['appealCategory'],
      message: 'appealCategory is required when category is APPEAL',
    });
  }

  if (
    value.category === SupportTicketCategory.APPEAL &&
    value.appealCategory === SupportAppealCategory.REPORT_RESULT &&
    !value.relatedEntityId
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['relatedEntityId'],
      message: 'relatedEntityId is required when appealCategory is REPORT_RESULT',
    });
  }

  if (
    value.category === SupportTicketCategory.APPEAL &&
    isEnforcementAppealCategory(value.appealCategory) &&
    !value.relatedEntityId
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['relatedEntityId'],
      message:
        'relatedEntityId is required when appealCategory is SANCTION or TEMPORARY_RESTRICTION',
    });
  }

  if (value.relatedEntityId === SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID) {
    ctx.addIssue({
      code: 'custom',
      path: ['relatedEntityId'],
      message: 'a withdrawal request is sent to its own route, which checks the password',
    });
  }
}

export const createSupportTicketRequestSchema = z
  .strictObject({
    category: supportTicketCategorySchema,
    subject: supportSubjectSchema,
    /** As long as its kind may be (`supportBodyMaxLength`). */
    body: z.string().trim().min(1),
    relatedEntityId: supportTicketIdSchema.optional().nullable(),
    appealCategory: supportAppealCategorySchema.optional().nullable(),
    emailReplyConsent: z.boolean().optional().default(false),
    /** The FAQ article the member opened last before writing. An id that is not published is dropped, not refused. */
    sourceFaqArticleId: supportTicketIdSchema.optional().nullable(),
  })
  .superRefine(requireTicketRelations)
  .superRefine(({ category, body }, ctx) => {
    const limit = supportBodyMaxLength(category);
    if (body.length > limit) {
      ctx.addIssue({
        code: 'custom',
        path: ['body'],
        message: `body of a ${category} ticket is at most ${limit} characters`,
      });
    }
  });

/** A page of an earlier version still turns this on or off. No mail follows it (SC-R5). */
export const updateSupportTicketEmailReplyConsentRequestSchema = z.strictObject({
  emailReplyConsent: z.boolean(),
});

/**
 * What a client reads from the 429 answer to a ticket over the hourly or daily limit; the other fields of the API error
 * body are dropped. `retryAt` is when the oldest counted ticket leaves its window.
 */
export const supportTicketRateLimitErrorSchema = z.object({
  code: z.literal('SUPPORT_TICKET_RATE_LIMITED'),
  retryAt: isoDateTimeStringSchema,
});

export const appendSupportTicketMessageRequestSchema = z.strictObject({
  body: memberMessageBodySchema,
});

export const replySupportTicketRequestSchema = z.strictObject({
  body: supportOperatorBodySchema,
  status: z.enum(['WAITING_USER', 'RESOLVED', 'CLOSED']).optional().default('WAITING_USER'),
});

export const resolveSupportTicketRequestSchema = z.strictObject({
  status: z.enum(['RESOLVED', 'CLOSED']).optional().default('RESOLVED'),
});

/** The two groups of a member's list: what is still open, in any state, and what is closed. */
export const supportTicketGroupSchema = z.enum(['ACTIVE', 'CLOSED']);

export const listSupportTicketsQuerySchema = z.strictObject({
  group: supportTicketGroupSchema.optional().nullable(),
  status: supportTicketStatusSchema.optional().nullable(),
  category: supportTicketCategorySchema.optional().nullable(),
  cursor: supportCursorSchema.optional().nullable(),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
});

export const HIDE_SUPPORT_TICKETS_MAX_IDS = 50;

/** Takes the member's own closed tickets out of their list; the tickets themselves stay. */
export const hideSupportTicketsRequestSchema = z.strictObject({
  ticketIds: z
    .array(supportTicketIdSchema)
    .min(1)
    .max(HIDE_SUPPORT_TICKETS_MAX_IDS)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'ticketIds must not repeat an id',
    }),
});

/** Without a surface the API answers for `SUPPORT_CENTER`. */
export const listSupportFaqQuerySchema = z.strictObject({
  category: supportTicketCategorySchema.optional().nullable(),
  surface: supportFaqSurfaceSchema.optional().nullable(),
});

export const supportTicketMessageSchema = z.strictObject({
  id: z.string().min(1),
  ticketId: z.string().min(1),
  senderType: supportMessageSenderTypeSchema,
  createdAt: isoDateTimeStringSchema,
  body: z.string().min(1),
});

export const supportTicketResponseSchema = z.strictObject({
  id: z.string().min(1),
  category: supportTicketCategorySchema,
  subject: z.string().min(1),
  status: supportTicketStatusSchema,
  relatedEntityId: z.string().min(1).nullable(),
  appealCategory: supportAppealCategorySchema.nullable(),
  /** No page shows it and no mail follows it; a client reads an answer without it too. */
  emailReplyConsent: z.boolean().optional(),
  lastMessageAt: isoDateTimeStringSchema,
  closedAt: isoDateTimeStringSchema.nullable(),
  createdAt: isoDateTimeStringSchema,
  updatedAt: isoDateTimeStringSchema,
});

export const supportTicketPageInfoSchema = z.strictObject({
  hasNextPage: z.boolean(),
  nextCursor: z.string().min(1).nullable(),
});

export const supportTicketListResponseSchema = z.strictObject({
  items: z.array(supportTicketResponseSchema),
  pageInfo: supportTicketPageInfoSchema,
});

export const supportTicketDetailResponseSchema = z.strictObject({
  ticket: z.strictObject({
    ...supportTicketResponseSchema.shape,
    /** The final decision on an appeal against a measure; sent only once there is one. */
    appealDecision: z
      .strictObject({ outcome: supportAppealOutcomeSchema, decidedAt: isoDateTimeStringSchema })
      .optional(),
  }),
  messages: z.array(supportTicketMessageSchema),
});

export const createSupportTicketResponseSchema = z.strictObject({
  ticket: supportTicketResponseSchema,
});

export const appendSupportTicketMessageResponseSchema = z.strictObject({
  ticket: supportTicketResponseSchema,
  message: supportTicketMessageSchema,
});

export const replySupportTicketResponseSchema = appendSupportTicketMessageResponseSchema;

export const resolveSupportTicketResponseSchema = z.strictObject({
  ticket: supportTicketResponseSchema,
});

export const updateSupportTicketEmailReplyConsentResponseSchema = z.strictObject({
  ticket: supportTicketResponseSchema,
});

/** An id of another member and one already out of the list are not told apart: neither is counted. */
export const hideSupportTicketsResponseSchema = z.strictObject({
  hiddenCount: z.number().int().min(0),
});

export const supportFaqItemSchema = z.strictObject({
  id: z.string().min(1),
  category: supportTicketCategorySchema,
  question: z.string().min(1),
  answer: z.string().min(1),
});

export const supportFaqListResponseSchema = z.strictObject({
  items: z.array(supportFaqItemSchema),
});

export const supportFaqDetailResponseSchema = z.strictObject({
  item: supportFaqItemSchema,
});

export type SupportTicketCategory = z.infer<typeof supportTicketCategorySchema>;
export type SupportFaqSurface = z.infer<typeof supportFaqSurfaceSchema>;
export type CreateSupportTicketRequest = z.infer<typeof createSupportTicketRequestSchema>;
export type AppendSupportTicketMessageRequest = z.infer<
  typeof appendSupportTicketMessageRequestSchema
>;
export type ReplySupportTicketRequest = z.infer<typeof replySupportTicketRequestSchema>;
export type ResolveSupportTicketRequest = z.infer<typeof resolveSupportTicketRequestSchema>;
export type UpdateSupportTicketEmailReplyConsentRequest = z.infer<
  typeof updateSupportTicketEmailReplyConsentRequestSchema
>;
export type SupportTicketRateLimitError = z.infer<typeof supportTicketRateLimitErrorSchema>;
export type SupportTicketGroup = z.infer<typeof supportTicketGroupSchema>;
export type HideSupportTicketsRequest = z.infer<typeof hideSupportTicketsRequestSchema>;
export type HideSupportTicketsResponse = z.infer<typeof hideSupportTicketsResponseSchema>;
export type ListSupportTicketsQuery = z.infer<typeof listSupportTicketsQuerySchema>;
export type ListSupportFaqQuery = z.infer<typeof listSupportFaqQuerySchema>;
export type SupportTicketResponse = z.infer<typeof supportTicketResponseSchema>;
export type SupportTicketDetailResponse = z.infer<typeof supportTicketDetailResponseSchema>;
export type SupportTicketListResponse = z.infer<typeof supportTicketListResponseSchema>;
export type CreateSupportTicketResponse = z.infer<typeof createSupportTicketResponseSchema>;
export type AppendSupportTicketMessageResponse = z.infer<
  typeof appendSupportTicketMessageResponseSchema
>;
export type ReplySupportTicketResponse = z.infer<typeof replySupportTicketResponseSchema>;
export type ResolveSupportTicketResponse = z.infer<typeof resolveSupportTicketResponseSchema>;
export type UpdateSupportTicketEmailReplyConsentResponse = z.infer<
  typeof updateSupportTicketEmailReplyConsentResponseSchema
>;
export type SupportTicketStatus = z.infer<typeof supportTicketStatusSchema>;
export type SupportFaqItem = z.infer<typeof supportFaqItemSchema>;
export type SupportFaqListResponse = z.infer<typeof supportFaqListResponseSchema>;
export type SupportFaqDetailResponse = z.infer<typeof supportFaqDetailResponseSchema>;
export type SupportAppealCategory = z.infer<typeof supportAppealCategorySchema>;
export type SupportAppealOutcome = z.infer<typeof supportAppealOutcomeSchema>;
export type SupportMessageSenderType = z.infer<typeof supportMessageSenderTypeSchema>;
