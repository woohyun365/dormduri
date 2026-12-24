import type { Prisma } from '@repo/database/client';
import { isActiveMember } from '@repo/account-data-access';
import {
  findOpenParticipations,
  readEnforcementHistory,
  readReportedContent,
} from '@repo/safety-data-access';
import { suggestSanctionStep, type SanctionHistory } from '@repo/safety-util';
import type { BackofficeReportDetailResponse } from '@repo/shared/backoffice';
import { z } from 'zod';
import type { BackofficeTransaction } from '../platform/database/backoffice-prisma.js';
import { REPORT_QUEUE_SELECT, serializeReportRow } from './report-queue.js';

export const REPORT_DETAIL_SELECT = {
  ...REPORT_QUEUE_SELECT,
  reporterUserId: true,
  detail: true,
  evidenceAttachmentIds: true,
  targetSnapshot: true,
  targetUserId: true,
  targetParticipantId: true,
  targetThreadId: true,
  targetMessageId: true,
  targetMatchRequestId: true,
  seasonId: true,
} as const satisfies Prisma.ReportCaseSelect;

type ReportDetailRow = Prisma.ReportCaseGetPayload<{ select: typeof REPORT_DETAIL_SELECT }>;

/** One report with what an operator decides it from. The caller has recorded the view in the same transaction. */
export async function readReportDetail(
  tx: BackofficeTransaction,
  report: ReportDetailRow,
  now: Date,
): Promise<BackofficeReportDetailResponse> {
  const season =
    report.seasonId === null
      ? null
      : await tx.season.findUnique({
          where: { id: report.seasonId },
          select: { id: true, name: true },
        });
  const texts = await readReportedContent(tx, report);
  return {
    report: {
      ...serializeReportRow(report),
      reporterUserId: report.reporterUserId,
      detail: report.detail || null,
      attachmentCount: attachmentCount(report.evidenceAttachmentIds),
      targetDisplayName: snapshotDisplayName(report.targetSnapshot),
      season,
    },
    reportedTexts: texts.map(({ kind, author, state, text, sentAt, reported }) => ({
      kind,
      author,
      state,
      text,
      sentAt: sentAt?.toISOString() ?? null,
      reported,
    })),
    reportedMember:
      report.targetUserId === null ? null : await readReportedMember(tx, report.targetUserId, now),
    available: {
      hideReportedText: texts.some(({ measurable }) => measurable !== null),
      contentRestriction: await isParticipationOpen(tx, report, now),
    },
  };
}

async function readReportedMember(tx: BackofficeTransaction, userId: string, now: Date) {
  const history = await readEnforcementHistory(tx, userId, now);
  return {
    userId,
    withdrawn: !(await isActiveMember(tx, userId)),
    sanctions: history.sanctions.map(
      ({ id, kind, severity, reason, startsAt, endsAt, revokedAt }) => ({
        id,
        kind,
        severity,
        reason,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt?.toISOString() ?? null,
        revokedAt: revokedAt?.toISOString() ?? null,
      }),
    ),
    contentMeasures: history.contentMeasures.map(
      ({ id, targetType, status, reason, hiddenAt, closedAt }) => ({
        id,
        targetType,
        status,
        reason,
        hiddenAt: hiddenAt.toISOString(),
        closedAt: closedAt?.toISOString() ?? null,
      }),
    ),
    suggestedSteps: suggestedSteps(history, now),
  };
}

function suggestedSteps(history: SanctionHistory, now: Date) {
  return {
    MINOR: suggestSanctionStep('MINOR', history, now),
    MAJOR: suggestSanctionStep('MAJOR', history, now),
    CRITICAL: suggestSanctionStep('CRITICAL', history, now),
  };
}

async function isParticipationOpen(
  tx: BackofficeTransaction,
  { targetUserId, targetParticipantId }: ReportDetailRow,
  now: Date,
): Promise<boolean> {
  if (targetUserId === null || targetParticipantId === null) return false;
  const open = await findOpenParticipations(tx, targetUserId, now);
  return open.some(({ id }) => id === targetParticipantId);
}

/** Intake writes the ids as a JSON list; the operator sees how many there are, never the ids. */
function attachmentCount(ids: Prisma.JsonValue): number {
  return Array.isArray(ids) ? ids.length : 0;
}

const snapshotSchema = z.object({ targetDisplayName: z.string().trim().min(1) });

/** Intake copies the nickname into the snapshot of a profile report only. */
function snapshotDisplayName(snapshot: Prisma.JsonValue): string | null {
  const parsed = snapshotSchema.safeParse(snapshot);
  return parsed.success ? parsed.data.targetDisplayName : null;
}
