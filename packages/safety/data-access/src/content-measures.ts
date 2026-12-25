import type { ContentMeasureTargetType, Prisma, ReportReason } from '@repo/database/client';
import { SafetyStateError } from './safety-state-error.js';

export type ContentMeasureClient = Pick<
  Prisma.TransactionClient,
  'contentMeasure' | 'seasonParticipantProfile' | 'seasonParticipantProfileHistory' | 'matchRequest'
>;

/** How long a member may appeal before a hidden text is deleted (docs/policies/incident-enforcement.md). */
export const CONTENT_MEASURE_APPEAL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1_000;

/** A text a measure reaches: the intro of a participation or the note of a match request. */
export interface MeasuredText {
  readonly targetType: ContentMeasureTargetType;
  readonly targetId: string;
}

export interface NewContentMeasure extends MeasuredText {
  readonly targetUserId: string;
  readonly seasonId: string | null;
  readonly reason: ReportReason;
  readonly reportCaseId: string;
  readonly operatorAuditEventId: string;
  readonly now: Date;
}

/**
 * Hides a text from other members and keeps it for the appeal. The copies of an intro that hold the same text are hidden
 * with it. The caller has checked that the reported member wrote the text.
 */
export async function hideContent(
  tx: ContentMeasureClient,
  input: NewContentMeasure,
): Promise<{ readonly id: string }> {
  const { targetType, targetId, now } = input;
  const hidden =
    targetType === 'SEASON_PROFILE_INTRO'
      ? await hideIntro(tx, targetId, now)
      : await hideNote(tx, targetId, now);
  if (!hidden) throw new SafetyStateError('TEXT_NOT_HIDEABLE');
  return tx.contentMeasure.create({
    data: {
      targetUserId: input.targetUserId,
      targetType,
      targetId,
      seasonId: input.seasonId,
      reason: input.reason,
      reportCaseId: input.reportCaseId,
      hiddenAt: now,
      deletionDueAt: new Date(now.getTime() + CONTENT_MEASURE_APPEAL_DAYS * DAY_MS),
      operatorAuditEventId: input.operatorAuditEventId,
      createdAt: now,
    },
    select: { id: true },
  });
}

async function hideIntro(tx: ContentMeasureClient, participantId: string, now: Date) {
  const profile = await tx.seasonParticipantProfile.findUnique({
    where: { participantId },
    select: { intro: true },
  });
  if (!profile || profile.intro === '') return false;
  const { count } = await tx.seasonParticipantProfile.updateMany({
    where: { participantId, intro: profile.intro, introHiddenAt: null },
    data: { introHiddenAt: now, updatedAt: now },
  });
  if (count !== 1) return false;
  await tx.seasonParticipantProfileHistory.updateMany({
    where: { participantId, intro: profile.intro, introHiddenAt: null },
    data: { introHiddenAt: now },
  });
  return true;
}

async function hideNote(tx: ContentMeasureClient, matchRequestId: string, now: Date) {
  const { count } = await tx.matchRequest.updateMany({
    where: {
      id: matchRequestId,
      noteHiddenAt: null,
      AND: [{ note: { not: null } }, { note: { not: '' } }],
    },
    data: { noteHiddenAt: now },
  });
  return count === 1;
}

export interface DueContentMeasure {
  readonly id: string;
  readonly deletionDueAt: Date;
}

/** Hidden texts whose appeal time is over, the longest due first. */
export function findDueContentMeasures(
  client: Pick<ContentMeasureClient, 'contentMeasure'>,
  input: { readonly now: Date; readonly after: DueContentMeasure | null; readonly limit: number },
): Promise<DueContentMeasure[]> {
  const { now, after, limit } = input;
  return client.contentMeasure.findMany({
    where: {
      status: 'HIDDEN',
      deletionDueAt: { lte: now },
      ...(after
        ? {
            OR: [
              { deletionDueAt: { gt: after.deletionDueAt } },
              { deletionDueAt: after.deletionDueAt, id: { gt: after.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ deletionDueAt: 'asc' }, { id: 'asc' }],
    take: limit,
    select: { id: true, deletionDueAt: true },
  });
}

/**
 * Deletes the text of a hidden measure for good, with the copies it hid. The hidden mark goes too: there is no text left
 * to keep from others, and the mark would hide one written later. False when the measure is no longer hidden.
 */
export async function deleteHiddenContent(
  tx: ContentMeasureClient,
  { id, now }: { readonly id: string; readonly now: Date },
): Promise<boolean> {
  const { count } = await tx.contentMeasure.updateMany({
    where: { id, status: 'HIDDEN' },
    data: { status: 'DELETED', closedAt: now },
  });
  if (count !== 1) return false;
  const { targetType, targetId, hiddenAt } = await tx.contentMeasure.findUniqueOrThrow({
    where: { id },
    select: { targetType: true, targetId: true, hiddenAt: true },
  });
  if (targetType === 'SEASON_PROFILE_INTRO') {
    await tx.seasonParticipantProfile.updateMany({
      where: { participantId: targetId, introHiddenAt: hiddenAt },
      data: { intro: '', introHiddenAt: null, updatedAt: now },
    });
    await tx.seasonParticipantProfileHistory.updateMany({
      where: { participantId: targetId, introHiddenAt: hiddenAt },
      data: { intro: '', introHiddenAt: null },
    });
  } else {
    await tx.matchRequest.updateMany({
      where: { id: targetId, noteHiddenAt: hiddenAt },
      data: { note: null, noteHiddenAt: null },
    });
  }
  return true;
}

export interface RestoredContent extends MeasuredText {
  readonly id: string;
  readonly targetUserId: string;
}

/**
 * Shows a hidden text to other members again, with the copies the measure hid. A text the writer changed meanwhile shows
 * as it is now, and one that another measure hides stays hidden: only the marks of this measure go.
 */
export async function restoreContent(
  tx: ContentMeasureClient,
  input: {
    readonly id: string;
    /** Why, in the operator's words. The member does not see it. */
    readonly reason: string;
    readonly operatorAuditEventId: string;
    readonly now: Date;
  },
): Promise<RestoredContent> {
  const { id, reason, operatorAuditEventId, now } = input;
  const { count } = await tx.contentMeasure.updateMany({
    where: { id, status: 'HIDDEN' },
    data: {
      status: 'RESTORED',
      closedAt: now,
      restoreReason: reason,
      restoreAuditEventId: operatorAuditEventId,
    },
  });
  const measure = await tx.contentMeasure.findUnique({
    where: { id },
    select: { id: true, targetUserId: true, targetType: true, targetId: true, hiddenAt: true },
  });
  if (!measure) throw new SafetyStateError('CONTENT_MEASURE_NOT_FOUND');
  if (count !== 1) throw new SafetyStateError('CONTENT_MEASURE_CLOSED');
  const { hiddenAt, ...restored } = measure;
  const { targetType, targetId } = restored;
  if (targetType === 'SEASON_PROFILE_INTRO') {
    await tx.seasonParticipantProfile.updateMany({
      where: { participantId: targetId, introHiddenAt: hiddenAt },
      data: { introHiddenAt: null, updatedAt: now },
    });
    await tx.seasonParticipantProfileHistory.updateMany({
      where: { participantId: targetId, introHiddenAt: hiddenAt },
      data: { introHiddenAt: null },
    });
  } else {
    await tx.matchRequest.updateMany({
      where: { id: targetId, noteHiddenAt: hiddenAt },
      data: { noteHiddenAt: null },
    });
  }
  return restored;
}
