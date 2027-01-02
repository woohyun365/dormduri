import {
  applyMemberRestriction,
  isActiveMember,
  readMemberStanding,
  type SessionEndSignal,
} from '@repo/account-data-access';
import {
  findRunningSeasonId,
  imposeSanction,
  readMemberRestriction,
  readSanction,
  replaceSanction,
  requestWithdrawnMemberSettlement,
  restoreContent,
  revokeSanction,
  type SanctionRecord,
} from '@repo/safety-data-access';
import type {
  NewMeasure,
  NicknameEnforceRequest,
  NicknameRestoreOutcome,
} from '@repo/shared/backoffice';
import type { BackofficeTransaction } from '#platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import { readLastMeasureId } from './member-measures.js';
import {
  enforcementLiftedNotice,
  enforcementNotice,
  nicknameEnforcedNotice,
  nicknameRestoredNotice,
  type MemberNotice,
} from './member-notices.js';
import { putNicknameBack, replaceNickname } from './nickname-measure.js';
import { checkedOverrideReason, restrictsAccount } from './sanction-steps.js';

export interface MeasureContext {
  /** The admin audit row written first in the same transaction. */
  readonly operatorAuditEventId: string;
  /** Database time of the transaction. */
  readonly now: Date;
  readonly sessionEndSignal: SessionEndSignal;
}

/** What a command did, for the caller to write into the inbox with its own notices and to answer from. */
export interface MeasureResult {
  readonly targetUserId: string;
  /** The rows it wrote or closed. */
  readonly measureIds: readonly string[];
  readonly notices: readonly MemberNotice[];
  /** What restoring a replaced nickname did to the live one. */
  readonly nicknameRestore?: NicknameRestoreOutcome;
}

/**
 * Takes a measure on a member without a report. Neither a withdrawn member nor a synthetic account gets one. No report
 * closes here, so the newest measure the operator saw stops a request that comes twice, and one decided from a record that
 * has changed since.
 */
export async function applyDirectSanction(
  tx: BackofficeTransaction,
  input: {
    readonly userId: string;
    readonly basis: string;
    readonly lastMeasureId: string | null;
    readonly measure: NewMeasure;
  },
  context: MeasureContext,
): Promise<MeasureResult> {
  const { userId, basis, lastMeasureId, measure } = input;
  const { operatorAuditEventId, now } = context;
  await requireMember(tx, userId, now);
  if ((await readLastMeasureId(tx, userId)) !== lastMeasureId) {
    throw new BackofficeApiError(
      'conflict',
      'the record has a newer measure than the operator saw',
    );
  }
  const stepOverrideReason = await checkedOverrideReason(tx, userId, measure, { now });
  const imposed = await imposeSanction(tx, {
    ...newSanction(measure, stepOverrideReason),
    targetUserId: userId,
    reportCaseId: null,
    basis,
    seasonId: await findRunningSeasonId(tx, userId, now),
    operatorAuditEventId,
    now,
  });
  if (restrictsAccount(measure)) await settleAccount(tx, userId, context);
  return {
    targetUserId: userId,
    measureIds: [imposed.id],
    notices: [measureNotice(userId, imposed.id, measure, now)],
  };
}

/**
 * Takes a sanction back and brings the account in line with what is left. For a member who has withdrawn it asks the
 * user API to settle the retained records and the limit on signing up again instead. An appeal decision calls this in its
 * own transaction and writes the notices with its own.
 */
export async function applySanctionRevocation(
  tx: BackofficeTransaction,
  { sanctionId, reason }: { readonly sanctionId: string; readonly reason: string },
  context: MeasureContext,
): Promise<MeasureResult> {
  const { operatorAuditEventId, now } = context;
  const revoked = await revokeSanction(tx, { id: sanctionId, reason, operatorAuditEventId, now });
  const { targetUserId } = revoked;
  const result = { targetUserId, measureIds: [sanctionId] };
  if (!(await isActiveMember(tx, targetUserId))) {
    await requestWithdrawnMemberSettlement(tx, { targetUserId, reportCaseId: null, now });
    return { ...result, notices: [] };
  }
  const accountReopened = await reopensAccount(tx, revoked, context);
  return { ...result, notices: [liftedNotice(revoked, accountReopened, now)] };
}

/**
 * Puts another sanction in the place of one. The member hears of the new one, and that the account is open again when it
 * is: a restricted member could not open the notifications, so this one also goes by mail.
 */
export async function applySanctionReplacement(
  tx: BackofficeTransaction,
  input: { readonly sanctionId: string; readonly reason: string; readonly measure: NewMeasure },
  context: MeasureContext,
): Promise<MeasureResult> {
  const { sanctionId, reason, measure } = input;
  const { operatorAuditEventId, now } = context;
  const { targetUserId } = await readSanction(tx, sanctionId);
  await requireMember(tx, targetUserId, now);
  const { replaced, imposed } = await replaceSanction(tx, {
    id: sanctionId,
    reason,
    next: newSanction(
      measure,
      await checkedOverrideReason(tx, targetUserId, measure, {
        now,
        replacedSanctionId: sanctionId,
      }),
    ),
    operatorAuditEventId,
    now,
  });
  const accountReopened = await reopensAccount(tx, replaced, context);
  return {
    targetUserId,
    measureIds: [imposed.id, sanctionId],
    notices: [
      measureNotice(targetUserId, imposed.id, measure, now),
      ...(accountReopened ? [liftedNotice(replaced, accountReopened, now)] : []),
    ],
  };
}

/**
 * Replaces the nickname of a member with a temporary one and records it as a measure the member can appeal. The live
 * nickname has to be the one the operator judged, so a request that comes twice replaces it once.
 */
export async function applyNicknameEnforcement(
  tx: BackofficeTransaction,
  input: NicknameEnforceRequest & { readonly userId: string },
  context: MeasureContext,
): Promise<{
  readonly measureId: string;
  readonly temporaryNickname: string;
  readonly notices: readonly MemberNotice[];
}> {
  const { userId, category } = input;
  const { now } = context;
  await requireMember(tx, userId, now);
  const replaced = await replaceNickname(tx, input, context);
  return {
    ...replaced,
    notices: [nicknameEnforcedNotice(userId, replaced.measureId, { reason: category, now })],
  };
}

/**
 * Shows a hidden text to other members again, or puts a replaced nickname back; the rest is as for a revoked sanction.
 */
export async function applyContentRestoration(
  tx: BackofficeTransaction,
  { measureId, reason }: { readonly measureId: string; readonly reason: string },
  context: MeasureContext,
): Promise<MeasureResult> {
  const { operatorAuditEventId, now } = context;
  const { targetUserId, targetType, targetId } = await restoreContent(tx, {
    id: measureId,
    reason,
    operatorAuditEventId,
    now,
  });
  const result = { targetUserId, measureIds: [measureId] };
  if (!(await isActiveMember(tx, targetUserId))) {
    await requestWithdrawnMemberSettlement(tx, { targetUserId, reportCaseId: null, now });
    return { ...result, notices: [] };
  }
  if (targetType === 'NICKNAME') {
    const nicknameRestore = await putNicknameBack(
      tx,
      { userId: targetUserId, contentMeasureId: measureId, nicknameChangeId: targetId },
      context,
    );
    return {
      ...result,
      notices: [nicknameRestoredNotice(targetUserId, measureId, { nicknameRestore, now })],
      nicknameRestore,
    };
  }
  return {
    ...result,
    notices: [
      enforcementLiftedNotice(
        targetUserId,
        { type: 'content-measure', recordId: measureId },
        'CONTENT_HIDDEN',
        { accountReopened: false, now },
      ),
    ],
  };
}

/** Serializable with a withdrawal under way, so no new measure is written for an account that is about to go. */
async function requireMember(tx: BackofficeTransaction, userId: string, now: Date): Promise<void> {
  const member = await readMemberStanding(tx, userId, now);
  if (!member) throw new BackofficeApiError('not_found');
  if (member.withdrawn || member.synthetic) {
    throw new BackofficeApiError('conflict', 'only a member who has not withdrawn gets a measure');
  }
}

function newSanction(measure: NewMeasure, stepOverrideReason: string | null) {
  const { kind, severity, reason } = measure;
  return {
    kind,
    severity,
    reason,
    stepOverrideReason,
    ...(measure.kind === 'CONTENT_RESTRICTION'
      ? { participantId: measure.participantId, restriction: measure.participationHold }
      : { participantId: null, restriction: 'HIDE' as const }),
  };
}

/** Brings the account in line with every sanction in force. */
async function settleAccount(
  tx: BackofficeTransaction,
  userId: string,
  { operatorAuditEventId, now, sessionEndSignal }: MeasureContext,
) {
  const restriction = await readMemberRestriction(tx, userId, now);
  await applyMemberRestriction(tx, {
    userId,
    restriction,
    operatorAuditEventId,
    now,
    sessionEndSignal,
  });
  return restriction;
}

/** Settles the account after a sanction was taken back; true when that opens the account again. */
async function reopensAccount(
  tx: BackofficeTransaction,
  lifted: SanctionRecord,
  context: MeasureContext,
): Promise<boolean> {
  const { status } = await settleAccount(tx, lifted.targetUserId, context);
  const heldAccount =
    restrictsAccount(lifted) && (lifted.endsAt === null || lifted.endsAt > context.now);
  return heldAccount && status === 'ACTIVE';
}

function measureNotice(userId: string, id: string, { kind, reason }: NewMeasure, now: Date) {
  return enforcementNotice(userId, { type: 'sanction', recordId: id }, kind, { reason, now });
}

function liftedNotice(
  { id, targetUserId, kind }: SanctionRecord,
  accountReopened: boolean,
  now: Date,
) {
  return enforcementLiftedNotice(targetUserId, { type: 'sanction', recordId: id }, kind, {
    accountReopened,
    now,
  });
}
