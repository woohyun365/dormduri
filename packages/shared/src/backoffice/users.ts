import { z } from 'zod';

export { CODE_MAIL_REQUEST_DAYS, MEMBER_AUTH_EVENT_DAYS } from '@repo/account-contract';

/**
 * Backoffice member operations API: find one member, read the member's detail, look up code mails, end the member's
 * sessions and grant one academic correction. Requests and responses refuse unknown fields at every level, so member
 * data the API adds by mistake fails in the BFF instead of being dropped silently.
 *
 * Closed database states are enums here. Kinds that later work extends (event types, sources, actors, mail failures)
 * are short codes, so a new value does not break the page that shows it.
 */

const idSchema = z.uuid();
const isoDateTimeSchema = z.iso.datetime({ offset: true });
const codeSchema = z.string().min(1).max(64);
const countSchema = z.number().int().min(0);
const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const nicknameTextSchema = z.string().min(1).max(40);

/** Why an operator opens member data (docs/policies/operator-access.md OA-R12); the audit keeps this code. */
export const backofficeViewPurposeSchema = z.enum([
  'SUPPORT_HANDLING',
  'REPORT_REVIEW',
  'APPEAL_REVIEW',
  'NICKNAME_REVIEW',
]);

/**
 * Finds one member by the whole school email or the whole nickname. The value goes in the body, so it is in no URL or
 * access log.
 */
export const backofficeUserLookupRequestSchema = z.union([
  z.strictObject({ email: emailSchema, purpose: backofficeViewPurposeSchema }),
  z.strictObject({
    nickname: z.string().trim().min(1).max(40),
    purpose: backofficeViewPurposeSchema,
  }),
]);

export const backofficeUserDetailQuerySchema = z.strictObject({
  purpose: backofficeViewPurposeSchema,
});

/** The synthetic kinds are monitoring accounts, which the screen marks. */
export const backofficeUserKindSchema = z.enum([
  'MEMBER',
  'SYNTHETIC_UNATTENDED',
  'SYNTHETIC_OWNER_CHECK',
]);
export const backofficeUserStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'BANNED']);

const userOverviewSchema = z
  .strictObject({
    id: idSchema,
    kind: backofficeUserKindSchema,
    status: backofficeUserStatusSchema,
    suspendedUntil: isoDateTimeSchema.nullable(),
    createdAt: isoDateTimeSchema,
    withdrawnAt: isoDateTimeSchema.nullable(),
    email: z.string().min(1).max(254).nullable(),
    emailVerifiedAt: isoDateTimeSchema.nullable(),
    nickname: nicknameTextSchema.nullable(),
    /** null when no login is on record; login records are kept for 90 days. */
    lastLoginAt: isoDateTimeSchema.nullable(),
  })
  .superRefine((user, context) => {
    if (user.withdrawnAt === null) {
      return;
    }
    for (const field of ['email', 'nickname'] as const) {
      if (user[field] !== null) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: 'a withdrawn member is shown without identifiers',
        });
      }
    }
  });

const loginFailuresSchema = z.strictObject({
  failureCount: countSchema,
  lastFailedAt: isoDateTimeSchema.nullable(),
  lockedUntil: isoDateTimeSchema.nullable(),
  /** Counted on the database clock; 0 when the login is not locked. */
  lockRemainingSeconds: countSchema,
});

/** The newest rows first; `truncated` says older rows of the period are left out. */
const newestFirst = <Item extends z.ZodType>(item: Item, max: number) =>
  z.strictObject({ items: z.array(item).max(max), truncated: z.boolean() });

const authEventSchema = z.strictObject({
  id: idSchema,
  type: codeSchema,
  severity: z.enum(['INFO', 'WARNING', 'CRITICAL']),
  occurredAt: isoDateTimeSchema,
  /** The first characters of the email hash, to tell events of one address apart; null for an event without an email. */
  emailHashPrefix: z
    .string()
    .regex(/^[a-f0-9]{8}$/u)
    .nullable(),
});
/** The admin audit event of a change an operator made (actor `ADMIN`); null for every other change. */
const operatorAuditEventIdSchema = idSchema.nullable();
const auditOfOperatorOnly = (change: { actorType: string; operatorAuditEventId: string | null }) =>
  (change.actorType === 'ADMIN') === (change.operatorAuditEventId !== null);
const auditOfOperatorOnlyIssue = {
  path: ['operatorAuditEventId'],
  message: 'a change names an audit event exactly when an operator made it',
};
const accountChangeSchema = z
  .strictObject({
    id: idSchema,
    type: codeSchema,
    actorType: codeSchema,
    operatorAuditEventId: operatorAuditEventIdSchema,
    occurredAt: isoDateTimeSchema,
  })
  .refine(auditOfOperatorOnly, auditOfOperatorOnlyIssue);
const nicknameChangeSchema = z
  .strictObject({
    id: idSchema,
    source: codeSchema,
    reason: codeSchema,
    actorType: codeSchema,
    previousNickname: nicknameTextSchema,
    nextNickname: nicknameTextSchema,
    operatorAuditEventId: operatorAuditEventIdSchema,
    changedAt: isoDateTimeSchema,
  })
  .refine(auditOfOperatorOnly, auditOfOperatorOnlyIssue);
/** Says that a college or birth year changed, never the values. */
const academicChangeSchema = z.strictObject({
  id: idSchema,
  source: codeSchema,
  actorType: codeSchema,
  changedAt: isoDateTimeSchema,
});

export const backofficeCodeMailPurposeSchema = z.enum([
  'SIGNUP',
  'RESET_PASSWORD',
  'CHANGE_PASSWORD',
  'RECOVERY_EMAIL',
  'FIND_EMAIL',
]);
export const backofficeCodeMailStatusSchema = z.enum([
  'PENDING',
  'PROCESSING',
  'ACCEPTED',
  'FAILED',
  'UNKNOWN',
  'SUPERSEDED',
]);

/**
 * The code requests of one address in the last seven days and how close each purpose is to its limit. The code and the
 * mail body are never here. A request that the limit refused leaves no record, so only `limits` shows it.
 */
export const backofficeCodeMailLookupResponseSchema = z.strictObject({
  requests: newestFirst(
    z.strictObject({
      requestedAt: isoDateTimeSchema,
      purpose: backofficeCodeMailPurposeSchema,
      /** null when the request had no one to mail. */
      mail: z
        .strictObject({
          status: backofficeCodeMailStatusSchema,
          attemptCount: countSchema,
          failureCategory: codeSchema.nullable(),
          completedAt: isoDateTimeSchema.nullable(),
        })
        .nullable(),
    }),
    100,
  ),
  limits: z.array(
    z.strictObject({
      purpose: backofficeCodeMailPurposeSchema,
      windowSeconds: z.number().int().min(1),
      requestCount: countSchema,
      limit: z.number().int().min(1),
      /** null while another request is allowed. */
      retryAfterSeconds: countSchema.nullable(),
    }),
  ),
});
/** Opens the code requests of an address, also one that belongs to no member. */
export const backofficeCodeMailLookupRequestSchema = z.strictObject({
  email: emailSchema,
  purpose: backofficeViewPurposeSchema,
});

/** A withdrawn member shows only the id, kind, status and times: the lists are empty and the rest is null. */
export const backofficeUserDetailResponseSchema = z
  .strictObject({
    user: userOverviewSchema,
    /** null when no failed login is on record. */
    login: loginFailuresSchema.nullable(),
    authEvents: newestFirst(authEventSchema, 100),
    accountChanges: newestFirst(accountChangeSchema, 50),
    nicknameChanges: newestFirst(nicknameChangeSchema, 50),
    academicChanges: newestFirst(academicChangeSchema, 50),
    codeMail: backofficeCodeMailLookupResponseSchema.nullable(),
  })
  .superRefine((detail, context) => {
    if (detail.user.withdrawnAt === null) {
      return;
    }
    const lists = ['authEvents', 'accountChanges', 'nicknameChanges', 'academicChanges'] as const;
    for (const panel of [
      ...(['login', 'codeMail'] as const).filter((name) => detail[name] !== null),
      ...lists.filter((name) => detail[name].items.length > 0 || detail[name].truncated),
    ]) {
      context.addIssue({
        code: 'custom',
        path: [panel],
        message: 'a withdrawn member is shown without records',
      });
    }
  });

/** Why an operator ends every session of a member. */
export const backofficeUserSessionEndReasonSchema = z.enum([
  'MEMBER_REQUEST',
  'TAKEOVER_SUSPECTED',
  'SECURITY_RESPONSE',
]);
export const backofficeUserSessionEndRequestSchema = z.strictObject({
  reason: backofficeUserSessionEndReasonSchema,
});
export const backofficeUserSessionEndResponseSchema = z.strictObject({
  endedSessionCount: countSchema,
});

/** What the member may correct once more. The operator neither sees nor sets the value. */
export const backofficeAcademicGrantKindSchema = z.enum([
  'COLLEGE',
  'BIRTH_YEAR',
  'CAMPUS',
  'GENDER',
]);
/** The member asked, or a report or mismatch review found it. */
export const backofficeAcademicGrantReasonSchema = z.enum(['MEMBER_REQUEST', 'REVIEW_FINDING']);
export const backofficeAcademicGrantRequestSchema = z.strictObject({
  kind: backofficeAcademicGrantKindSchema,
  reason: backofficeAcademicGrantReasonSchema,
});
export const backofficeAcademicGrantResponseSchema = z.strictObject({
  kind: backofficeAcademicGrantKindSchema,
});

export type BackofficeViewPurpose = z.infer<typeof backofficeViewPurposeSchema>;
export type BackofficeUserLookupRequest = z.infer<typeof backofficeUserLookupRequestSchema>;
export type BackofficeUserDetailQuery = z.infer<typeof backofficeUserDetailQuerySchema>;
export type BackofficeUserDetailResponse = z.infer<typeof backofficeUserDetailResponseSchema>;
export type BackofficeCodeMailLookupRequest = z.infer<typeof backofficeCodeMailLookupRequestSchema>;
export type BackofficeCodeMailLookupResponse = z.infer<
  typeof backofficeCodeMailLookupResponseSchema
>;
export type BackofficeUserSessionEndReason = z.infer<typeof backofficeUserSessionEndReasonSchema>;
export type BackofficeUserSessionEndRequest = z.infer<typeof backofficeUserSessionEndRequestSchema>;
export type BackofficeUserSessionEndResponse = z.infer<
  typeof backofficeUserSessionEndResponseSchema
>;
export type BackofficeAcademicGrantKind = z.infer<typeof backofficeAcademicGrantKindSchema>;
export type BackofficeAcademicGrantReason = z.infer<typeof backofficeAcademicGrantReasonSchema>;
export type BackofficeAcademicGrantRequest = z.infer<typeof backofficeAcademicGrantRequestSchema>;
export type BackofficeAcademicGrantResponse = z.infer<typeof backofficeAcademicGrantResponseSchema>;
