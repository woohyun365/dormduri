import { z } from 'zod';
import {
  supportAppealCategorySchema,
  supportAppealOutcomeSchema,
  supportOperatorBodySchema,
  supportSubjectSchema,
  supportTicketPageInfoSchema,
  supportTicketStatusSchema,
} from '../support/contract.js';
import { nicknameRestoreOutcomeSchema } from './moderation.js';
import { pageQueryShape } from './paging.js';
import { backofficeSupportTicketMessageSchema } from './responses.js';
import {
  backofficeUserSanctionsResponseSchema,
  measureNoteSchema,
  memberMeasureSchema,
  sanctionReplaceRequestSchema,
} from './sanctions.js';

/**
 * Appeals and their final decision (docs/policies/incident-enforcement.md 이의 신청). An appeal is a support ticket of
 * the `APPEAL` category; the member service gives the ids, which are not all UUIDs. Unknown fields are refused at every
 * level, as in the support contract.
 */

/** The appeals against a measure: only these end with a decision, and a report's result is answered as an inquiry. */
export const MEASURE_APPEAL_CATEGORIES = [
  'SANCTION',
  'TEMPORARY_RESTRICTION',
] as const satisfies readonly z.infer<typeof supportAppealCategorySchema>[];

/** Days an appeal may take from the time it was received. */
export const APPEAL_DUE_DAYS = 7;

const memberServiceIdSchema = z.string().min(1).max(128);
const isoDateTimeSchema = z.iso.datetime({ offset: true });

/** The open appeals, the earliest deadline first. The cursor is the API's own text. */
export const backofficeAppealQueueQuerySchema = z.strictObject({
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: pageQueryShape.limit,
});

const appealQueueRowShape = {
  id: memberServiceIdSchema,
  appealCategory: supportAppealCategorySchema,
  status: supportTicketStatusSchema,
  createdAt: isoDateTimeSchema,
  lastMessageAt: isoDateTimeSchema,
  dueAt: isoDateTimeSchema,
};

/** A row names no subject, body or requester (operator-access.md OA-R12). */
export const backofficeAppealQueueResponseSchema = z.strictObject({
  items: z.array(z.strictObject(appealQueueRowShape)),
  pageInfo: supportTicketPageInfoSchema,
});

const appealDecisionSchema = z.strictObject({
  outcome: supportAppealOutcomeSchema,
  decidedAt: isoDateTimeSchema,
});

/** One appeal with its thread and the measure it is about; the API records the read. */
export const backofficeAppealDetailResponseSchema = z.strictObject({
  appeal: z.strictObject({
    ...appealQueueRowShape,
    subject: z.string().min(1),
    requesterUserId: memberServiceIdSchema,
    closedAt: isoDateTimeSchema.nullable(),
    /** When the ticket last moved; the decision names it as `expectedStatusChangedAt`. */
    statusChangedAt: isoDateTimeSchema,
    decision: appealDecisionSchema.nullable(),
  }),
  messages: z.array(backofficeSupportTicketMessageSchema),
  /** The report of an appeal against a report's result, which is answered and not decided here. */
  reportId: memberServiceIdSchema.nullable(),
  /** The measure appealed against; null for a report's result and once the measure is erased. */
  measure: memberMeasureSchema.nullable(),
  withdrawn: z.boolean(),
  /** What a content restriction in the measure's place needs. */
  participation: backofficeUserSanctionsResponseSchema.shape.participation,
});

/**
 * An appeal a member sent by mail against one of their measures, written down for them. `email` is the address the
 * member wrote from; the API compares it with the account's and keeps it nowhere.
 */
export const backofficeMailedAppealRequestSchema = z.strictObject({
  userId: memberServiceIdSchema,
  measure: z.strictObject({
    record: z.enum(['SANCTION', 'CONTENT_MEASURE']),
    id: memberServiceIdSchema,
  }),
  email: z.string().trim().min(3).max(320),
  subject: supportSubjectSchema,
  body: supportOperatorBodySchema,
});
export const backofficeMailedAppealResponseSchema = z.strictObject({
  ticketId: memberServiceIdSchema,
});

const decisionShape = {
  /** What the member reads in the appeal; the decision closes it, so nothing can be added later. */
  message: z.string().trim().min(1).max(4_000),
  expectedStatusChangedAt: isoDateTimeSchema,
};

/**
 * The final decision on an appeal against a measure. `reason` stays on the measure and is not shown to the member.
 * `ALREADY_CLOSED` ends the appeal with what an operator did to the measure before: revoked or restored counts as
 * `REVOKED`, replaced as `CHANGED`. The API refuses it for a measure still in place, and every other decision for one
 * that is not.
 */
export const backofficeAppealDecisionRequestSchema = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('UPHELD'), ...decisionShape }),
  z.strictObject({ decision: z.literal('REVOKED'), reason: measureNoteSchema, ...decisionShape }),
  z.strictObject({
    decision: z.literal('CHANGED'),
    ...sanctionReplaceRequestSchema.shape,
    ...decisionShape,
  }),
  z.strictObject({ decision: z.literal('ALREADY_CLOSED'), ...decisionShape }),
]);

/** The appeal after the decision, so the screen does not read it again: each read is recorded as one more view. */
export const backofficeAppealDecisionResponseSchema = z.strictObject({
  ticketId: memberServiceIdSchema,
  status: z.literal('CLOSED'),
  closedAt: isoDateTimeSchema,
  statusChangedAt: isoDateTimeSchema,
  decision: appealDecisionSchema,
  measure: memberMeasureSchema.nullable(),
  /** What taking back a replaced nickname did to the live one; null for every other decision. */
  nicknameRestore: nicknameRestoreOutcomeSchema.nullable(),
});

export type BackofficeAppealQueueQuery = z.infer<typeof backofficeAppealQueueQuerySchema>;
export type BackofficeAppealQueueResponse = z.infer<typeof backofficeAppealQueueResponseSchema>;
export type BackofficeAppealDetailResponse = z.infer<typeof backofficeAppealDetailResponseSchema>;
export type BackofficeMailedAppealRequest = z.infer<typeof backofficeMailedAppealRequestSchema>;
export type BackofficeMailedAppealResponse = z.infer<typeof backofficeMailedAppealResponseSchema>;
export type BackofficeAppealDecisionRequest = z.infer<typeof backofficeAppealDecisionRequestSchema>;
export type BackofficeAppealDecisionResponse = z.infer<
  typeof backofficeAppealDecisionResponseSchema
>;
