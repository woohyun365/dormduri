import { z } from 'zod';
import {
  supportAppealCategorySchema,
  supportFaqSurfaceSchema,
  supportMessageSenderTypeSchema,
  supportTicketCategorySchema,
  supportTicketPageInfoSchema,
  supportTicketStatusSchema,
} from '../support/contract.js';
import {
  accessRequestKindSchema,
  accessRequestStatusSchema,
  backofficeErrorCodeSchema,
  backofficePermissionSchema,
  backofficeRoleSchema,
  backofficeSessionScopeSchema,
  backofficeSupportInquiryStatsDaysSchema,
} from './contract.js';

/**
 * Response bodies of the backoffice API as the BFF reads them (apps/backoffice-web). The BFF parses
 * every upstream body with these schemas and answers with a fixed error when one does not match, so
 * a drift between the API and the screen shows up as a failed request, not as a half-read value.
 */

const idSchema = z.uuid();
const isoDateTimeSchema = z.iso.datetime({ offset: true });
const nullableDateTimeSchema = isoDateTimeSchema.nullable();
const recoveryCodeSchema = z.string().regex(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/u);

/** The session token goes to the BFF cookie only; the BFF never forwards it to the page. */
export const issuedSessionResponseSchema = z.object({
  session: z.object({
    token: z.string().min(32).max(256),
    scope: backofficeSessionScopeSchema,
    absoluteExpiresAt: isoDateTimeSchema,
  }),
});

// WebAuthn options are built by SimpleWebAuthn on the API and read by the browser library, which
// checks every field. The contract bounds only what the BFF relies on.
export const webAuthnOptionsSchema = z.looseObject({
  challenge: z.string().min(16).max(512),
});
export const webAuthnChallengeResponseSchema = z.object({
  challengeId: idSchema,
  options: webAuthnOptionsSchema,
});

export const loginPasswordResponseSchema = webAuthnChallengeResponseSchema.extend({
  recovery: z.object({ totp: z.boolean(), recoveryCode: z.boolean() }),
});

export const registrationOptionsResponseSchema = webAuthnChallengeResponseSchema.extend({
  email: z.string().min(1).max(254),
  displayName: z.string().min(1).max(80),
});

/** TOTP secret and recovery codes appear once, in the response that issues them. */
export const issuedTotpSchema = z.object({
  secret: z.string().regex(/^[A-Z2-7]{16,64}$/u),
  uri: z.string().startsWith('otpauth://totp/').max(512),
});
export const recoveryCodesResponseSchema = z.object({
  recoveryCodes: z.array(recoveryCodeSchema).min(1).max(20),
});

export const registrationResponseSchema = issuedSessionResponseSchema.extend({
  accountId: idSchema,
  totp: issuedTotpSchema,
  recoveryCodes: recoveryCodesResponseSchema.shape.recoveryCodes,
});

export const sessionInfoResponseSchema = z.object({
  account: z.object({
    id: idSchema,
    email: z.string().min(1).max(254),
    displayName: z.string().min(1).max(80),
  }),
  scope: backofficeSessionScopeSchema,
  roles: z.array(backofficeRoleSchema),
  permissions: z.array(backofficePermissionSchema),
  idleExpiresAt: isoDateTimeSchema,
  absoluteExpiresAt: isoDateTimeSchema,
  reauthenticatedUntil: nullableDateTimeSchema,
  totpConfirmed: z.boolean(),
  recoveryCodesRemaining: z.number().int().min(0),
  passkeyCount: z.number().int().min(0),
});

export const reauthenticationResponseSchema = z.object({
  reauthenticatedUntil: isoDateTimeSchema,
});
export const passkeyRegisteredResponseSchema = z.object({ passkeyId: idSchema });

export const accountStatusSchema = z.enum(['ACTIVE', 'DEACTIVATED']);
export const invitationKindSchema = z.enum(['BOOTSTRAP_OWNER', 'OPERATOR']);
export const accountListResponseSchema = z.object({
  accounts: z.array(
    z.object({
      id: idSchema,
      email: z.string().min(1).max(254),
      displayName: z.string().min(1).max(80),
      status: accountStatusSchema,
      locked: z.boolean(),
      roles: z.array(backofficeRoleSchema),
      lastLoginAt: nullableDateTimeSchema,
      deactivatedAt: nullableDateTimeSchema,
      createdAt: isoDateTimeSchema,
    }),
  ),
  invitations: z.array(
    z.object({
      id: idSchema,
      kind: invitationKindSchema,
      email: z.string().min(1).max(254),
      displayName: z.string().min(1).max(80),
      expiresAt: isoDateTimeSchema,
    }),
  ),
});

/** The invitation code appears once; the owner hands it to the new operator out of band. */
export const invitationCreatedResponseSchema = z.object({
  invitationId: idSchema,
  code: z.string().min(16).max(128),
  expiresAt: isoDateTimeSchema,
});

/** The reset code appears once; the owner hands it to the operator out of band. */
export const passwordResetIssuedResponseSchema = z.object({
  resetId: idSchema,
  code: z.string().min(16).max(128),
  expiresAt: isoDateTimeSchema,
});

export const roleCatalogResponseSchema = z.object({
  roles: z.array(
    z.object({ role: backofficeRoleSchema, permissions: z.array(backofficePermissionSchema) }),
  ),
});

const pageCursorSchema = z.object({ beforeTime: isoDateTimeSchema, beforeId: idSchema });

export const accessRequestSchema = z.object({
  id: idSchema,
  kind: accessRequestKindSchema,
  status: accessRequestStatusSchema,
  contentDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  targetAccountId: idSchema.nullable(),
  targetRole: backofficeRoleSchema.nullable(),
  requestedByAccountId: idSchema,
  requestReason: z.string().nullable(),
  expiresAt: isoDateTimeSchema,
  decidedByAccountId: idSchema.nullable(),
  closedAt: nullableDateTimeSchema,
  decisionReason: z.string().nullable(),
  selfApproved: z.boolean(),
  createdAt: isoDateTimeSchema,
});
export const accessRequestListResponseSchema = z.object({
  requests: z.array(accessRequestSchema),
  nextPage: pageCursorSchema.nullable(),
});

// Audit codes stay strings: the screen shows a known code by name and an unknown one as it is, so a
// new action on the API does not break the audit list before the screen learns its name.
export const auditEventSchema = z.object({
  id: idSchema,
  occurredAt: isoDateTimeSchema,
  actorType: z.string().min(1).max(32),
  actorAccountId: idSchema.nullable(),
  sessionId: idSchema.nullable(),
  accessPath: z.string().min(1).max(32).nullable(),
  action: z.string().min(1).max(64),
  targetType: z.string().min(1).max(64).nullable(),
  targetId: z.string().max(128).nullable(),
  approvalRequestId: idSchema.nullable(),
  result: z.string().min(1).max(32),
  selfApproved: z.boolean(),
  reason: z.string().nullable(),
  requestId: z.string().max(128).nullable(),
  metadata: z.unknown(),
});
export const auditEventListResponseSchema = z.object({
  events: z.array(auditEventSchema),
  nextPage: pageCursorSchema.nullable(),
});
export const auditReviewRecordedResponseSchema = z.object({ auditEventId: idSchema });

const countSchema = z.number().int().nonnegative();
const secondsSchema = z.number().int().nonnegative();

/**
 * Report risk tiers as the operations overview counts them. The overview keeps its own enum and does
 * not import the report contract, so it adds no consumer to that contract. When the DB gains a tier,
 * this enum widens first, the same order as the other shared values the backoffice reads from the DB.
 */
export const operationsReportRiskTierSchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);
export const operationsOverviewExceededSchema = z.enum([
  'SUPPORT_TICKET_WAIT',
  'REPORT_CASE_WAIT',
  'HIGH_RISK_REPORT_UNREVIEWED',
  'HIGH_RISK_REPORT_WAIT',
]);

// A count of zero has no oldest wait and a positive count has one, so a half-filled queue line fails
// the parse instead of showing a wait for nothing.
const waitPairs = (count: number, oldestWaitSeconds: number | null) =>
  (count === 0) === (oldestWaitSeconds === null);

const queueWaitSchema = z
  .object({ waiting: countSchema, oldestWaitSeconds: secondsSchema.nullable() })
  .refine((line) => waitPairs(line.waiting, line.oldestWaitSeconds), {
    message: 'oldestWaitSeconds is null exactly when nothing waits',
  });
const reportCaseLineSchema = z
  .object({
    riskTier: operationsReportRiskTierSchema,
    unreviewed: countSchema,
    oldestWaitSeconds: secondsSchema.nullable(),
  })
  .refine((line) => waitPairs(line.unreviewed, line.oldestWaitSeconds), {
    message: 'oldestWaitSeconds is null exactly when nothing is unreviewed',
  });

/**
 * Operations overview: counts and oldest waits only. It carries no rows, bodies, contacts or user and target ids. The thresholds are the API's constants,
 * so the screen keeps no copy of the numbers.
 */
export const operationsOverviewResponseSchema = z.object({
  measuredAt: isoDateTimeSchema,
  supportTickets: queueWaitSchema,
  reportCases: z
    .array(reportCaseLineSchema)
    .length(operationsReportRiskTierSchema.options.length)
    .refine((lines) => new Set(lines.map((line) => line.riskTier)).size === lines.length, {
      message: 'one line per risk tier',
    }),
  thresholds: z.object({
    supportTicketWaitSeconds: secondsSchema,
    reportCaseWaitSeconds: secondsSchema,
    highRiskReportWaitSeconds: secondsSchema,
  }),
  exceeded: z
    .array(operationsOverviewExceededSchema)
    .refine((kinds) => new Set(kinds).size === kinds.length, { message: 'each kind once' }),
});

// Support tickets and FAQ articles belong to the member service, whose ids are not all UUIDs.
const supportIdSchema = z.string().min(1).max(128);

const supportTicketQueueRowShape = {
  id: supportIdSchema,
  category: supportTicketCategorySchema,
  status: supportTicketStatusSchema,
  createdAt: isoDateTimeSchema,
  lastMessageAt: isoDateTimeSchema,
  appealCategory: supportAppealCategorySchema.nullable(),
  /** The end of the last day (Korea time) a privacy request may take; null for every other category. */
  privacyRequestDueAt: nullableDateTimeSchema,
};
const hasPrivacyDeadline = (ticket: { category: string; privacyRequestDueAt: string | null }) =>
  (ticket.category === 'PRIVACY_REQUEST') === (ticket.privacyRequestDueAt !== null);
const privacyDeadlineMessage = {
  path: ['privacyRequestDueAt'],
  message: 'a privacy request and only a privacy request has a deadline',
};

/**
 * Support ticket queue. A row names no subject, body or requester (operator-access.md OA-R12). The support schemas are
 * strict, so a member's data the API adds by mistake fails the BFF parse instead of being dropped unseen.
 */
export const backofficeSupportTicketQueueResponseSchema = z.strictObject({
  items: z.array(
    z.strictObject(supportTicketQueueRowShape).refine(hasPrivacyDeadline, privacyDeadlineMessage),
  ),
  pageInfo: supportTicketPageInfoSchema,
});

/** `operatorDisplayName` is null on a message no operator wrote and once the audit row that names the operator is erased. */
export const backofficeSupportTicketMessageSchema = z
  .strictObject({
    id: supportIdSchema,
    senderType: supportMessageSenderTypeSchema,
    operatorDisplayName: z.string().min(1).max(80).nullable(),
    body: z.string().min(1),
    createdAt: isoDateTimeSchema,
  })
  .refine((message) => message.senderType === 'OPERATOR' || message.operatorDisplayName === null, {
    path: ['operatorDisplayName'],
    message: 'only an operator message names an operator',
  });

/** One ticket with its thread; the API records the read. The requester is the member id only, without name or email. */
export const backofficeSupportTicketDetailResponseSchema = z.strictObject({
  ticket: z
    .strictObject({
      ...supportTicketQueueRowShape,
      subject: z.string().min(1),
      requesterUserId: supportIdSchema,
      relatedEntityId: z.string().min(1).nullable(),
      closedAt: nullableDateTimeSchema,
      /** When the ticket last moved; the next request names it as `expectedStatusChangedAt`. */
      statusChangedAt: isoDateTimeSchema,
    })
    .refine(hasPrivacyDeadline, privacyDeadlineMessage),
  messages: z.array(backofficeSupportTicketMessageSchema),
});

/**
 * What an open inquiry asks again and again to learn whether it moved. It holds nothing the member wrote and nothing that
 * names them, so the API records no view of it (operator-access.md OA-R12).
 */
export const backofficeSupportTicketStateResponseSchema = z.strictObject({
  status: supportTicketStatusSchema,
  statusChangedAt: isoDateTimeSchema,
});

/**
 * The state after a reply, resolve or close. The screen shows it without reading the thread again, because each read of
 * the thread is recorded as one more view; `statusChangedAt` goes into its next request.
 */
export const backofficeSupportTicketCommandResponseSchema = z.strictObject({
  ticketId: supportIdSchema,
  status: supportTicketStatusSchema,
  closedAt: nullableDateTimeSchema,
  statusChangedAt: isoDateTimeSchema,
});

const faqArticleRowSchema = z.strictObject({
  id: supportIdSchema,
  category: supportTicketCategorySchema,
  question: z.string().min(1),
  placements: z.array(
    z.strictObject({ surface: supportFaqSurfaceSchema, sortOrder: z.number().int() }),
  ),
  published: z.boolean(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});
export const backofficeFaqArticleListResponseSchema = z.strictObject({
  articles: z.array(faqArticleRowSchema),
});
/** Also the answer to a create, update or publication request. */
export const backofficeFaqArticleDetailResponseSchema = z.strictObject({
  article: faqArticleRowSchema.extend({ answer: z.string().min(1) }),
});

/**
 * Tickets created in the period, counted for each category and for each FAQ article they were written from. Counts only:
 * no ticket id, content or requester.
 */
export const backofficeSupportInquiryStatsResponseSchema = z.strictObject({
  days: backofficeSupportInquiryStatsDaysSchema,
  from: isoDateTimeSchema,
  to: isoDateTimeSchema,
  categories: z
    .array(z.strictObject({ category: supportTicketCategorySchema, ticketCount: countSchema }))
    .length(supportTicketCategorySchema.options.length)
    .refine((lines) => new Set(lines.map((line) => line.category)).size === lines.length, {
      message: 'one line per category',
    }),
  faqArticles: z.array(
    z.strictObject({
      articleId: supportIdSchema,
      category: supportTicketCategorySchema,
      question: z.string().min(1),
      published: z.boolean(),
      ticketCount: countSchema,
    }),
  ),
});

export const backofficeErrorResponseSchema = z.object({
  error: z.object({ code: backofficeErrorCodeSchema, requestId: z.string().max(128).optional() }),
});

export type IssuedSessionResponse = z.infer<typeof issuedSessionResponseSchema>;
export type WebAuthnOptions = z.infer<typeof webAuthnOptionsSchema>;
export type WebAuthnChallengeResponse = z.infer<typeof webAuthnChallengeResponseSchema>;
export type LoginPasswordResponse = z.infer<typeof loginPasswordResponseSchema>;
export type RegistrationOptionsResponse = z.infer<typeof registrationOptionsResponseSchema>;
export type IssuedTotp = z.infer<typeof issuedTotpSchema>;
export type RecoveryCodesResponse = z.infer<typeof recoveryCodesResponseSchema>;
export type RegistrationResponse = z.infer<typeof registrationResponseSchema>;
export type SessionInfoResponse = z.infer<typeof sessionInfoResponseSchema>;
export type ReauthenticationResponse = z.infer<typeof reauthenticationResponseSchema>;
export type AccountListResponse = z.infer<typeof accountListResponseSchema>;
export type InvitationCreatedResponse = z.infer<typeof invitationCreatedResponseSchema>;
export type PasswordResetIssuedResponse = z.infer<typeof passwordResetIssuedResponseSchema>;
export type RoleCatalogResponse = z.infer<typeof roleCatalogResponseSchema>;
export type AccessRequest = z.infer<typeof accessRequestSchema>;
export type AccessRequestListResponse = z.infer<typeof accessRequestListResponseSchema>;
export type AuditEvent = z.infer<typeof auditEventSchema>;
export type AuditEventListResponse = z.infer<typeof auditEventListResponseSchema>;
export type OperationsReportRiskTier = z.infer<typeof operationsReportRiskTierSchema>;
export type OperationsOverviewExceeded = z.infer<typeof operationsOverviewExceededSchema>;
export type OperationsOverviewResponse = z.infer<typeof operationsOverviewResponseSchema>;
export type BackofficeSupportTicketQueueResponse = z.infer<
  typeof backofficeSupportTicketQueueResponseSchema
>;
export type BackofficeSupportTicketDetailResponse = z.infer<
  typeof backofficeSupportTicketDetailResponseSchema
>;
export type BackofficeSupportTicketStateResponse = z.infer<
  typeof backofficeSupportTicketStateResponseSchema
>;
export type BackofficeSupportTicketCommandResponse = z.infer<
  typeof backofficeSupportTicketCommandResponseSchema
>;
export type BackofficeFaqArticleListResponse = z.infer<
  typeof backofficeFaqArticleListResponseSchema
>;
export type BackofficeFaqArticleDetailResponse = z.infer<
  typeof backofficeFaqArticleDetailResponseSchema
>;
export type BackofficeSupportInquiryStatsResponse = z.infer<
  typeof backofficeSupportInquiryStatsResponseSchema
>;
export type BackofficeErrorResponse = z.infer<typeof backofficeErrorResponseSchema>;
