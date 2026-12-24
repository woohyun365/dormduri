import { randomUUID } from 'node:crypto';
import { withSchema } from './member-inquiries';
import { createMember, type Member } from './members';

/**
 * A report on a member's season introduction for the e2e run, and what the operator's actions leave behind. The member
 * service writes the report in production; here the admin connection writes the same rows to the disposable schema.
 */
export interface ProfileReport {
  readonly id: string;
  readonly reporter: Member;
  readonly reported: Member;
  readonly detail: string;
  readonly intro: string;
}

/** A HIGH report received an hour ago on a member registered in a season that runs two more months. */
export async function createProfileReport(
  nicknames: { readonly reporter: string; readonly reported: string },
  { detail, intro }: { readonly detail: string; readonly intro: string },
): Promise<ProfileReport> {
  const reporter = await createMember(nicknames.reporter);
  const reported = await createMember(nicknames.reported);
  const [id, seasonId, participantId] = [randomUUID(), randomUUID(), randomUUID()];
  await withSchema(async (client) => {
    await client.query(
      `INSERT INTO "CampusMaster" (code, "nameKo", "isOperated") VALUES ('CHUNCHEON', '춘천캠퍼스', true)
       ON CONFLICT (code) DO NOTHING`,
    );
    await client.query(
      `INSERT INTO "Season"
         (id, "academicYear", semester, name, "preparationStartDate", "matchingStartDate", "seasonEndDate")
       VALUES ($1, 2026, 2, 'e2e 시즌', CURRENT_DATE - 60, CURRENT_DATE - 30, CURRENT_DATE + 60)`,
      [seasonId],
    );
    await client.query(
      `INSERT INTO "SeasonParticipant"
         (id, "seasonId", "userId", "participantStatus", "campusCodeSnapshot", "genderSnapshot")
       VALUES ($1, $2, $3, 'ACTIVE', 'CHUNCHEON', 'M')`,
      [participantId, seasonId, reported.id],
    );
    await client.query(
      `INSERT INTO "SeasonParticipantProfile"
         ("participantId", "nicknameSnapshot", "nicknameNormalizedSnapshot", intro)
       VALUES ($1, $2, $2, $3)`,
      [participantId, reported.nickname, intro],
    );
    await client.query(
      `INSERT INTO "ReportCase"
         (id, "reporterUserId", "targetType", "targetId", "targetUserId", "targetParticipantId", "seasonId", reason,
          "riskTier", detail, "falseReportDisclaimerAcceptedAt", "targetSnapshot", "receivedAt", "createdAt")
       SELECT $1, $2, 'PROFILE', $3, $3, $4, $5, 'HATE_OR_DISCRIMINATION', 'HIGH', $6, at, $7, at, at
       FROM (SELECT NOW() - INTERVAL '1 hour' AS at) received`,
      [
        id,
        reporter.id,
        reported.id,
        participantId,
        seasonId,
        detail,
        JSON.stringify({ targetKind: 'PROFILE', targetDisplayName: reported.nickname }),
      ],
    );
  });
  return { id, reporter, reported, detail, intro };
}

/** How many views of the report the audit holds (operator-access.md OA-R12). */
export function recordedReportViews({ id }: ProfileReport): Promise<number> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ views: number }>(
      `SELECT count(*)::int AS views FROM "AdminAuditEvent"
       WHERE action = 'TARGET_VIEW' AND "targetType" = 'REPORT_CASE' AND "targetId" = $1`,
      [id],
    );
    return rows[0]!.views;
  });
}

export function accountStatus({ id }: Member): Promise<string> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ status: string }>(
      'SELECT status FROM "UserAccount" WHERE id = $1',
      [id],
    );
    return rows[0]!.status;
  });
}

/** The kinds of the notifications the member got, the oldest first. */
export function notificationKinds({ id }: Member): Promise<string[]> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ kind: string }>(
      'SELECT kind::text AS kind FROM "UserNotification" WHERE "recipientUserId" = $1 ORDER BY "createdAt", kind',
      [id],
    );
    return rows.map(({ kind }) => kind);
  });
}

/** Whether other members read a sentence of the operators in place of the introduction. */
export function introHidden({ reported }: ProfileReport): Promise<boolean> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ hidden: boolean }>(
      `SELECT profile."introHiddenAt" IS NOT NULL AS hidden FROM "SeasonParticipantProfile" profile
       JOIN "SeasonParticipant" participant ON participant.id = profile."participantId"
       WHERE participant."userId" = $1`,
      [reported.id],
    );
    return rows[0]!.hidden;
  });
}

/** How many withdrawals an operator asked for wait for the member service. */
export function waitingWithdrawals({ id }: Member): Promise<number> {
  return withSchema(async (client) => {
    const { rows } = await client.query<{ waiting: number }>(
      `SELECT count(*)::int AS waiting FROM "SafetyRetentionRequest"
       WHERE kind = 'ACCOUNT_DELETION' AND "targetUserId" = $1 AND "skippedAt" IS NULL`,
      [id],
    );
    return rows[0]!.waiting;
  });
}
