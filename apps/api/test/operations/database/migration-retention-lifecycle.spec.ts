import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(
  CURRENT_DIR,
  '../../../../../packages/database/prisma/migrations',
);

const normalize = (sql: string) => sql.replace(/\s+/gu, ' ');

function readRetentionLifecycleMigration(): string {
  const directories = readdirSync(MIGRATIONS_DIR).filter((name) =>
    /^\d{14}_retention_lifecycle_foundation$/u.test(name),
  );
  expect(directories, 'one retention lifecycle migration').toHaveLength(1);
  return normalize(
    readFileSync(path.join(MIGRATIONS_DIR, directories[0]!, 'migration.sql'), 'utf8'),
  );
}

function positionOf(sql: string, statement: string) {
  const position = sql.indexOf(statement);
  expect(position, statement).toBeGreaterThanOrEqual(0);
  return position;
}

describe('retention lifecycle migration', () => {
  it('파기 기록은 작업·날짜마다 한 행이고 음수가 아닌 건수만 담는다', () => {
    const sql = readRetentionLifecycleMigration();

    expect(sql).toContain(
      'CREATE TABLE "DataDisposalRecord" ( "task" TEXT NOT NULL, "disposalDate" DATE NOT NULL, "deletedCount" INTEGER NOT NULL DEFAULT 0, "batchCount" INTEGER NOT NULL DEFAULT 0, "oldestBasisAt" TIMESTAMPTZ(3), "lastRunAt" TIMESTAMPTZ(3) NOT NULL, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "DataDisposalRecord_pkey" PRIMARY KEY ("task","disposalDate") );',
    );
    expect(sql).toContain(
      'ADD CONSTRAINT "DataDisposalRecord_counts_check" CHECK ("deletedCount" >= 0 AND "batchCount" >= 0);',
    );
    expect(sql).toContain(
      'CREATE INDEX "DataDisposalRecord_disposalDate_idx" ON "DataDisposalRecord"("disposalDate");',
    );
  });

  it('행마다 남던 폐기 기록을 파기 기록으로 옮긴 뒤 값만 비운 행을 지우고 그다음 상태 값을 줄인다', () => {
    const sql = readRetentionLifecycleMigration();

    const convert = positionOf(sql, 'INSERT INTO "DataDisposalRecord"');
    const dropLogs = positionOf(
      sql,
      `DELETE FROM "RetentionAccessLog" WHERE "result" = 'DISPOSED';`,
    );
    const dropLogFk = positionOf(
      sql,
      'ALTER TABLE "RetentionAccessLog" DROP CONSTRAINT "RetentionAccessLog_retainedIdentityId_fkey";',
    );
    const dropVaultShells = positionOf(
      sql,
      `DELETE FROM "RetainedVaultObject" WHERE "state" = 'DISPOSED';`,
    );
    const dropAnchorShells = positionOf(
      sql,
      'DELETE FROM "RetainedIdentity" WHERE "retentionDisposedAt" IS NOT NULL;',
    );
    const narrowState = positionOf(
      sql,
      `CREATE TYPE "RetainedVaultObjectState_new" AS ENUM ('RETAINED', 'FAILED_MANUAL_REVIEW');`,
    );
    const narrowResult = positionOf(
      sql,
      `CREATE TYPE "RetentionAccessResult_new" AS ENUM ('DISCLOSED', 'DENIED');`,
    );
    const dropColumns = positionOf(
      sql,
      'ALTER TABLE "RetainedIdentity" DROP COLUMN "retentionDisposalReason", DROP COLUMN "retentionDisposedAt";',
    );

    expect(sql).toContain(`WHERE log."result" = 'DISPOSED' GROUP BY 1, 2;`);
    expect(sql).toContain(`(log."createdAt" AT TIME ZONE 'Asia/Seoul')::date`);
    expect(convert).toBeLessThan(dropLogs);
    // Access logs keep their target id: the foreign key goes before the targets are deleted.
    expect(dropLogFk).toBeLessThan(dropVaultShells);
    expect(dropLogFk).toBeLessThan(dropAnchorShells);
    expect(dropVaultShells).toBeLessThan(narrowState);
    expect(dropLogs).toBeLessThan(narrowResult);
    expect(dropAnchorShells).toBeLessThan(dropColumns);
    expect(sql).toContain(
      'ALTER TABLE "RetentionAccessLog" DROP CONSTRAINT "RetentionAccessLog_retainedVaultObjectId_fkey";',
    );
  });

  it('기한 열은 풀리지 않은 hold에서 채우고 보관된 대화는 마지막 보관 전환 시각을 받는다', () => {
    const sql = readRetentionLifecycleMigration();

    for (const [table, holdTable, foreignKey] of [
      ['RetainedIdentity', 'RetainedIdentityHold', 'retainedIdentityId'],
      ['RetainedVaultObject', 'RetainedVaultObjectHold', 'retainedVaultObjectId'],
    ] as const) {
      expect(sql).toContain(`ALTER TABLE "${table}" ADD COLUMN "disposeAfter" TIMESTAMPTZ(3);`);
      expect(sql).toContain(`LEFT JOIN "${holdTable}" hold ON hold."${foreignKey}" = `);
      expect(sql).toContain(`AND hold."releasedAt" IS NULL GROUP BY`);
    }
    expect(
      sql.match(
        /SET "disposeAfter" = CASE WHEN holds\."openEnded" THEN NULL ELSE COALESCE\(holds\."latestHoldUntil", CURRENT_TIMESTAMP\) END/gu,
      ),
    ).toHaveLength(2);
    expect(sql).toContain(
      `WHERE event."threadId" = thread."id" AND event."eventType" = 'THREAD_ARCHIVED'`,
    );
    expect(sql).toContain(`WHERE thread."status" = 'ARCHIVED';`);
  });

  it('이 migration 전에 탈퇴한 회원의 기본 정보와 닫은 안내 행을 지운다', () => {
    const sql = readRetentionLifecycleMigration();

    for (const [table, alias] of [
      ['UserProfileBasics', 'basics'],
      ['UserDismissedNotice', 'notice'],
    ] as const) {
      expect(sql).toContain(
        `DELETE FROM "${table}" AS ${alias} USING "UserAccount" AS account WHERE ${alias}."userId" = account."id" AND account."deletedAt" IS NOT NULL;`,
      );
    }
  });

  it('검토 job table과 폐기 열을 지우고 뒤 작업이 쓸 열·enum 값을 더한다', () => {
    const sql = readRetentionLifecycleMigration();

    expect(sql).toContain('DROP TABLE "RetentionReviewJob";');
    expect(sql).toContain('DROP TYPE "RetentionReviewJobTarget";');
    expect(sql).toContain(
      'ALTER TABLE "RetainedVaultObject" DROP COLUMN "disposalReason", DROP COLUMN "disposedAt";',
    );
    expect(sql).toContain(
      'ALTER TABLE "RetentionAccessLog" DROP COLUMN "logRetentionDisposalReason", DROP COLUMN "logRetentionDisposedAt";',
    );
    expect(sql).toContain(
      `ALTER TYPE "RetainedVaultObjectTarget" ADD VALUE 'CHAT_MESSAGE_SEGMENT';`,
    );
    expect(sql).toContain(`ALTER TYPE "RetainedVaultSubjectRole" ADD VALUE 'THREAD';`);
    // Values added in this migration are not used in it (PostgreSQL rejects that before commit).
    expect(sql.match(/'CHAT_MESSAGE_SEGMENT'/gu)).toHaveLength(1);
    expect(sql.match(/'THREAD'/gu)).toHaveLength(1);
    expect(sql).toContain('ALTER TABLE "ReportCase" ADD COLUMN "closedAt" TIMESTAMPTZ(3);');
    expect(sql).toContain(
      'ALTER TABLE "ConversationThread" ADD COLUMN "archivedAt" TIMESTAMPTZ(3), ADD COLUMN "bodiesRetainedAt" TIMESTAMPTZ(3);',
    );
    expect(sql).toContain(
      'ALTER TABLE "Season" ADD COLUMN "matchHistoryMaterializedAt" TIMESTAMPTZ(3);',
    );
    expect(sql).toContain('DROP INDEX "ConversationMessage_retainedVaultObjectId_key";');
  });

  it('파기 조회의 기준 열과 시즌 참여 cascade가 따라가는 FK에 일반 index를 만든다', () => {
    const sql = readRetentionLifecycleMigration();

    for (const index of [
      '"UserAccount"("deletedAt", "id")',
      '"UserNotification"("createdAt", "id")',
      '"SupportTicket"("closedAt", "id")',
      '"UserBlock"("unblockedAt", "id")',
      '"MatchRequest"("createdAt", "id")',
      '"ActiveMatch"("createdAt", "id")',
      '"SeasonMatchHistoryEntry"("createdAt", "id")',
      '"ReportCase"("createdAt", "id")',
      '"AuthMailOutboxEvent"("completedAt", "id")',
      '"ConversationThread"("archivedAt", "id")',
      '"NotificationCampaign"("createdAt", "id")',
      '"OperatorAlert"("createdAt", "id")',
      '"UserBookmark"("seasonId", "id")',
      '"RetainedIdentity"("disposeAfter", "id")',
      '"RetainedVaultObject"("disposeAfter", "id")',
      '"RetentionAccessLog"("logRetentionHoldUntil", "id")',
      '"MatchRequest"("requesterParticipantId")',
      '"MatchRequest"("receiverParticipantId")',
      '"SeasonMatchHistoryEntry"("counterpartParticipantId")',
      '"ConversationThread"("openedByParticipantId")',
    ]) {
      expect(sql).toMatch(new RegExp(`CREATE INDEX "\\w+" ON ${escapeRegExp(index)};`, 'u'));
    }
    expect(sql).not.toMatch(/CREATE INDEX[^;]+ WHERE /u);
  });
});

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}
