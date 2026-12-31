import { z } from 'zod';
import { nicknameRestoreOutcomeSchema } from './moderation.js';
import {
  backofficeReportReasonSchema,
  contentMeasureTargetTypeSchema,
  participationHoldSchema,
  sanctionKindSchema,
  sanctionSeveritySchema,
  sanctionStepKindSchema,
} from './reports.js';

/**
 * Measures an operator takes, lifts or changes without a report decision, and one member's record of them. The member
 * service gives the ids, which are not all UUIDs. Unknown fields are refused at every level, as in the report contract.
 */

const memberServiceIdSchema = z.string().min(1).max(128);
const isoDateTimeSchema = z.iso.datetime({ offset: true });
const nullableDateTimeSchema = isoDateTimeSchema.nullable();

/** What the operator writes about a measure. It stays on the measure and out of the audit row (operator-access.md OA-R7). */
export const measureNoteSchema = z.string().trim().min(1).max(500);

/** `REPLACED`: the operator put another measure in its place. */
export const sanctionStateSchema = z.enum(['ACTIVE', 'ENDED', 'REVOKED', 'REPLACED']);
export const contentMeasureStateSchema = z.enum(['HIDDEN', 'DELETED', 'RESTORED']);

/** The next step of the ladder for each severity (incident-enforcement.md 제재 사다리). */
const suggestedStepsSchema = z.strictObject({
  MINOR: sanctionStepKindSchema,
  MAJOR: sanctionStepKindSchema,
  CRITICAL: sanctionStepKindSchema,
});

/** The reason, the severity and the notes are null for a withdrawn member (operator-access.md OA-R12). */
const memberSanctionSchema = z.strictObject({
  record: z.literal('SANCTION'),
  id: memberServiceIdSchema,
  kind: sanctionKindSchema,
  state: sanctionStateSchema,
  severity: sanctionSeveritySchema.nullable(),
  reason: backofficeReportReasonSchema.nullable(),
  /** Null when the operator took it without a report. */
  reportId: memberServiceIdSchema.nullable(),
  basis: measureNoteSchema.nullable(),
  startsAt: isoDateTimeSchema,
  /** Null for a measure without an end: a warning, a ban, or a suspension until an operator lifts it. */
  endsAt: nullableDateTimeSchema,
  closedAt: nullableDateTimeSchema,
  closeReason: measureNoteSchema.nullable(),
  /** The suggested steps as if this measure had not been taken; null when it cannot be replaced. */
  replacementSteps: suggestedStepsSchema.nullable(),
});
const memberContentMeasureSchema = z.strictObject({
  record: z.literal('CONTENT_MEASURE'),
  id: memberServiceIdSchema,
  targetType: contentMeasureTargetTypeSchema,
  state: contentMeasureStateSchema,
  reason: backofficeReportReasonSchema.nullable(),
  reportId: memberServiceIdSchema.nullable(),
  startsAt: isoDateTimeSchema,
  closedAt: nullableDateTimeSchema,
  closeReason: measureNoteSchema.nullable(),
});
export const memberMeasureSchema = z.discriminatedUnion('record', [
  memberSanctionSchema,
  memberContentMeasureSchema,
]);

/** A withdrawal an operator asked for; the row is gone once it is done. */
export const restrictedWithdrawalStateSchema = z.strictObject({
  requestedAt: isoDateTimeSchema,
  /** Null while it waits for the next run. */
  skipped: z
    .strictObject({
      at: isoDateTimeSchema,
      /** `RESTRICTION_ENDED`: the season was left, then the restriction ended, so the account stays. */
      reason: z.enum(['ACTIVE_MATCH', 'SEASON_STAGE', 'RESTRICTION_ENDED']),
      /** When the season the participation is in ends. */
      seasonEndsAt: isoDateTimeSchema,
    })
    .nullable(),
});

/** One member's measures, the newest first. The API records the read (operator-access.md OA-R12). */
export const backofficeUserSanctionsResponseSchema = z.strictObject({
  withdrawn: z.boolean(),
  measures: z.array(memberMeasureSchema),
  /** The next step of the ladder for each severity; null for a withdrawn member, who gets no new measure. */
  suggestedSteps: suggestedStepsSchema.nullable(),
  /** The member's participation in a season that has not ended, which a content restriction needs. */
  participation: z
    .strictObject({ participantId: memberServiceIdSchema, seasonName: z.string().min(1) })
    .nullable(),
  withdrawal: restrictedWithdrawalStateSchema.nullable(),
  /**
   * The measures that take no appeal any more, each with the one written against it. `ticketId` is null for a measure
   * that came from the decision on another appeal (incident-enforcement.md IE-R9).
   */
  appealed: z.array(
    z.strictObject({
      measureId: memberServiceIdSchema,
      ticketId: memberServiceIdSchema.nullable(),
    }),
  ),
});

/**
 * The measures of accounts the member withdrew before that the suggested steps count: their kind, state and times, never
 * the reason, the severity or a note (operator-access.md OA-R12). An account without such a measure is not named. The
 * account withdrawn last and the newest measure come first. The API records the read.
 */
export const backofficeEarlierAccountsResponseSchema = z.strictObject({
  accounts: z.array(
    z.strictObject({
      userId: memberServiceIdSchema,
      withdrawnAt: isoDateTimeSchema,
      measures: z
        .array(
          z.discriminatedUnion('record', [
            z.strictObject({
              record: z.literal('SANCTION'),
              kind: sanctionStepKindSchema,
              state: sanctionStateSchema.extract(['ACTIVE', 'ENDED']),
              startsAt: isoDateTimeSchema,
              /** Null for a measure without an end. */
              endsAt: nullableDateTimeSchema,
            }),
            z.strictObject({
              record: z.literal('CONTENT_MEASURE'),
              targetType: contentMeasureTargetTypeSchema,
              state: contentMeasureStateSchema.extract(['HIDDEN', 'DELETED']),
              startsAt: isoDateTimeSchema,
              closedAt: nullableDateTimeSchema,
            }),
          ]),
        )
        .min(1),
    }),
  ),
});

const sanctionShape = {
  severity: sanctionSeveritySchema,
  reason: backofficeReportReasonSchema,
  /** Why another step than the suggested one; the API refuses one without it as a `conflict`. */
  stepOverrideReason: measureNoteSchema.nullable(),
};
const restrictingStepSchema = z.strictObject({
  kind: sanctionStepKindSchema.exclude(['CONTENT_RESTRICTION']),
  ...sanctionShape,
});
const contentRestrictionSchema = z.strictObject({
  kind: z.literal('CONTENT_RESTRICTION'),
  participantId: memberServiceIdSchema,
  participationHold: participationHoldSchema,
  ...sanctionShape,
});
const newMeasureSchema = z.discriminatedUnion('kind', [
  restrictingStepSchema,
  contentRestrictionSchema,
]);

/**
 * A measure without a report: `basis` is what the operator found and how. `lastMeasureId` is the newest measure the
 * operator saw, null when there was none; the API refuses the request as a `conflict` once the record has a newer one, so
 * a request that comes twice takes one measure.
 */
export const directSanctionRequestSchema = z.strictObject({
  userId: memberServiceIdSchema,
  basis: measureNoteSchema,
  lastMeasureId: memberServiceIdSchema.nullable(),
  measure: newMeasureSchema,
});
export const measureCloseRequestSchema = z.strictObject({ reason: measureNoteSchema });
export const sanctionReplaceRequestSchema = z.strictObject({
  reason: measureNoteSchema,
  measure: newMeasureSchema,
});

/**
 * What a command changed, so the screen does not read the member again: the rows it wrote or closed, the other measures
 * that can still be replaced (the step suggested in their place follows from the whole record), the next steps and the
 * account after it. `nicknameRestore` is what restoring a replaced nickname did to the live one; null for every other
 * command and for a member who has withdrawn.
 */
export const measureCommandResponseSchema = z.strictObject({
  measures: z.array(memberMeasureSchema).min(1),
  suggestedSteps: suggestedStepsSchema.nullable(),
  account: z.strictObject({
    status: z.enum(['ACTIVE', 'SUSPENDED', 'BANNED']),
    suspendedUntil: nullableDateTimeSchema,
  }),
  nicknameRestore: nicknameRestoreOutcomeSchema.nullable(),
});

/**
 * What the member asked with, one of the two (incident-enforcement.md IE-R8). `ticketId` is the withdrawal request the
 * member sent signed in, with the `statusChangedAt` the operator read: the API refuses it as a conflict when the member
 * wrote since or took the request back. `email` is the address the member wrote from; the API compares it with the account's and keeps
 * it nowhere.
 */
export const restrictedWithdrawalRequestSchema = z.union([
  z.strictObject({
    ticketId: z.string().trim().min(1).max(128),
    expectedStatusChangedAt: isoDateTimeSchema,
    reason: measureNoteSchema,
  }),
  z.strictObject({
    email: z.string().trim().min(3).max(320),
    reason: measureNoteSchema,
  }),
]);

export type MemberMeasure = z.infer<typeof memberMeasureSchema>;
export type BackofficeUserSanctionsResponse = z.infer<typeof backofficeUserSanctionsResponseSchema>;
export type BackofficeEarlierAccountsResponse = z.infer<
  typeof backofficeEarlierAccountsResponseSchema
>;
export type NewMeasure = z.infer<typeof newMeasureSchema>;
export type DirectSanctionRequest = z.infer<typeof directSanctionRequestSchema>;
export type MeasureCloseRequest = z.infer<typeof measureCloseRequestSchema>;
export type SanctionReplaceRequest = z.infer<typeof sanctionReplaceRequestSchema>;
export type MeasureCommandResponse = z.infer<typeof measureCommandResponseSchema>;
export type RestrictedWithdrawalRequest = z.infer<typeof restrictedWithdrawalRequestSchema>;
export type RestrictedWithdrawalState = z.infer<typeof restrictedWithdrawalStateSchema>;
