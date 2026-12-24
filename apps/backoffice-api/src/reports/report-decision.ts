import {
  applyMemberRestriction,
  isActiveMember,
  type SessionEndSignal,
} from '@repo/account-data-access';
import {
  notificationSourceEventKeys,
  writeNotification,
  type NotificationWriteInput,
} from '@repo/notifications-data-access';
import {
  hideContent,
  imposeSanction,
  readEnforcementHistory,
  readMemberRestriction,
  readReportedContent,
  requestWithdrawnMemberSettlement,
  resolveReport,
  type ReportPointer,
} from '@repo/safety-data-access';
import {
  suggestSanctionStep,
  toEnforcementNoticeId,
  toReportMemberOutcome,
  type SanctionSeverity,
  type SanctionStepKind,
} from '@repo/safety-util';
import type {
  BackofficeReportDecisionRequest,
  ReportSanctionRequest,
} from '@repo/shared/backoffice';
import type { BackofficeTransaction } from '../platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '../platform/http/api-error.js';

type ReportAction = Extract<BackofficeReportDecisionRequest, { resolution: 'ACTION_TAKEN' }>;

/** The report a decision closes, as the member service wrote it at intake. */
export interface DecidedReport extends ReportPointer {
  readonly id: string;
  readonly seasonId: string | null;
}

export interface DecisionContext {
  /** The admin audit row written first in the same transaction. */
  readonly operatorAuditEventId: string;
  /** Database time of the transaction. */
  readonly now: Date;
  readonly sessionEndSignal: SessionEndSignal;
  /** Where the user API's notification dispatchers of this database listen. */
  readonly outboxChannel: string;
}

/**
 * Closes a report and does what the decision says, all in the caller's transaction: the report, the sanction and the
 * hidden text, the account, the work left on a withdrawn member, then the notifications. The caller retries the whole
 * transaction, so nothing here reaches outside the database.
 */
export async function applyReportDecision(
  tx: BackofficeTransaction,
  report: DecidedReport,
  decision: BackofficeReportDecisionRequest,
  context: DecisionContext,
): Promise<void> {
  const { operatorAuditEventId, now } = context;
  await resolveReport(tx, {
    reportCaseId: report.id,
    resolution: decision.resolution,
    operatorAuditEventId,
    now,
  });
  const notices: MemberNotice[] = [
    {
      kind: 'REPORT_RESOLVED',
      recipientUserId: report.reporterUserId,
      targetId: report.id,
      sourceEventKey: notificationSourceEventKeys.reportResolved(report.id),
      payload: {
        status: 'RESOLVED',
        outcome: toReportMemberOutcome(decision.resolution),
        occurredAt: now.toISOString(),
      },
    },
  ];
  if (decision.resolution === 'ACTION_TAKEN') {
    notices.push(...(await takeAction(tx, report, decision, context)));
  }
  if (report.targetUserId !== null && !(await isActiveMember(tx, report.targetUserId))) {
    await requestWithdrawnMemberSettlement(tx, {
      targetUserId: report.targetUserId,
      reportCaseId: report.id,
      now,
    });
  }
  await notifyMembers(tx, notices, context);
}

async function takeAction(
  tx: BackofficeTransaction,
  report: DecidedReport,
  action: ReportAction,
  context: DecisionContext,
): Promise<MemberNotice[]> {
  const { targetUserId } = report;
  if (targetUserId === null) {
    throw new BackofficeApiError('conflict', 'the report names no member to act on');
  }
  const notices: MemberNotice[] = [];
  // The ladder is read before this decision adds to it.
  if (action.sanction) {
    notices.push(
      await sanctionMember(
        tx,
        { ...report, targetUserId },
        action.sanction,
        action.reason,
        context,
      ),
    );
  }
  if (action.hideReportedText) {
    notices.push(await hideText(tx, { ...report, targetUserId }, action.reason, context));
  }
  return notices;
}

type ReportOnMember = DecidedReport & { readonly targetUserId: string };

async function sanctionMember(
  tx: BackofficeTransaction,
  report: ReportOnMember,
  sanction: ReportSanctionRequest,
  reason: ReportAction['reason'],
  { operatorAuditEventId, now, sessionEndSignal }: DecisionContext,
): Promise<MemberNotice> {
  const { targetUserId } = report;
  // Feedback is no violation, so it has the lightest severity and no step to compare with.
  const step =
    sanction.kind === 'FEEDBACK'
      ? ({ severity: 'MINOR', stepOverrideReason: null } as const)
      : {
          severity: sanction.severity,
          stepOverrideReason: await checkedOverrideReason(tx, targetUserId, sanction, now),
        };
  const { id } = await imposeSanction(tx, {
    targetUserId,
    kind: sanction.kind,
    ...step,
    reason,
    reportCaseId: report.id,
    seasonId: report.seasonId,
    participantId: report.targetParticipantId,
    restriction: sanction.kind === 'CONTENT_RESTRICTION' ? sanction.participationHold : 'HIDE',
    operatorAuditEventId,
    now,
  });
  if (restrictsAccount(sanction)) {
    await applyMemberRestriction(tx, {
      userId: targetUserId,
      restriction: await readMemberRestriction(tx, targetUserId, now),
      operatorAuditEventId,
      now,
      sessionEndSignal,
    });
  }
  return enforcementNotice(targetUserId, { type: 'sanction', recordId: id }, sanction.kind, {
    reason,
    now,
  });
}

/** A suspension or a permanent ban: the account itself is restricted, so the operator re-authenticates first. */
export function restrictsAccount(sanction: ReportSanctionRequest): boolean {
  return sanction.kind === 'SUSPENSION' || sanction.kind === 'PERMANENT_BAN';
}

/** The reason of a step other than the suggested one. The suggested step needs none and keeps none. */
async function checkedOverrideReason(
  tx: BackofficeTransaction,
  userId: string,
  sanction: {
    readonly kind: SanctionStepKind;
    readonly severity: SanctionSeverity;
    readonly stepOverrideReason: string | null;
  },
  now: Date,
): Promise<string | null> {
  const history = await readEnforcementHistory(tx, userId, now);
  if (suggestSanctionStep(sanction.severity, history, now) === sanction.kind) return null;
  if (sanction.stepOverrideReason === null) {
    throw new BackofficeApiError('conflict', 'a step other than the suggested one needs a reason');
  }
  return sanction.stepOverrideReason;
}

async function hideText(
  tx: BackofficeTransaction,
  report: ReportOnMember,
  reason: ReportAction['reason'],
  { operatorAuditEventId, now }: DecisionContext,
): Promise<MemberNotice> {
  const texts = await readReportedContent(tx, report);
  const target = texts.find(({ measurable }) => measurable !== null)?.measurable;
  if (!target) {
    throw new BackofficeApiError('conflict', 'the reported member has no shown text to hide');
  }
  const { id } = await hideContent(tx, {
    ...target,
    targetUserId: report.targetUserId,
    seasonId: report.seasonId,
    reason,
    reportCaseId: report.id,
    operatorAuditEventId,
    now,
  });
  return enforcementNotice(
    report.targetUserId,
    { type: 'content-measure', recordId: id },
    'CONTENT_HIDDEN',
    { reason, now },
  );
}

type MemberNotice = NotificationWriteInput extends infer Input
  ? Input extends NotificationWriteInput
    ? Omit<Input, 'sender' | 'occurredAt'>
    : never
  : never;

/** What the member hears of a measure: the kind and the reason category, never the report or the reporter. */
function enforcementNotice(
  recipientUserId: string,
  record: Parameters<typeof toEnforcementNoticeId>[0],
  enforcement: ReportSanctionRequest['kind'] | 'CONTENT_HIDDEN',
  { reason, now }: { readonly reason: string; readonly now: Date },
): MemberNotice {
  const targetId = toEnforcementNoticeId(record);
  const notice = {
    recipientUserId,
    targetId,
    sourceEventKey: notificationSourceEventKeys.enforcementApplied(targetId),
  };
  const occurredAt = now.toISOString();
  return enforcement === 'FEEDBACK'
    ? { ...notice, kind: 'PROFILE_FEEDBACK', payload: { reason, occurredAt } }
    : { ...notice, kind: 'ENFORCEMENT_APPLIED', payload: { enforcement, reason, occurredAt } };
}

/** A member who has withdrawn hears nothing, in the inbox or by mail. */
async function notifyMembers(
  tx: BackofficeTransaction,
  notices: readonly MemberNotice[],
  { now, outboxChannel }: DecisionContext,
): Promise<void> {
  for (const notice of notices) {
    if (!(await isActiveMember(tx, notice.recipientUserId))) continue;
    await writeNotification(
      tx,
      { ...notice, sender: { type: 'OPERATOR' }, occurredAt: now },
      { outboxChannel },
    );
  }
}
