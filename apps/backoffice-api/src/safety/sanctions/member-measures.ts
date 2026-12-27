import type { Prisma } from '@repo/database/client';
import type { MemberStanding } from '@repo/account-data-access';
import {
  endOfKoreaDate,
  findOpenParticipations,
  isReplaceableSanction,
} from '@repo/safety-data-access';
import { sanctionNoticeStatus, toEnforcementNoticeId } from '@repo/safety-util';
import type {
  BackofficeUserSanctionsResponse,
  MeasureCommandResponse,
  MemberMeasure,
  NicknameRestoreOutcome,
  RestrictedWithdrawalState,
} from '@repo/shared/backoffice';
import { readMeasureAppeals } from '@repo/support-data-access';
import type { BackofficeTransaction } from '#platform/database/backoffice-prisma.js';
import { suggestedSteps, withEarlierAccounts, withoutSanction } from './sanction-steps.js';

const SANCTION_SELECT = {
  id: true,
  kind: true,
  severity: true,
  reason: true,
  reportCaseId: true,
  basis: true,
  startsAt: true,
  endsAt: true,
  revokedAt: true,
  revokeReason: true,
  replacedBySanctionId: true,
  createdAt: true,
} as const satisfies Prisma.SanctionSelect;

const CONTENT_MEASURE_SELECT = {
  id: true,
  targetType: true,
  status: true,
  reason: true,
  reportCaseId: true,
  hiddenAt: true,
  closedAt: true,
  restoreReason: true,
  createdAt: true,
} as const satisfies Prisma.ContentMeasureSelect;

type SanctionRow = Prisma.SanctionGetPayload<{ select: typeof SANCTION_SELECT }>;
type ContentMeasureRow = Prisma.ContentMeasureGetPayload<{ select: typeof CONTENT_MEASURE_SELECT }>;
type Member = Pick<MemberStanding, 'withdrawn' | 'status' | 'suspendedUntil'>;

/** The order of the history an operator sees; `readLastMeasureId` has to agree with it. */
function newestFirst(
  left: { readonly id: string; readonly createdAt: Date },
  right: { readonly id: string; readonly createdAt: Date },
): number {
  return right.createdAt.getTime() - left.createdAt.getTime() || (left.id < right.id ? 1 : -1);
}

/** The newest measure on the member's record, of either kind, or null when there is none. */
export async function readLastMeasureId(
  tx: BackofficeTransaction,
  userId: string,
): Promise<string | null> {
  const query = { where: { targetUserId: userId }, select: { id: true, createdAt: true } } as const;
  const sanctions = await tx.sanction.findMany(query);
  const contentMeasures = await tx.contentMeasure.findMany(query);
  return [...sanctions, ...contentMeasures].sort(newestFirst)[0]?.id ?? null;
}

/** The member's measures still on record, the newest first, and the steps they lead to. */
async function readMeasures(
  tx: BackofficeTransaction,
  userId: string,
  withdrawn: boolean,
  now: Date,
): Promise<Pick<BackofficeUserSanctionsResponse, 'measures' | 'suggestedSteps'>> {
  const where = { targetUserId: userId };
  const sanctions = await tx.sanction.findMany({ where, select: SANCTION_SELECT });
  const contentMeasures = await tx.contentMeasure.findMany({
    where,
    select: CONTENT_MEASURE_SELECT,
  });
  const own = { sanctions, contentMeasures };
  const { history } = withdrawn
    ? { history: own }
    : await withEarlierAccounts(tx, userId, own, now);
  const rows = [
    ...sanctions.map((row) => ({
      row,
      measure: withdrawn
        ? withdrawnSanction(row, now)
        : {
            ...withdrawnSanction(row, now),
            severity: row.severity,
            reason: row.reason,
            reportId: row.reportCaseId,
            basis: row.basis,
            closeReason: row.revokeReason,
            replacementSteps: isReplaceableSanction(row, now)
              ? suggestedSteps(withoutSanction(history, row.id), now)
              : null,
          },
    })),
    ...contentMeasures.map((row) => ({
      row,
      measure: withdrawn
        ? withdrawnContentMeasure(row)
        : {
            ...withdrawnContentMeasure(row),
            reason: row.reason,
            reportId: row.reportCaseId,
            closeReason: row.restoreReason,
          },
    })),
  ];
  return {
    measures: rows
      .sort((left, right) => newestFirst(left.row, right.row))
      .map(({ measure }) => measure),
    suggestedSteps: withdrawn ? null : suggestedSteps(history, now),
  };
}

/** Only the kind, the state and the times: what an operator sees of a withdrawn member (operator-access.md OA-R12). */
function withdrawnSanction(row: SanctionRow, now: Date): MemberMeasure & { record: 'SANCTION' } {
  return {
    record: 'SANCTION',
    id: row.id,
    kind: row.kind,
    state: sanctionState(row, now),
    severity: null,
    reason: null,
    reportId: null,
    basis: null,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt?.toISOString() ?? null,
    closedAt: row.revokedAt?.toISOString() ?? null,
    closeReason: null,
    replacementSteps: null,
  };
}

function withdrawnContentMeasure(
  row: ContentMeasureRow,
): MemberMeasure & { record: 'CONTENT_MEASURE' } {
  return {
    record: 'CONTENT_MEASURE',
    id: row.id,
    targetType: row.targetType,
    state: row.status,
    reason: null,
    reportId: null,
    startsAt: row.hiddenAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
    closeReason: null,
  };
}

/** Feedback and a warning limit nothing and have no end, so they stand until an operator revokes them. */
function sanctionState(row: SanctionRow, now: Date) {
  if (row.replacedBySanctionId !== null) return 'REPLACED';
  if (row.revokedAt !== null) return 'REVOKED';
  if (row.kind === 'FEEDBACK' || row.kind === 'WARNING') return 'ACTIVE';
  return sanctionNoticeStatus(row, now);
}

/** The record tab of one member. The caller has recorded the view in the same transaction. */
export async function readMemberMeasures(
  tx: BackofficeTransaction,
  userId: string,
  { withdrawn }: Pick<Member, 'withdrawn'>,
  now: Date,
): Promise<BackofficeUserSanctionsResponse> {
  return {
    withdrawn,
    ...(await readMeasures(tx, userId, withdrawn, now)),
    participation: withdrawn ? null : await readParticipation(tx, userId, now),
    withdrawal: withdrawn ? null : await readWithdrawal(tx, userId),
    appealed: withdrawn ? [] : await readAppealed(tx, userId),
  };
}

/** The measures an appeal was written against, and those that came from the decision on one (IE-R9). */
export async function readAppealed(
  tx: BackofficeTransaction,
  userId: string,
): Promise<BackofficeUserSanctionsResponse['appealed']> {
  const appeals = await readMeasureAppeals(tx, userId);
  const decided = await tx.supportTicket.findMany({
    where: { requesterUserId: userId, appealOutcome: 'CHANGED' },
    select: { appealAuditEventId: true },
  });
  const decisions = new Set(decided.map(({ appealAuditEventId }) => appealAuditEventId));
  const query = {
    where: { targetUserId: userId },
    select: { id: true, operatorAuditEventId: true },
  } as const;
  const sanctions = await tx.sanction.findMany(query);
  const contentMeasures = await tx.contentMeasure.findMany(query);
  return [
    ...sanctions.map((row) => ({ row, type: 'sanction' as const })),
    ...contentMeasures.map((row) => ({ row, type: 'content-measure' as const })),
  ].flatMap(({ row, type }) => {
    const ticketId = appeals.get(toEnforcementNoticeId({ type, recordId: row.id })) ?? null;
    return ticketId !== null || decisions.has(row.operatorAuditEventId)
      ? [{ measureId: row.id, ticketId }]
      : [];
  });
}

/**
 * What a command changed: the rows it wrote or closed, and every other measure that can still be replaced, because the
 * step suggested in its place follows from the rest of the record.
 */
export async function readCommandResult(
  tx: BackofficeTransaction,
  {
    targetUserId,
    measureIds,
    nicknameRestore = null,
  }: {
    targetUserId: string;
    measureIds: readonly string[];
    nicknameRestore?: NicknameRestoreOutcome | null;
  },
  member: Member | null,
  now: Date,
): Promise<MeasureCommandResponse> {
  const { measures, suggestedSteps: steps } = await readMeasures(
    tx,
    targetUserId,
    member === null || member.withdrawn,
    now,
  );
  return {
    measures: measures.filter(
      (measure) =>
        measureIds.includes(measure.id) ||
        (measure.record === 'SANCTION' && measure.replacementSteps !== null),
    ),
    suggestedSteps: steps,
    account: {
      status: member?.status ?? 'ACTIVE',
      suspendedUntil: member?.suspendedUntil?.toISOString() ?? null,
    },
    nicknameRestore,
  };
}

/** A content restriction reaches the season under way first when a member is in more than one. */
async function readParticipation(tx: BackofficeTransaction, userId: string, now: Date) {
  const [open] = (await findOpenParticipations(tx, userId, now)).sort(
    (left, right) => left.seasonEndDate.getTime() - right.seasonEndDate.getTime(),
  );
  if (!open) return null;
  const { name } = await tx.season.findUniqueOrThrow({
    where: { id: open.seasonId },
    select: { name: true },
  });
  return { participantId: open.id, seasonName: name };
}

/** The latest withdrawal an operator asked for. The row goes once it is done or no longer says anything (IE-R8). */
async function readWithdrawal(
  tx: BackofficeTransaction,
  userId: string,
): Promise<RestrictedWithdrawalState | null> {
  const request = await tx.safetyRetentionRequest.findFirst({
    where: { targetUserId: userId, kind: 'ACCOUNT_DELETION' },
    orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
    select: { requestedAt: true, skippedAt: true, skipReason: true, seasonEndDate: true },
  });
  if (!request) return null;
  const { requestedAt, skippedAt, skipReason, seasonEndDate } = request;
  return {
    requestedAt: requestedAt.toISOString(),
    skipped:
      skippedAt && skipReason && seasonEndDate
        ? {
            at: skippedAt.toISOString(),
            reason: skipReason,
            seasonEndsAt: endOfKoreaDate(seasonEndDate).toISOString(),
          }
        : null,
  };
}
