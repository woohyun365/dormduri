import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@repo/database/client';
import { COLLEGE_CATALOG } from '@repo/profile-contract';
import { Client } from 'pg';
import { SeasonOperationsAuditRepository } from '#matching/seasons/operations/season-operations-audit.repository.js';
import { DatabaseHealthCheck } from '#platform/health/checks/database-health.check.js';
import { runPrismaMigrateDeploy } from '#api-test/integration/_support/integration-db.js';
import {
  INTEGRATION_ADMIN_DATABASE_URL_ENV,
  INTEGRATION_LOGIN_USERS,
  quoteIdentifier,
  resolveIntegrationDatabaseRoleMode,
  withDatabaseUser,
} from '#api-test/integration/_support/integration-db-roles.js';
import {
  applyRoleGrants,
  loadRoleGrantInputs,
  readRoleGrantFile,
  ROLE_GRANT_FILES,
  smokeRoleGrants,
} from '#api-test/support/database/role-grant-inputs.js';

const LOGIN_USERS_BY_ROLE = {
  app_runtime: INTEGRATION_LOGIN_USERS.runtime.user,
  retention_worker: INTEGRATION_LOGIN_USERS.retentionWorker.user,
  retention_disclosure: INTEGRATION_LOGIN_USERS.backofficeDisclosure.user,
  backoffice_runtime: INTEGRATION_LOGIN_USERS.backoffice.user,
  backoffice_retention: INTEGRATION_LOGIN_USERS.backofficeRetention.user,
};

const ADMIN_TABLES = [
  'AdminAccount',
  'AdminPasswordCredential',
  'AdminPasskeyCredential',
  'AdminTotpCredential',
  'AdminRecoveryCode',
  'AdminInvitation',
  'AdminPasswordReset',
  'AdminSession',
  'AdminWebAuthnChallenge',
  'AdminRoleAssignment',
  'AdminApprovalRequest',
  'AdminAuditEvent',
];

/**
 * Member tables the backoffice reaches by column only (role-grant-matrix.csv): never whole rows, never a delete. It writes
 * the end time of a session and appends the two records of that action, and writes the academic chances of a member; no
 * other column.
 */
const BACKOFFICE_MEMBER_TABLES = [
  'UserAccount',
  'UserDisplayIdentity',
  'LoginAttempt',
  'AuthSession',
  'AuthSecurityEvent',
  'AccountChangeEvent',
  'UserDisplayIdentityNicknameChangeEvent',
  'UserAcademicIdentityChangeEvent',
  'UserAcademicIdentityChangeAllowance',
  'SeasonParticipant',
  'SeasonParticipantProfileHistory',
  'VerificationCodeRequestLog',
  'VerificationCode',
  'AuthMailOutboxEvent',
];

/**
 * The production order once on a fresh schema (infra/database/README.md, Release order):
 * master bootstrap → dormduri_migrator `migrate deploy` → database defaults and grant
 * table → read-only smoke for every LOGIN user, then real queries as each LOGIN user.
 */
describe.skipIf(resolveIntegrationDatabaseRoleMode() !== 'separated')(
  'DB role grant pipeline integration',
  () => {
    const schemaName = `role_pipeline_${randomUUID().replaceAll('-', '')}`;
    let adminBaseUrl: string;
    let admin: Client;

    function urlFor(login: { user: string; password: string }) {
      const url = new URL(withDatabaseUser(adminBaseUrl, login.user, login.password));
      url.searchParams.set('schema', schemaName);
      return url.toString();
    }

    async function connect(login: { user: string; password: string }) {
      const url = new URL(urlFor(login));
      url.searchParams.delete('schema');
      const client = new Client({
        connectionString: url.toString(),
        options: `-c search_path=${schemaName}`,
      });
      await client.connect();
      return client;
    }

    async function withLogin<T>(
      login: { user: string; password: string },
      work: (client: Client) => Promise<T>,
    ): Promise<T> {
      const client = await connect(login);
      try {
        return await work(client);
      } finally {
        await client.end();
      }
    }

    async function asMigrator<T>(work: (client: Client) => Promise<T>) {
      return withLogin(INTEGRATION_LOGIN_USERS.migrator, work);
    }

    async function applyAsMigrator() {
      await asMigrator(async (client) => {
        await client.query('BEGIN');
        try {
          await client.query(readRoleGrantFile(ROLE_GRANT_FILES.databaseDefaults));
          await applyRoleGrants(client, schemaName);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      });
    }

    async function smokeAsMigrator() {
      return asMigrator((client) =>
        smokeRoleGrants(client, {
          schemaName,
          expectedTableOwner: 'migration_owner',
          loginUsers: LOGIN_USERS_BY_ROLE,
        }),
      );
    }

    function table(name: string) {
      return `${quoteIdentifier(schemaName)}.${quoteIdentifier(name)}`;
    }

    beforeAll(async () => {
      adminBaseUrl = process.env[INTEGRATION_ADMIN_DATABASE_URL_ENV] ?? '';
      expect(adminBaseUrl).not.toBe('');
      admin = new Client({ connectionString: adminBaseUrl });
      await admin.connect();
      await admin.query(`CREATE SCHEMA ${quoteIdentifier(schemaName)}`);
      // Second bootstrap run in this database (the global setup ran the first): it must
      // keep existing roles and only add the schema privilege for migration_owner.
      await admin.query("SELECT set_config('dormduri.bootstrap_schema', $1, false)", [schemaName]);
      await admin.query("SELECT set_config('dormduri.bootstrap_pgaudit', 'off', false)");
      await admin.query(readRoleGrantFile(ROLE_GRANT_FILES.bootstrap));

      runPrismaMigrateDeploy(urlFor(INTEGRATION_LOGIN_USERS.migrator));
      await applyAsMigrator();
    }, 120_000);

    afterAll(async () => {
      if (admin) {
        await admin.query(`DROP SCHEMA IF EXISTS ${quoteIdentifier(schemaName)} CASCADE`);
        await admin.end();
      }
    });

    it('migrator는 migration_owner로 접속해 schema 객체를 소유하고 smoke가 표 전체를 확인한다', async () => {
      const identity = await asMigrator(async (client) => {
        const { rows } = await client.query<{ current_user: string; session_user: string }>(
          'SELECT current_user, session_user',
        );
        return rows[0];
      });
      expect(identity).toEqual({
        current_user: 'migration_owner',
        session_user: INTEGRATION_LOGIN_USERS.migrator.user,
      });

      const summary = await smokeAsMigrator();
      expect(summary).toMatch(
        /^role grant smoke ok: schema \S+, \d+ LOGIN users, \d+ table checks, \d+ column checks$/u,
      );
      // The four service LOGIN users at least; other LOGIN members of one group join the count.
      expect(smokeLoginCount(summary)).toBeGreaterThanOrEqual(4);
    });

    it('grant 적용은 다시 실행해도 같은 결과다', async () => {
      await applyAsMigrator();
      await expect(smokeAsMigrator()).resolves.toContain('role grant smoke ok');
    });

    it('runtime LOGIN user는 RRPD payload·migration 기록(readiness가 세는 두 열 밖)에 닿지 않고 감사 table은 append만 한다', async () => {
      await withLogin(INTEGRATION_LOGIN_USERS.runtime, async (client) => {
        await expect(
          client.query(`SELECT "id" FROM ${table('UserAccount')} LIMIT 1`),
        ).resolves.toBeDefined();
        // /health/ready runs this query on the runtime connection.
        const readiness = readFileSync(
          resolve(process.cwd(), '../../packages/database/prisma/sql/getDatabaseReadiness.sql'),
          'utf8',
        ).replace('"_prisma_migrations"', table('_prisma_migrations'));
        await expect(client.query(readiness)).resolves.toMatchObject({
          rows: [{ incompleteCount: 0 }],
        });
        for (const sql of [
          `SELECT "encryptedPayload" FROM ${table('RetainedVaultObject')} LIMIT 1`,
          `SELECT "encryptedIdentifierPayload" FROM ${table('RetainedIdentity')} LIMIT 1`,
          `SELECT "metadata" FROM ${table('RetentionCase')} LIMIT 1`,
          `SELECT "migration_name" FROM ${table('_prisma_migrations')} LIMIT 1`,
          `SELECT "logs" FROM ${table('_prisma_migrations')} LIMIT 1`,
          `SELECT "checksum" FROM ${table('_prisma_migrations')} LIMIT 1`,
          `SELECT * FROM ${table('_prisma_migrations')} LIMIT 1`,
          `UPDATE ${table('_prisma_migrations')} SET "finished_at" = "finished_at"`,
          `UPDATE ${table('SeasonOperationAuditEvent')} SET "reason" = "reason"`,
          `DELETE FROM ${table('SeasonOperationAuditEvent')}`,
          // Account changes are append-only (D-ADB3).
          `UPDATE ${table('AccountChangeEvent')} SET "reason" = "reason"`,
          `DELETE FROM ${table('AccountChangeEvent')}`,
          `TRUNCATE ${table('UserAccount')}`,
        ]) {
          await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
        }
        await expect(
          client.query(`SELECT "id" FROM ${table('RetentionCase')} LIMIT 1`),
        ).resolves.toBeDefined();
      });
    });

    it('멈춘 migration이 남아 있는 동안만 준비되지 않았다고 답하고, 되돌림으로 표시하거나 다시 적용하면 준비됐다고 답한다', async () => {
      const runtimeUrl = new URL(urlFor(INTEGRATION_LOGIN_USERS.runtime));
      runtimeUrl.searchParams.delete('schema');
      const runtime = new PrismaClient({
        adapter: new PrismaPg(
          {
            connectionString: runtimeUrl.toString(),
            max: 1,
            options: `-c search_path=${schemaName}`,
          },
          { schema: schemaName },
        ),
      });
      const migrationName = '29990101000000_readiness_probe';
      // The rows `migrate deploy` and `migrate resolve --rolled-back` leave (infra/database/README.md, Release order).
      const recordAttempt = (finishedAt: string | null) =>
        admin.query(
          `INSERT INTO ${table('_prisma_migrations')} ("id", "checksum", "migration_name", "finished_at") VALUES ($1, 'probe', $2, $3)`,
          [randomUUID(), migrationName, finishedAt],
        );
      const readiness = async () => {
        const { status, code } = await new DatabaseHealthCheck(runtime as never).check();
        return { status, code };
      };
      const ready = { status: 'up', code: 'DATABASE_UP' };
      const stopped = { status: 'down', code: 'MIGRATION_BASELINE_INCOMPLETE' };
      try {
        expect(await readiness(), 'every migration applied').toEqual(ready);

        await recordAttempt(null);
        expect(await readiness(), 'stopped halfway').toEqual(stopped);

        await admin.query(
          `UPDATE ${table('_prisma_migrations')} SET "rolled_back_at" = now() WHERE "migration_name" = $1`,
          [migrationName],
        );
        expect(await readiness(), 'marked rolled back').toEqual(ready);

        await recordAttempt(null);
        expect(await readiness(), 'stopped again').toEqual(stopped);

        await admin.query(
          `UPDATE ${table('_prisma_migrations')} SET "finished_at" = now() WHERE "migration_name" = $1 AND "rolled_back_at" IS NULL`,
          [migrationName],
        );
        expect(await readiness(), 'applied after the rollback').toEqual(ready);
      } finally {
        await runtime.$disconnect();
        await admin.query(
          `DELETE FROM ${table('_prisma_migrations')} WHERE "migration_name" = $1`,
          [migrationName],
        );
      }
    });

    it('runtime LOGIN user가 production repository로 시즌 운영 감사를 append한다', async () => {
      // No API integration runs this write, so the narrowed SELECT·INSERT class is
      // proven here once with the runtime credential.
      const seasonId = `audit-season-${randomUUID()}`;
      await admin.query(
        `INSERT INTO ${table('CampusMaster')} ("code", "nameKo", "isOperated") VALUES ('DOGYE', 'test', true)`,
      );
      const { rows } = await admin.query<Record<string, unknown>>(
        `INSERT INTO ${table('Season')} ("id", "campusCode", "academicYear", "semester", "name", "preparationStartDate", "matchingStartDate", "seasonEndDate")
         VALUES ($1, 'DOGYE', 2026, 2, 'audit', '2026-08-01', '2026-08-15', '2026-12-31')
         RETURNING "id", "campusCode", "name", "preparationStartDate", "matchingStartDate", "seasonEndDate", "updatedAt", "overrideState", "overrideReason", "overrideStartedAt", "overrideEndsAt"`,
        [seasonId],
      );
      const season = rows[0] as never;
      const runtimeUrl = new URL(urlFor(INTEGRATION_LOGIN_USERS.runtime));
      runtimeUrl.searchParams.delete('schema');
      const runtime = new PrismaClient({
        adapter: new PrismaPg(
          {
            connectionString: runtimeUrl.toString(),
            max: 1,
            options: `-c search_path=${schemaName}`,
          },
          { schema: schemaName },
        ),
      });
      try {
        const appended = await new SeasonOperationsAuditRepository().append({
          client: runtime,
          action: 'UPDATE_SCHEDULE',
          actor: { id: 'operator-1', capabilities: [] } as never,
          seasonId,
          reason: 'role pipeline append',
          previousSeason: season,
          nextSeason: season,
        });
        const stored = await admin.query(
          `SELECT "action" FROM ${table('SeasonOperationAuditEvent')} WHERE "id" = $1`,
          [appended.id],
        );
        expect(stored.rows).toEqual([{ action: 'UPDATE_SCHEDULE' }]);
        await expect(
          runtime.seasonOperationAuditEvent.update({
            where: { id: appended.id },
            data: { reason: 'rewritten' },
          }),
        ).rejects.toThrow(/permission denied|denied access/iu);
      } finally {
        await runtime.$disconnect();
        // The audit FK is Restrict (#868), so the fixture removes the audit row before its season.
        await admin.query(
          `DELETE FROM ${table('SeasonOperationAuditEvent')} WHERE "seasonId" = $1`,
          [seasonId],
        );
        await admin.query(`DELETE FROM ${table('Season')} WHERE "id" = $1`, [seasonId]);
        await admin.query(`DELETE FROM ${table('CampusMaster')} WHERE "code" = 'DOGYE'`);
      }
    });

    it('worker LOGIN user는 RRPD 경계를 자기 credential로 가진다', async () => {
      await withLogin(INTEGRATION_LOGIN_USERS.retentionWorker, async (client) => {
        await expect(
          client.query(`SELECT "encryptedPayload" FROM ${table('RetainedVaultObject')} LIMIT 1`),
        ).resolves.toBeDefined();
        await expect(
          client.query(`SELECT "payload" FROM ${table('ChatRealtimeOutboxEvent')} LIMIT 1`),
        ).rejects.toThrow(/permission denied/u);
        // Account deletion reads open reports and appeals by their meta columns only
        // (data-retention.md DR-R7); report detail and ticket subject stay closed.
        await expect(
          client.query(`SELECT "id", "targetUserId", "status" FROM ${table('ReportCase')} LIMIT 1`),
        ).resolves.toBeDefined();
        await expect(
          client.query(
            `SELECT "id", "requesterUserId", "category", "status" FROM ${table('SupportTicket')} LIMIT 1`,
          ),
        ).resolves.toBeDefined();
        await expect(
          client.query(`SELECT "detail" FROM ${table('ReportCase')} LIMIT 1`),
        ).rejects.toThrow(/permission denied/u);
        await expect(
          client.query(`SELECT "subject" FROM ${table('SupportTicket')} LIMIT 1`),
        ).rejects.toThrow(/permission denied/u);
        // Account deletion ends the member's queued legal revision notice mails by their member, kind and
        // status columns and clears the envelope without reading it (data-retention.md).
        await expect(
          client.query(
            `SELECT "targetUserId", "mailKind", "status" FROM ${table('AuthMailOutboxEvent')} LIMIT 1`,
          ),
        ).resolves.toBeDefined();
        await expect(
          client.query(`SELECT "payloadCiphertext" FROM ${table('AuthMailOutboxEvent')} LIMIT 1`),
        ).rejects.toThrow(/permission denied/u);
        // The denied read infra/database/smoke-role-grants.sh probes for this login.
        await expect(
          client.query(`SELECT 1 FROM ${table('NotificationOutboxEvent')} LIMIT 0`),
        ).rejects.toThrow(/permission denied/u);
      });
    });

    it('runtime LOGIN user는 보안·신고·차단·상태 전이 기록을 더하고 읽기만 한다', async () => {
      await withLogin(INTEGRATION_LOGIN_USERS.runtime, async (client) => {
        for (const name of [
          'AuthSecurityEvent',
          'ReportCaseEvent',
          'UserBlockEvent',
          'UserDisplayIdentityNicknameChangeEvent',
          'UserAcademicIdentityChangeEvent',
          'SeasonParticipantLifecycleEvent',
          'ActiveMatchLifecycleEvent',
          'ConversationThreadLifecycleEvent',
        ]) {
          await expect(
            client.query(`SELECT "id" FROM ${table(name)} LIMIT 1`),
            name,
          ).resolves.toBeDefined();
          for (const sql of [
            `UPDATE ${table(name)} SET "id" = "id"`,
            `DELETE FROM ${table(name)}`,
          ]) {
            await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
          }
        }
        await expect(
          client.query(`SELECT "task" FROM ${table('DataDisposalRecord')} LIMIT 1`),
        ).rejects.toThrow(/permission denied/u);
      });
    });

    it('worker LOGIN user는 파기를 시작하는 table만 지우고 딸린 행은 cascade로 함께 지워지며 본문 열은 읽지 못한다', async () => {
      const userId = randomUUID();
      const notificationId = `notification-${randomUUID()}`;
      const noticeId = `notice-${randomUUID()}`;
      await admin.query(
        `INSERT INTO ${table('UserAccount')} ("id", "email", "emailNormalized") VALUES ($1, $2, $2)`,
        [userId, `${userId}@example.test`],
      );
      await admin.query(
        `INSERT INTO ${table('UserProfileBasics')} ("userId", "gender", "campus") VALUES ($1, 'F', 'CHUNCHEON')`,
        [userId],
      );
      await admin.query(
        `INSERT INTO ${table('UserDismissedNotice')} ("userId", "noticeKey") VALUES ($1, 'first-guide')`,
        [userId],
      );
      await admin.query(
        `INSERT INTO ${table('GlobalNotice')} ("id", "title", "summary", "body", "updatedAt") VALUES ($1, '제목', '요약', '본문', CURRENT_TIMESTAMP)`,
        [noticeId],
      );
      await admin.query(
        `INSERT INTO ${table('NoticeDismissal')} ("userId", "noticeId") VALUES ($1, $2)`,
        [userId, noticeId],
      );
      await admin.query(
        `INSERT INTO ${table('AccountChangeEvent')} ("id", "userId", "type", "actorType") VALUES ($1, $2, 'ACCOUNT_CREATED', 'USER')`,
        [randomUUID(), userId],
      );
      await admin.query(
        `INSERT INTO ${table('UserNotification')} ("id", "recipientUserId", "kind", "actorType", "sourceEventKey", "targetType", "targetId", "payload")
         VALUES ($1, $2, 'REPORT_RECEIVED', 'SYSTEM', 'report:report-1:received', 'REPORT', 'report-1', '{}'::jsonb)`,
        [notificationId, userId],
      );
      await admin.query(
        `INSERT INTO ${table('NotificationOutboxEvent')} ("id", "notificationId") VALUES ($1, $2)`,
        [`outbox-${randomUUID()}`, notificationId],
      );
      const remaining = async () => {
        const { rows } = await admin.query<{ name: string; count: number }>(
          `SELECT 'UserNotification' AS name, count(*)::int AS count FROM ${table('UserNotification')} WHERE "recipientUserId" = $1
           UNION ALL SELECT 'NotificationOutboxEvent', count(*)::int FROM ${table('NotificationOutboxEvent')} WHERE "notificationId" = $2
           UNION ALL SELECT 'UserProfileBasics', count(*)::int FROM ${table('UserProfileBasics')} WHERE "userId" = $1
           UNION ALL SELECT 'UserDismissedNotice', count(*)::int FROM ${table('UserDismissedNotice')} WHERE "userId" = $1
           UNION ALL SELECT 'NoticeDismissal', count(*)::int FROM ${table('NoticeDismissal')} WHERE "userId" = $1
           UNION ALL SELECT 'AccountChangeEvent', count(*)::int FROM ${table('AccountChangeEvent')} WHERE "userId" = $1
           UNION ALL SELECT 'UserAccount', count(*)::int FROM ${table('UserAccount')} WHERE "id" = $1`,
          [userId, notificationId],
        );
        return Object.fromEntries(rows.map((row) => [row.name, row.count]));
      };

      await withLogin(INTEGRATION_LOGIN_USERS.retentionWorker, async (client) => {
        for (const sql of [
          `SELECT "payload" FROM ${table('UserNotification')} LIMIT 1`,
          `SELECT "note" FROM ${table('UserBlock')} LIMIT 1`,
          `SELECT "note" FROM ${table('MatchRequest')} LIMIT 1`,
          `SELECT "detail" FROM ${table('ReportCase')} LIMIT 1`,
          `SELECT "previousSnapshot" FROM ${table('SeasonOperationAuditEvent')} LIMIT 1`,
          `SELECT 1 FROM ${table('SupportTicketMessage')} LIMIT 1`,
          `DELETE FROM ${table('NotificationOutboxEvent')}`,
          `DELETE FROM ${table('AccountChangeEvent')}`,
          `DELETE FROM ${table('LegalAcceptanceRecord')}`,
        ]) {
          await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
        }

        // The child rows have no worker grant; the cascade runs with the table owner's rights (I3).
        await client.query(`DELETE FROM ${table('UserNotification')} WHERE "id" = $1`, [
          notificationId,
        ]);
        await client.query(`DELETE FROM ${table('UserDismissedNotice')} WHERE "userId" = $1`, [
          userId,
        ]);
        await client.query(`DELETE FROM ${table('NoticeDismissal')} WHERE "userId" = $1`, [userId]);
        await client.query(`DELETE FROM ${table('UserProfileBasics')} WHERE "userId" = $1`, [
          userId,
        ]);
        await client.query(`DELETE FROM ${table('UserAccount')} WHERE "id" = $1`, [userId]);

        await client.query(
          `INSERT INTO ${table('DataDisposalRecord')} ("task", "disposalDate", "deletedCount", "batchCount", "lastRunAt")
           VALUES ('role-pipeline-check', CURRENT_DATE, 1, 1, CURRENT_TIMESTAMP)
           ON CONFLICT ("task", "disposalDate") DO UPDATE
           SET "deletedCount" = ${table('DataDisposalRecord')}."deletedCount" + EXCLUDED."deletedCount",
               "updatedAt" = CURRENT_TIMESTAMP`,
        );
        await client.query(
          `DELETE FROM ${table('DataDisposalRecord')} WHERE "task" = 'role-pipeline-check'`,
        );
      });

      expect(await remaining()).toEqual({
        UserNotification: 0,
        NotificationOutboxEvent: 0,
        UserProfileBasics: 0,
        UserDismissedNotice: 0,
        NoticeDismissal: 0,
        AccountChangeEvent: 0,
        UserAccount: 0,
      });

      await admin.query('SET ROLE app_readonly');
      try {
        await expect(
          admin.query(
            `SELECT "task", "disposalDate", "deletedCount" FROM ${table('DataDisposalRecord')} LIMIT 1`,
          ),
        ).resolves.toBeDefined();
      } finally {
        await admin.query('RESET ROLE');
      }
    });

    it('사용자 API LOGIN user 둘은 관리자 table에 닿지 않는다', async () => {
      for (const login of [
        INTEGRATION_LOGIN_USERS.runtime,
        INTEGRATION_LOGIN_USERS.retentionWorker,
      ]) {
        await withLogin(login, async (client) => {
          for (const name of ADMIN_TABLES) {
            await expect(
              client.query(`SELECT 1 FROM ${table(name)} LIMIT 1`),
              `${login.user} ${name}`,
            ).rejects.toThrow(/permission denied/u);
          }
          await expect(
            client.query(`DELETE FROM ${table('AdminAuditEvent')}`),
            login.user,
          ).rejects.toThrow(/permission denied/u);
        });
      }
    });

    it('backoffice LOGIN user는 관리자 table만 쓰고 감사는 append만 하며 회원 table은 정한 열만 읽고 쓴다', async () => {
      const accountId = randomUUID();
      const auditId = randomUUID();
      try {
        await withLogin(INTEGRATION_LOGIN_USERS.backoffice, async (client) => {
          await client.query(
            `INSERT INTO ${table('AdminAccount')} ("id", "email", "displayName") VALUES ($1, $2, 'operator')`,
            [accountId, `${accountId}@backoffice.invalid`],
          );
          await client.query(
            `INSERT INTO ${table('AdminPasswordCredential')} ("accountId", "passwordHash") VALUES ($1, 'argon2id-hash')`,
            [accountId],
          );
          await client.query(
            `INSERT INTO ${table('AdminAuditEvent')} ("id", "actorType", "actorAccountId", "action", "result") VALUES ($1, 'ADMIN', $2, 'LOGIN', 'SUCCEEDED')`,
            [auditId, accountId],
          );
          // Deactivation: status change and immediate credential removal (operator-access.md OA-R6).
          await client.query(
            `UPDATE ${table('AdminAccount')} SET "status" = 'DEACTIVATED', "deactivatedAt" = now(), "updatedAt" = now() WHERE "id" = $1`,
            [accountId],
          );
          await expect(
            client.query(`DELETE FROM ${table('AdminPasswordCredential')} WHERE "accountId" = $1`, [
              accountId,
            ]),
          ).resolves.toMatchObject({ rowCount: 1 });
          for (const sql of [
            // The audit time is the database clock only: occurredAt has no INSERT privilege.
            `INSERT INTO ${table('AdminAuditEvent')} ("id", "occurredAt", "actorType", "actorAccountId", "action", "result") VALUES ('${randomUUID()}', now() - interval '4 years', 'ADMIN', '${accountId}', 'LOGIN', 'SUCCEEDED')`,
            `UPDATE ${table('AdminAuditEvent')} SET "reason" = "reason"`,
            `DELETE FROM ${table('AdminAuditEvent')}`,
            `UPDATE ${table('AdminAccount')} SET "email" = "email"`,
            `UPDATE ${table('AdminAccount')} SET "anonymizedAt" = now()`,
            `DELETE FROM ${table('AdminSession')}`,
            `DELETE FROM ${table('AdminRoleAssignment')}`,
            `SELECT 1 FROM ${table('UserPasswordCredential')} LIMIT 1`,
            `UPDATE ${table('UserAccount')} SET "email" = "email"`,
            `UPDATE ${table('UserAccount')} SET "deletedAt" = "deletedAt"`,
            `UPDATE ${table('AuthSession')} SET "expiresAt" = now()`,
            `UPDATE ${table('AuthSession')} SET "userId" = "userId"`,
            `INSERT INTO ${table('AuthSession')} ("id", "userId", "expiresAt") VALUES ('s', 'u', now())`,
            `INSERT INTO ${table('AuthSecurityEvent')} ("id", "type", "emailHash") VALUES ('e', 'LOGIN_SUCCESS', 'h')`,
            `UPDATE ${table('AuthSecurityEvent')} SET "severity" = "severity"`,
            `INSERT INTO ${table('AccountChangeEvent')} ("id", "userId", "type", "actorType", "reason") VALUES ('c', 'u', 'PASSWORD_CHANGED', 'USER', 'r')`,
            `UPDATE ${table('AccountChangeEvent')} SET "type" = "type"`,
            `UPDATE ${table('UserAcademicIdentityChangeAllowance')} SET "academicYear" = "academicYear"`,
            `UPDATE ${table('SeasonParticipant')} SET "seasonId" = "seasonId"`,
            `UPDATE ${table('SeasonParticipantProfileHistory')} SET "source" = "source"`,
            ...BACKOFFICE_MEMBER_TABLES.flatMap((name) => [
              `SELECT * FROM ${table(name)} LIMIT 1`,
              `DELETE FROM ${table(name)}`,
            ]),
            `SELECT "encryptedPayload" FROM ${table('RetainedVaultObject')} LIMIT 1`,
            `SELECT 1 FROM ${table('SeasonOperationAuditEvent')} LIMIT 1`,
          ]) {
            await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
          }
        });
      } finally {
        await admin.query(`DELETE FROM ${table('AdminAuditEvent')} WHERE "id" = $1`, [auditId]);
        await admin.query(
          `DELETE FROM ${table('AdminPasswordCredential')} WHERE "accountId" = $1`,
          [accountId],
        );
        await admin.query(`DELETE FROM ${table('AdminAccount')} WHERE "id" = $1`, [accountId]);
      }
    });

    it('금칙어 사전은 backoffice만 더하고 적용 방식만 고치며, 닉네임 검토 행은 사용자 API가 읽지 못하고 worker가 회원으로 찾아 지운다', async () => {
      const userId = randomUUID();
      const termId = randomUUID();
      const itemId = randomUUID();
      await admin.query(
        `INSERT INTO ${table('UserAccount')} ("id", "email", "emailNormalized") VALUES ($1, $2, $2)`,
        [userId, `${userId}@example.test`],
      );
      const denied = async (client: Client, statements: readonly string[]) => {
        for (const sql of statements) {
          await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
        }
      };
      try {
        await withLogin(INTEGRATION_LOGIN_USERS.backoffice, async (client) => {
          await client.query(
            `INSERT INTO ${table('ModerationTerm')} ("id", "term", "normalizedTerm", "category", "matchMode", "surface") VALUES ($1, $2, $2, 'BLOCKED_TEXT', 'EXACT', 'ALL')`,
            [termId, `term-${termId}`],
          );
          await client.query(
            `UPDATE ${table('ModerationTerm')} SET "matchMode" = 'INCLUDES', "surface" = 'NICKNAME', "isActive" = false, "updatedAt" = now() WHERE "id" = $1`,
            [termId],
          );
          await client.query(
            `INSERT INTO ${table('NicknameReviewItem')} ("id", "userId", "detectedAt") VALUES ($1, $2, now())`,
            [itemId, userId],
          );
          await client.query(
            `UPDATE ${table('NicknameReviewItem')} SET "status" = 'DISMISSED', "closedAt" = now(), "operatorAuditEventId" = 'audit-1', "dismissedIdentityUpdatedAt" = now(), "dismissedTermIds" = ARRAY['term-1'], "updatedAt" = now() WHERE "id" = $1`,
            [itemId],
          );
          await expect(
            client.query(
              `SELECT "userId", "updatedAt" FROM ${table('UserDisplayIdentity')} LIMIT 1`,
            ),
          ).resolves.toBeDefined();
          await denied(client, [
            `UPDATE ${table('ModerationTerm')} SET "term" = "term"`,
            `UPDATE ${table('ModerationTerm')} SET "category" = "category"`,
            `UPDATE ${table('ModerationTerm')} SET "source" = 'OPERATIONS'`,
            `DELETE FROM ${table('ModerationTerm')}`,
            `UPDATE ${table('NicknameReviewItem')} SET "userId" = "userId"`,
            `UPDATE ${table('NicknameReviewItem')} SET "detectedAt" = "detectedAt"`,
            `DELETE FROM ${table('NicknameReviewItem')}`,
            `SELECT "nicknameChangedAt" FROM ${table('UserDisplayIdentity')} LIMIT 1`,
          ]);
        });
        await withLogin(INTEGRATION_LOGIN_USERS.runtime, async (client) => {
          await expect(
            client.query(`SELECT "normalizedTerm" FROM ${table('ModerationTerm')} LIMIT 1`),
          ).resolves.toBeDefined();
          await denied(client, [
            `INSERT INTO ${table('ModerationTerm')} ("id", "term", "normalizedTerm", "category", "matchMode", "surface") VALUES ('${randomUUID()}', 'a', 'a', 'BLOCKED_TEXT', 'EXACT', 'ALL')`,
            `UPDATE ${table('ModerationTerm')} SET "isActive" = false`,
            `DELETE FROM ${table('ModerationTerm')}`,
            `SELECT 1 FROM ${table('NicknameReviewItem')} LIMIT 1`,
            `DELETE FROM ${table('NicknameReviewItem')}`,
          ]);
        });
        await withLogin(INTEGRATION_LOGIN_USERS.retentionWorker, async (client) => {
          await denied(client, [
            `SELECT "status" FROM ${table('NicknameReviewItem')} LIMIT 1`,
            `UPDATE ${table('NicknameReviewItem')} SET "status" = "status"`,
          ]);
          await expect(
            client.query(`DELETE FROM ${table('NicknameReviewItem')} WHERE "userId" = $1`, [
              userId,
            ]),
          ).resolves.toMatchObject({ rowCount: 1 });
        });
      } finally {
        await admin.query(`DELETE FROM ${table('ModerationTerm')} WHERE "id" = $1`, [termId]);
        await admin.query(`DELETE FROM ${table('UserAccount')} WHERE "id" = $1`, [userId]);
      }
    });

    it('닉네임 검토 행은 회원마다 열린 행 하나이고 상태마다 정한 열만 채운다', async () => {
      const userId = randomUUID();
      await admin.query(
        `INSERT INTO ${table('UserAccount')} ("id", "email", "emailNormalized") VALUES ($1, $2, $2)`,
        [userId, `${userId}@example.test`],
      );
      const insert = (row: {
        status: 'OPEN' | 'DISMISSED' | 'ENFORCED' | 'CLEARED';
        closed?: boolean;
        audited?: boolean;
        identity?: boolean;
        termIds?: readonly string[];
      }) =>
        admin.query(
          `INSERT INTO ${table('NicknameReviewItem')} ("id", "userId", "status", "detectedAt", "closedAt", "operatorAuditEventId", "dismissedIdentityUpdatedAt", "dismissedTermIds")
           VALUES ($1, $2, $3::text::${table('NicknameReviewStatus')}, now(), CASE WHEN $4 THEN now() END, CASE WHEN $5 THEN 'audit-1' END, CASE WHEN $6 THEN now() END, $7)`,
          [
            randomUUID(),
            userId,
            row.status,
            row.closed ?? false,
            row.audited ?? false,
            row.identity ?? false,
            row.termIds ?? [],
          ],
        );
      try {
        const DISMISSED = { closed: true, audited: true, identity: true, termIds: ['term-1'] };
        await insert({ status: 'OPEN' });
        await insert({ status: 'CLEARED', closed: true });
        await insert({ status: 'ENFORCED', closed: true, audited: true });
        await insert({ status: 'DISMISSED', ...DISMISSED });
        await insert({ status: 'DISMISSED', ...DISMISSED });

        await expect(insert({ status: 'OPEN' })).rejects.toThrow(
          /NicknameReviewItem_userId_open_key/u,
        );
        for (const row of [
          { status: 'OPEN', closed: true },
          { status: 'OPEN', audited: true },
          { status: 'OPEN', termIds: ['term-1'] },
          { status: 'CLEARED' },
          { status: 'CLEARED', closed: true, audited: true },
          { status: 'CLEARED', closed: true, identity: true },
          { status: 'ENFORCED', closed: true },
          { status: 'ENFORCED', closed: true, audited: true, termIds: ['term-1'] },
          { status: 'DISMISSED', ...DISMISSED, closed: false },
          { status: 'DISMISSED', ...DISMISSED, audited: false },
          { status: 'DISMISSED', ...DISMISSED, identity: false },
        ] as const) {
          await expect(insert(row), JSON.stringify(row)).rejects.toThrow(
            /NicknameReviewItem_status_check/u,
          );
        }
      } finally {
        await admin.query(`DELETE FROM ${table('UserAccount')} WHERE "id" = $1`, [userId]);
      }
    });

    it('backoffice_retention LOGIN user는 정리 조건 열을 읽고 폐기·익명화·정리만 한다', async () => {
      const accountId = randomUUID();
      const oldAuditId = randomUUID();
      const sessionId = randomUUID();
      await admin.query(
        `INSERT INTO ${table('AdminAccount')} ("id", "email", "displayName", "status", "deactivatedAt") VALUES ($1, $2, 'former operator', 'DEACTIVATED', now() - interval '4 years')`,
        [accountId, `${accountId}@backoffice.invalid`],
      );
      await admin.query(
        `INSERT INTO ${table('AdminAuditEvent')} ("id", "occurredAt", "actorType", "actorAccountId", "action", "result") VALUES ($1, now() - interval '3 years 1 day', 'ADMIN', $2, 'LOGOUT', 'SUCCEEDED')`,
        [oldAuditId, accountId],
      );
      await admin.query(
        `INSERT INTO ${table('AdminSession')} ("id", "accountId", "tokenHash", "scope", "lastActivityAt", "absoluteExpiresAt", "revokedAt", "revocationReason") VALUES ($1, $2, $3, 'FULL', now() - interval '8 days', now() - interval '8 days', now() - interval '8 days', 'LOGOUT')`,
        [sessionId, accountId, `token-hash-${sessionId}`],
      );
      try {
        await withLogin(INTEGRATION_LOGIN_USERS.backofficeRetention, async (client) => {
          await expect(
            client.query(
              `DELETE FROM ${table('AdminAuditEvent')} WHERE "id" = $1 AND "occurredAt" < now() - interval '3 years'`,
              [oldAuditId],
            ),
          ).resolves.toMatchObject({ rowCount: 1 });
          await expect(
            client.query(
              `UPDATE ${table('AdminAccount')} SET "email" = $2, "displayName" = 'anonymized', "anonymizedAt" = now(), "updatedAt" = now()
               WHERE "id" = $1 AND "status" = 'DEACTIVATED' AND "anonymizedAt" IS NULL`,
              [accountId, `anonymized-${accountId}@backoffice.invalid`],
            ),
          ).resolves.toMatchObject({ rowCount: 1 });
          await expect(
            client.query(
              `DELETE FROM ${table('AdminSession')} WHERE "id" = $1 AND "revokedAt" < now() - interval '7 days'`,
              [sessionId],
            ),
          ).resolves.toMatchObject({ rowCount: 1 });
          for (const sql of [
            `INSERT INTO ${table('AdminAuditEvent')} ("id", "actorType", "action", "result") VALUES ('${randomUUID()}', 'SYSTEM', 'LOGIN', 'SUCCEEDED')`,
            `UPDATE ${table('AdminAuditEvent')} SET "occurredAt" = "occurredAt"`,
            `SELECT "reason" FROM ${table('AdminAuditEvent')} LIMIT 1`,
            `SELECT * FROM ${table('AdminAccount')} LIMIT 1`,
            `UPDATE ${table('AdminAccount')} SET "status" = 'ACTIVE'`,
            `DELETE FROM ${table('AdminAccount')}`,
            `DELETE FROM ${table('AdminPasswordCredential')}`,
            `SELECT "tokenHash" FROM ${table('AdminSession')} LIMIT 1`,
            `SELECT 1 FROM ${table('UserAccount')} LIMIT 1`,
            `SELECT "encryptedPayload" FROM ${table('RetainedVaultObject')} LIMIT 1`,
          ]) {
            await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
          }
        });
        const { rows } = await admin.query<{ email: string; anonymizedAt: Date | null }>(
          `SELECT "email", "anonymizedAt" FROM ${table('AdminAccount')} WHERE "id" = $1`,
          [accountId],
        );
        expect(rows[0]?.email).toBe(`anonymized-${accountId}@backoffice.invalid`);
        expect(rows[0]?.anonymizedAt).not.toBeNull();
      } finally {
        await admin.query(`DELETE FROM ${table('AdminSession')} WHERE "id" = $1`, [sessionId]);
        await admin.query(`DELETE FROM ${table('AdminAuditEvent')} WHERE "id" = $1`, [oldAuditId]);
        await admin.query(`DELETE FROM ${table('AdminAccount')} WHERE "id" = $1`, [accountId]);
      }
    });

    it('감사 행이 가리키는 시즌·관리자 계정·승인 요청은 지워지지도 id가 바뀌지도 않는다(#868, db.integrity.audit-tables)', async () => {
      const seasonId = `audit-fk-season-${randomUUID()}`;
      const seasonAuditId = `audit-fk-${randomUUID()}`;
      const accountId = randomUUID();
      const requestId = randomUUID();
      const adminAuditId = randomUUID();
      // Pointed to only by its own audit row, so the audit actor FK alone decides the delete.
      const auditOnlyAccountId = randomUUID();
      const auditOnlyAuditId = randomUUID();
      await admin.query(
        `INSERT INTO ${table('CampusMaster')} ("code", "nameKo", "isOperated") VALUES ('SAMCHEOK', 'test', true)`,
      );
      await admin.query(
        `INSERT INTO ${table('Season')} ("id", "campusCode", "academicYear", "semester", "name", "preparationStartDate", "matchingStartDate", "seasonEndDate")
         VALUES ($1, 'SAMCHEOK', 2026, 2, 'audit fk', '2026-08-01', '2026-08-15', '2026-12-31')`,
        [seasonId],
      );
      await admin.query(
        `INSERT INTO ${table('SeasonOperationAuditEvent')} ("id", "seasonId", "campusCode", "action", "previousSnapshot", "nextSnapshot")
         VALUES ($1, $2, 'SAMCHEOK', 'UPDATE_SCHEDULE', '{}', '{}')`,
        [seasonAuditId, seasonId],
      );
      await admin.query(
        `INSERT INTO ${table('AdminAccount')} ("id", "email", "displayName") VALUES ($1, $2, 'owner')`,
        [accountId, `${accountId}@backoffice.invalid`],
      );
      await admin.query(
        `INSERT INTO ${table('AdminApprovalRequest')} ("id", "kind", "contentDigest", "targetAccountId", "targetRole", "requestedByAccountId", "expiresAt")
         VALUES ($1, 'ROLE_GRANT', 'digest', $2, 'AUDITOR', $2, now() + interval '1 day')`,
        [requestId, accountId],
      );
      await admin.query(
        `INSERT INTO ${table('AdminAuditEvent')} ("id", "actorType", "actorAccountId", "action", "approvalRequestId", "result")
         VALUES ($1, 'ADMIN', $2, 'ACCESS_REQUEST_CREATE', $3, 'SUCCEEDED')`,
        [adminAuditId, accountId, requestId],
      );
      await admin.query(
        `INSERT INTO ${table('AdminAccount')} ("id", "email", "displayName") VALUES ($1, $2, 'operator')`,
        [auditOnlyAccountId, `${auditOnlyAccountId}@backoffice.invalid`],
      );
      await admin.query(
        `INSERT INTO ${table('AdminAuditEvent')} ("id", "actorType", "actorAccountId", "action", "result")
         VALUES ($1, 'ADMIN', $2, 'LOGIN', 'SUCCEEDED')`,
        [auditOnlyAuditId, auditOnlyAccountId],
      );
      // PostgreSQL names the rule and the constraint: each case must fail on its audit FK.
      const restrictedBy = (constraint: string) =>
        new RegExp(`violates RESTRICT setting of foreign key constraint "${constraint}"`, 'u');
      try {
        // The user API runtime holds DELETE and UPDATE on Season.
        await withLogin(INTEGRATION_LOGIN_USERS.runtime, async (client) => {
          await expect(
            client.query(`DELETE FROM ${table('Season')} WHERE "id" = $1`, [seasonId]),
          ).rejects.toThrow(restrictedBy('SeasonOperationAuditEvent_seasonId_fkey'));
          await expect(
            client.query(`UPDATE ${table('Season')} SET "id" = $2 WHERE "id" = $1`, [
              seasonId,
              `${seasonId}-renamed`,
            ]),
          ).rejects.toThrow(restrictedBy('SeasonOperationAuditEvent_seasonId_fkey'));
        });
        // The cleanup job holds DELETE on approval requests; an audit row still points here.
        await withLogin(INTEGRATION_LOGIN_USERS.backofficeRetention, async (client) => {
          await expect(
            client.query(`DELETE FROM ${table('AdminApprovalRequest')} WHERE "id" = $1`, [
              requestId,
            ]),
          ).rejects.toThrow(restrictedBy('AdminAuditEvent_approvalRequestId_fkey'));
        });
        // No role deletes accounts, so the owner connection shows the FK rule itself.
        await expect(
          admin.query(`DELETE FROM ${table('AdminAccount')} WHERE "id" = $1`, [auditOnlyAccountId]),
        ).rejects.toThrow(restrictedBy('AdminAuditEvent_actorAccountId_fkey'));
        await expect(
          admin.query(`UPDATE ${table('AdminAccount')} SET "id" = $2 WHERE "id" = $1`, [
            auditOnlyAccountId,
            randomUUID(),
          ]),
        ).rejects.toThrow(restrictedBy('AdminAuditEvent_actorAccountId_fkey'));
        const remaining = await admin.query<{ id: string; seasonId: string }>(
          `SELECT "id", "seasonId" FROM ${table('SeasonOperationAuditEvent')} WHERE "id" = $1`,
          [seasonAuditId],
        );
        expect(remaining.rows).toEqual([{ id: seasonAuditId, seasonId }]);
      } finally {
        await admin.query(`DELETE FROM ${table('AdminAuditEvent')} WHERE "id" IN ($1, $2)`, [
          adminAuditId,
          auditOnlyAuditId,
        ]);
        await admin.query(`DELETE FROM ${table('AdminApprovalRequest')} WHERE "id" = $1`, [
          requestId,
        ]);
        await admin.query(`DELETE FROM ${table('AdminAccount')} WHERE "id" IN ($1, $2)`, [
          accountId,
          auditOnlyAccountId,
        ]);
        await admin.query(`DELETE FROM ${table('SeasonOperationAuditEvent')} WHERE "id" = $1`, [
          seasonAuditId,
        ]);
        await admin.query(`DELETE FROM ${table('Season')} WHERE "id" = $1`, [seasonId]);
        await admin.query(`DELETE FROM ${table('CampusMaster')} WHERE "code" = 'SAMCHEOK'`);
      }
    });

    it('관리자 table은 같은 계정·역할의 활성 부여를 하나로 두고 정리 조건의 상태·시각 짝을 DB가 막는다', async () => {
      const accountId = randomUUID();
      const requestId = randomUUID();
      const firstAssignmentId = randomUUID();
      const secondAssignmentId = randomUUID();
      const nextAssignmentId = randomUUID();
      const uniqueBy = (name: string) =>
        new RegExp(`duplicate key value violates unique constraint "${name}"`, 'u');
      const checkedBy = (name: string) => new RegExp(`violates check constraint "${name}"`, 'u');
      try {
        await withLogin(INTEGRATION_LOGIN_USERS.backoffice, async (client) => {
          await client.query(
            `INSERT INTO ${table('AdminAccount')} ("id", "email", "displayName") VALUES ($1, $2, 'operator')`,
            [accountId, `${accountId}@backoffice.invalid`],
          );
          await client.query(
            `INSERT INTO ${table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, 'AUDITOR')`,
            [firstAssignmentId, accountId],
          );
          await expect(
            client.query(
              `INSERT INTO ${table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, 'AUDITOR')`,
              [secondAssignmentId, accountId],
            ),
          ).rejects.toThrow(uniqueBy('AdminRoleAssignment_accountId_role_active_key'));
          // A revoked assignment leaves room for a new grant of the same role.
          await client.query(
            `UPDATE ${table('AdminRoleAssignment')} SET "revokedAt" = now() WHERE "id" = $1`,
            [firstAssignmentId],
          );
          await expect(
            client.query(
              `INSERT INTO ${table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, 'AUDITOR')`,
              [nextAssignmentId, accountId],
            ),
          ).resolves.toMatchObject({ rowCount: 1 });

          await client.query(
            `INSERT INTO ${table('AdminApprovalRequest')} ("id", "kind", "contentDigest", "targetAccountId", "targetRole", "requestedByAccountId", "expiresAt")
             VALUES ($1, 'ROLE_GRANT', 'digest', $2, 'OWNER', $2, now() + interval '1 day')`,
            [requestId, accountId],
          );
          for (const [sql, params, constraint] of [
            [
              `INSERT INTO ${table('AdminApprovalRequest')} ("id", "kind", "contentDigest", "requestedByAccountId", "expiresAt") VALUES ($1, 'ROLE_REVOKE', 'digest', $2, now() + interval '1 day')`,
              [randomUUID(), accountId],
              'AdminApprovalRequest_role_target_check',
            ],
            [
              `UPDATE ${table('AdminApprovalRequest')} SET "status" = 'APPROVED', "decidedByAccountId" = $2 WHERE "id" = $1`,
              [requestId, accountId],
              'AdminApprovalRequest_closed_check',
            ],
            [
              `UPDATE ${table('AdminAccount')} SET "status" = 'DEACTIVATED', "updatedAt" = now() WHERE "id" = $1`,
              [accountId],
              'AdminAccount_deactivated_check',
            ],
            [
              `INSERT INTO ${table('AdminSession')} ("id", "accountId", "tokenHash", "scope", "lastActivityAt", "absoluteExpiresAt", "revokedAt") VALUES ($1, $2, $3, 'FULL', now(), now() + interval '8 hours', now())`,
              [randomUUID(), accountId, `token-hash-${randomUUID()}`],
              'AdminSession_revocation_pair_check',
            ],
            [
              `INSERT INTO ${table('AdminAuditEvent')} ("id", "actorType", "action", "result") VALUES ($1, 'ADMIN', 'LOGIN', 'SUCCEEDED')`,
              [randomUUID()],
              'AdminAuditEvent_actor_check',
            ],
          ] as const) {
            await expect(client.query(sql, [...params]), constraint).rejects.toThrow(
              checkedBy(constraint),
            );
          }
        });
        // Only the cleanup job anonymizes, and only a deactivated account.
        await withLogin(INTEGRATION_LOGIN_USERS.backofficeRetention, async (client) => {
          await expect(
            client.query(
              `UPDATE ${table('AdminAccount')} SET "anonymizedAt" = now(), "updatedAt" = now() WHERE "id" = $1`,
              [accountId],
            ),
          ).rejects.toThrow(checkedBy('AdminAccount_anonymized_check'));
        });
      } finally {
        await admin.query(
          `DELETE FROM ${table('AdminApprovalRequest')} WHERE "requestedByAccountId" = $1`,
          [accountId],
        );
        await admin.query(`DELETE FROM ${table('AdminRoleAssignment')} WHERE "accountId" = $1`, [
          accountId,
        ]);
        await admin.query(`DELETE FROM ${table('AdminAccount')} WHERE "id" = $1`, [accountId]);
      }
    });

    it('게시 판 내용 열은 어느 LOGIN user도 고치거나 지우지 못하고 backoffice만 판을 더하고 철회 시각을 쓴다', async () => {
      const version = table('LegalDocumentVersion');
      const contentColumns = [
        'kind',
        'version',
        'title',
        'contentSchemaVersion',
        'summaryItems',
        'sections',
        'changeSummary',
        'noticeClass',
        'consentRequired',
        'effectiveDate',
        'appliesUntil',
        'contentDigest',
        'publishedAt',
        'requestedByAccountId',
        'approvedByAccountId',
        'selfApproved',
      ];
      // Privileges are checked when a statement is planned, so `WHERE false` needs no row.
      for (const login of Object.values(INTEGRATION_LOGIN_USERS).filter(
        (candidate) => candidate !== INTEGRATION_LOGIN_USERS.migrator,
      )) {
        await withLogin(login, async (client) => {
          for (const column of contentColumns) {
            await expect(
              client.query(
                `UPDATE ${version} SET ${quoteIdentifier(column)} = ${quoteIdentifier(column)} WHERE false`,
              ),
              `${login.user} ${column}`,
            ).rejects.toThrow(/permission denied/u);
          }
          await expect(
            client.query(`DELETE FROM ${version} WHERE false`),
            login.user,
          ).rejects.toThrow(/permission denied/u);
        });
      }
      await withLogin(INTEGRATION_LOGIN_USERS.backoffice, async (client) => {
        await expect(
          client.query(
            `UPDATE ${version} SET "withdrawnAt" = "withdrawnAt", "updatedAt" = "updatedAt" WHERE false`,
          ),
        ).resolves.toMatchObject({ rowCount: 0 });
        await expect(
          client.query(`INSERT INTO ${version} ("id") SELECT 'x' WHERE false`),
        ).resolves.toMatchObject({ rowCount: 0 });
        await expect(
          client.query(
            `UPDATE ${table('LegalDocumentDraft')} SET "title" = "title", "revision" = "revision" + 1 WHERE false`,
          ),
        ).resolves.toMatchObject({ rowCount: 0 });
        for (const sql of [
          `DELETE FROM ${table('LegalDocumentDraft')} WHERE false`,
          `SELECT 1 FROM ${table('LegalAcceptanceRecord')} LIMIT 1`,
        ]) {
          await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
        }
      });
      await withLogin(INTEGRATION_LOGIN_USERS.runtime, async (client) => {
        await expect(client.query(`SELECT 1 FROM ${version} LIMIT 1`)).resolves.toBeDefined();
        await expect(
          client.query(
            `INSERT INTO ${table('LegalAcceptanceRecord')} ("id") SELECT 'x' WHERE false`,
          ),
        ).resolves.toMatchObject({ rowCount: 0 });
        for (const sql of [
          `INSERT INTO ${version} ("id") SELECT 'x' WHERE false`,
          `UPDATE ${version} SET "withdrawnAt" = now() WHERE false`,
          `UPDATE ${table('LegalAcceptanceRecord')} SET "source" = "source" WHERE false`,
          `DELETE FROM ${table('LegalAcceptanceRecord')} WHERE false`,
          `SELECT 1 FROM ${table('LegalDocumentDraft')} LIMIT 1`,
        ]) {
          await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
        }
      });
    });

    it('개정 안내 기록은 runtime만 더하고 아무도 고치거나 지우지 못하며 backoffice는 회원 수 view 없이 정한 회원 열만 읽는다', async () => {
      const notice = table('LegalRevisionNotice');
      await withLogin(INTEGRATION_LOGIN_USERS.runtime, async (client) => {
        await expect(client.query(`SELECT 1 FROM ${notice} LIMIT 1`)).resolves.toBeDefined();
        await expect(
          client.query(`INSERT INTO ${notice} ("legalVersionId") SELECT 'x' WHERE false`),
        ).resolves.toMatchObject({ rowCount: 0 });
        for (const sql of [
          `UPDATE ${notice} SET "recipientCount" = "recipientCount" WHERE false`,
          `DELETE FROM ${notice} WHERE false`,
        ]) {
          await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
        }
      });
      for (const login of [
        INTEGRATION_LOGIN_USERS.retentionWorker,
        INTEGRATION_LOGIN_USERS.backoffice,
        INTEGRATION_LOGIN_USERS.backofficeRetention,
      ]) {
        await withLogin(login, async (client) => {
          await expect(client.query(`SELECT 1 FROM ${notice} LIMIT 1`), login.user).rejects.toThrow(
            /permission denied/u,
          );
        });
      }
      // The member count view the significant-version check read is gone with that check.
      await withLogin(INTEGRATION_LOGIN_USERS.backoffice, async (client) => {
        await expect(
          client.query(`SELECT * FROM ${table('LegalNoticeRecipientCount')}`),
        ).rejects.toThrow(/does not exist/u);
        await expect(
          client.query(`SELECT "id", "deletedAt" FROM ${table('UserAccount')} LIMIT 1`),
        ).resolves.toBeDefined();
        for (const sql of [
          `SELECT * FROM ${table('UserAccount')} LIMIT 1`,
          `SELECT "updatedAt" FROM ${table('UserAccount')} LIMIT 1`,
        ]) {
          await expect(client.query(sql), sql).rejects.toThrow(/permission denied/u);
        }
      });
      // One row per existing version, with a count that is not negative.
      const versionId = randomUUID();
      await admin.query(
        `INSERT INTO ${table('LegalDocumentVersion')}
           ("id", "kind", "version", "title", "summaryItems", "sections", "changeSummary", "noticeClass",
            "effectiveDate", "contentDigest", "publishedAt")
         VALUES ($1, 'AGE_14_OR_ABOVE_NOTICE', $1, '확인', '["요약"]', '[]', '변경 요약', 'INITIAL',
            '2026-06-22', $2, '2026-06-22T00:00:00.000Z')`,
        [versionId, 'b'.repeat(64)],
      );
      try {
        await expect(
          admin.query(`INSERT INTO ${notice} ("legalVersionId", "recipientCount") VALUES ($1, 0)`, [
            randomUUID(),
          ]),
        ).rejects.toThrow(
          /violates foreign key constraint "LegalRevisionNotice_legalVersionId_fkey"/u,
        );
        await expect(
          admin.query(
            `INSERT INTO ${notice} ("legalVersionId", "recipientCount") VALUES ($1, -1)`,
            [versionId],
          ),
        ).rejects.toThrow(/violates check constraint "LegalRevisionNotice_recipientCount_check"/u);
        await admin.query(
          `INSERT INTO ${notice} ("legalVersionId", "recipientCount") VALUES ($1, 0)`,
          [versionId],
        );
        await expect(
          admin.query(`INSERT INTO ${notice} ("legalVersionId", "recipientCount") VALUES ($1, 2)`, [
            versionId,
          ]),
        ).rejects.toThrow(
          /duplicate key value violates unique constraint "LegalRevisionNotice_pkey"/u,
        );
      } finally {
        await admin.query(`DELETE FROM ${notice} WHERE "legalVersionId" = $1`, [versionId]);
        await admin.query(`DELETE FROM ${table('LegalDocumentVersion')} WHERE "id" = $1`, [
          versionId,
        ]);
      }
    });

    it('게시 판은 kind당 첫 게시 하나·철회되지 않은 (kind, 시행일) 하나이고 고지 등급별 열 짝을 DB가 막는다', async () => {
      const version = table('LegalDocumentVersion');
      const uniqueBy = (name: string) =>
        new RegExp(`duplicate key value violates unique constraint "${name}"`, 'u');
      const checkedBy = (name: string) => new RegExp(`violates check constraint "${name}"`, 'u');
      const insert = (values: Record<string, unknown>) => {
        const row: Record<string, unknown> = {
          id: randomUUID(),
          kind: 'PRIVACY_POLICY',
          version: randomUUID(),
          title: '처리방침',
          summaryItems: JSON.stringify(['요약']),
          sections: JSON.stringify([{ type: 'paragraph', text: '본문' }]),
          changeSummary: '변경 요약',
          noticeClass: 'GENERAL',
          consentRequired: false,
          effectiveDate: '2026-12-01',
          appliesUntil: null,
          contentDigest: 'a'.repeat(64),
          publishedAt: new Date('2026-11-20T00:00:00.000Z'),
          ...values,
        };
        const columns = Object.keys(row);
        return admin.query(
          `INSERT INTO ${version} (${columns.map(quoteIdentifier).join(', ')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
          columns.map((column) => row[column]),
        );
      };
      try {
        await insert({ noticeClass: 'INITIAL', effectiveDate: '2026-11-20' });
        await expect(
          insert({ noticeClass: 'INITIAL', effectiveDate: '2026-11-21' }),
        ).rejects.toThrow(uniqueBy('LegalDocumentVersion_kind_initial_key'));
        await insert({ effectiveDate: '2026-12-01' });
        await expect(insert({ effectiveDate: '2026-12-01' })).rejects.toThrow(
          uniqueBy('LegalDocumentVersion_kind_effectiveDate_active_key'),
        );
        // A withdrawn version frees its date for a new notice (withdrawn before it took effect).
        await insert({
          effectiveDate: '2026-12-08',
          withdrawnAt: new Date('2026-11-21T00:00:00.000Z'),
        });
        await insert({ effectiveDate: '2026-12-08' });
        for (const [values, constraint] of [
          [
            { noticeClass: 'HISTORICAL', effectiveDate: '2026-06-22' },
            'LegalDocumentVersion_applies_until_check',
          ],
          [
            { effectiveDate: '2026-12-15', appliesUntil: '2026-12-31' },
            'LegalDocumentVersion_applies_until_check',
          ],
          [
            { noticeClass: 'HISTORICAL', effectiveDate: '2026-06-22', appliesUntil: '2026-06-21' },
            'LegalDocumentVersion_applies_until_check',
          ],
          [
            { effectiveDate: '2026-12-16', consentRequired: true },
            'LegalDocumentVersion_consent_kind_check',
          ],
          [
            { kind: 'TERMS_OF_SERVICE', noticeClass: 'SIGNIFICANT', effectiveDate: '2026-12-31' },
            'LegalDocumentVersion_consent_kind_check',
          ],
          [
            { effectiveDate: '2026-12-17', contentDigest: 'not-a-digest' },
            'LegalDocumentVersion_content_digest_check',
          ],
          [
            { effectiveDate: '2026-12-18', changeSummary: '   ' },
            'LegalDocumentVersion_change_summary_check',
          ],
          [
            {
              noticeClass: 'INITIAL',
              kind: 'AGE_14_OR_ABOVE_NOTICE',
              withdrawnAt: new Date('2026-11-21T00:00:00.000Z'),
            },
            'LegalDocumentVersion_withdrawal_check',
          ],
          // Withdrawing at the effective instant (00:00 KST of the effective date) is too late.
          [
            { effectiveDate: '2026-12-19', withdrawnAt: new Date('2026-12-18T15:00:00.000Z') },
            'LegalDocumentVersion_withdrawal_check',
          ],
          [
            { effectiveDate: '2026-12-21', contentSchemaVersion: 2 },
            'LegalDocumentVersion_content_schema_version_check',
          ],
        ] as const) {
          await expect(insert(values), constraint).rejects.toThrow(checkedBy(constraint));
        }
        // One millisecond before the effective instant is still a withdrawal before it takes effect.
        await insert({
          effectiveDate: '2026-12-20',
          withdrawnAt: new Date('2026-12-19T14:59:59.999Z'),
        });
        await expect(
          admin.query(
            `INSERT INTO ${table('LegalAcceptanceRecord')} ("id", "userId", "documentVersionId", "kind", "action", "source") VALUES ($1, $2, $3, 'PRIVACY_POLICY', 'SHOW', 'IMPORT')`,
            [randomUUID(), randomUUID(), randomUUID()],
          ),
        ).rejects.toThrow(checkedBy('LegalAcceptanceRecord_source_check'));
      } finally {
        await admin.query(`DELETE FROM ${version}`);
      }
    });

    it('legal 판의 요청자·승인자 짝과 자기 승인, 초안 제약, legal 승인 요청의 대상을 DB가 막는다', async () => {
      const version = table('LegalDocumentVersion');
      const draft = table('LegalDocumentDraft');
      const approval = table('AdminApprovalRequest');
      const checkedBy = (name: string) => new RegExp(`violates check constraint "${name}"`, 'u');
      const requester = randomUUID();
      const approver = randomUUID();
      const insertInto = (target: string, row: Record<string, unknown>) => {
        const columns = Object.keys(row);
        return admin.query(
          `INSERT INTO ${target} (${columns.map(quoteIdentifier).join(', ')}) VALUES (${columns.map((_, index) => `$${index + 1}`).join(', ')})`,
          columns.map((column) => row[column]),
        );
      };
      let nextDay = 1;
      const insertVersion = (values: Record<string, unknown>) =>
        insertInto(version, {
          id: randomUUID(),
          kind: 'PRIVACY_POLICY',
          version: randomUUID(),
          title: '처리방침',
          summaryItems: JSON.stringify(['요약']),
          sections: JSON.stringify([{ type: 'paragraph', text: '본문' }]),
          changeSummary: '변경 요약',
          noticeClass: 'GENERAL',
          effectiveDate: `2027-01-${String(nextDay++).padStart(2, '0')}`,
          contentDigest: 'b'.repeat(64),
          publishedAt: new Date('2026-11-20T00:00:00.000Z'),
          ...values,
        });
      const insertDraft = (values: Record<string, unknown>) =>
        insertInto(draft, {
          id: randomUUID(),
          kind: 'PRIVACY_POLICY',
          title: '처리방침',
          summaryItems: JSON.stringify(['요약']),
          sections: JSON.stringify([{ type: 'paragraph', text: '본문' }]),
          changeSummary: '변경 요약',
          noticeClass: 'GENERAL',
          proposedEffectiveDate: '2027-02-01',
          authorAccountId: requester,
          ...values,
        });
      const insertRequest = (values: Record<string, unknown>) =>
        insertInto(approval, {
          id: randomUUID(),
          contentDigest: 'c'.repeat(64),
          requestedByAccountId: requester,
          expiresAt: new Date('2027-01-01T00:00:00.000Z'),
          ...values,
        });
      try {
        for (const id of [requester, approver]) {
          await insertInto(table('AdminAccount'), {
            id,
            email: `${id}@backoffice.invalid`,
            displayName: 'operator',
          });
        }
        // A seed version names neither account; a backoffice version copies its request's pair.
        await insertVersion({});
        await insertVersion({ requestedByAccountId: requester, approvedByAccountId: approver });
        await insertVersion({
          requestedByAccountId: requester,
          approvedByAccountId: requester,
          selfApproved: true,
        });
        for (const [values, constraint] of [
          [{ requestedByAccountId: requester }, 'LegalDocumentVersion_approval_pair_check'],
          [{ approvedByAccountId: approver }, 'LegalDocumentVersion_approval_pair_check'],
          [
            { requestedByAccountId: requester, approvedByAccountId: requester },
            'LegalDocumentVersion_self_approval_check',
          ],
          [
            { requestedByAccountId: requester, approvedByAccountId: approver, selfApproved: true },
            'LegalDocumentVersion_self_approval_check',
          ],
          [{ selfApproved: true }, 'LegalDocumentVersion_self_approval_check'],
        ] as const) {
          await expect(insertVersion(values), constraint).rejects.toThrow(checkedBy(constraint));
        }

        const draftId = randomUUID();
        await insertDraft({ id: draftId });
        await insertDraft({
          noticeClass: 'HISTORICAL',
          proposedEffectiveDate: '2026-06-22',
          appliesUntil: '2026-11-19',
        });
        await insertDraft({
          kind: 'TERMS_OF_SERVICE',
          noticeClass: 'SIGNIFICANT',
          consentRequired: true,
        });
        for (const [values, constraint] of [
          [{ noticeClass: 'HISTORICAL' }, 'LegalDocumentDraft_applies_until_check'],
          [{ appliesUntil: '2027-03-01' }, 'LegalDocumentDraft_applies_until_check'],
          [
            {
              noticeClass: 'HISTORICAL',
              proposedEffectiveDate: '2026-06-22',
              appliesUntil: '2026-06-21',
            },
            'LegalDocumentDraft_applies_until_check',
          ],
          [{ consentRequired: true }, 'LegalDocumentDraft_consent_kind_check'],
          [
            { kind: 'TERMS_OF_SERVICE', noticeClass: 'SIGNIFICANT' },
            'LegalDocumentDraft_consent_kind_check',
          ],
          [{ revision: 0 }, 'LegalDocumentDraft_revision_check'],
          [{ contentSchemaVersion: 2 }, 'LegalDocumentDraft_content_schema_version_check'],
        ] as const) {
          await expect(insertDraft(values), constraint).rejects.toThrow(checkedBy(constraint));
        }

        // Legal requests name their own target and pass the older role-target CHECK.
        const scheduledId = randomUUID();
        await insertVersion({ id: scheduledId });
        await insertRequest({ kind: 'LEGAL_PUBLISH', targetLegalDraftId: draftId });
        await insertRequest({ kind: 'LEGAL_WITHDRAW', targetLegalVersionId: scheduledId });
        for (const values of [
          { kind: 'LEGAL_PUBLISH' },
          { kind: 'LEGAL_WITHDRAW' },
          { kind: 'LEGAL_PUBLISH', targetLegalDraftId: draftId, targetLegalVersionId: scheduledId },
          {
            kind: 'LEGAL_WITHDRAW',
            targetLegalDraftId: draftId,
            targetLegalVersionId: scheduledId,
          },
          {
            kind: 'ROLE_GRANT',
            targetAccountId: approver,
            targetRole: 'AUDITOR',
            targetLegalDraftId: draftId,
          },
        ]) {
          await expect(insertRequest(values), values.kind).rejects.toThrow(
            checkedBy('AdminApprovalRequest_legal_target_check'),
          );
        }
        await insertRequest({
          kind: 'ROLE_GRANT',
          targetAccountId: approver,
          targetRole: 'AUDITOR',
        });
      } finally {
        await admin.query(`DELETE FROM ${approval} WHERE "requestedByAccountId" = $1`, [requester]);
        await admin.query(`DELETE FROM ${draft}`);
        await admin.query(`DELETE FROM ${version}`);
        await admin.query(`DELETE FROM ${table('AdminAccount')} WHERE "id" = ANY($1::text[])`, [
          [requester, approver],
        ]);
      }
    });

    it('사람 조회 role은 secret·content 열과 RRPD를 읽지 못하고 RetentionCase는 행 수만 센다', async () => {
      await admin.query('SET ROLE app_readonly');
      try {
        await expect(
          admin.query(`SELECT "id", "email" FROM ${table('UserAccount')} LIMIT 1`),
        ).resolves.toBeDefined();
        // Restore drill baseline: the anchor count without reason, source or hold columns.
        await expect(
          admin.query(`SELECT count(*) FROM ${table('RetentionCase')}`),
        ).resolves.toBeDefined();
        for (const sql of [
          `SELECT "reason" FROM ${table('RetentionCase')} LIMIT 1`,
          `SELECT * FROM ${table('RetentionCase')} LIMIT 1`,
          `SELECT "passwordHash" FROM ${table('UserPasswordCredential')} LIMIT 1`,
          `SELECT "body" FROM ${table('ConversationMessage')} LIMIT 1`,
          `SELECT * FROM ${table('UserPasswordCredential')} LIMIT 1`,
          `SELECT 1 FROM ${table('RetainedIdentity')} LIMIT 1`,
          `UPDATE ${table('UserAccount')} SET "updatedAt" = "updatedAt"`,
        ]) {
          await expect(admin.query(sql), sql).rejects.toThrow(/permission denied/u);
        }
        await expect(
          admin.query(`SELECT "migration_name" FROM ${table('_prisma_migrations')} LIMIT 1`),
        ).resolves.toBeDefined();
      } finally {
        await admin.query('RESET ROLE');
      }
    });

    it('표 밖 권한이 생기면 smoke가 실패한다', async () => {
      await admin.query(`GRANT UPDATE ON ${table('SeasonOperationAuditEvent')} TO app_runtime`);
      try {
        await expect(smokeAsMigrator()).rejects.toThrow(
          /app_runtime UPDATE on SeasonOperationAuditEvent: expected denied, actual granted/u,
        );
      } finally {
        await admin.query(
          `REVOKE UPDATE ON ${table('SeasonOperationAuditEvent')} FROM app_runtime`,
        );
      }
      await expect(smokeAsMigrator()).resolves.toContain('role grant smoke ok');
    });

    it('grant 표가 게시 판 내용 열 UPDATE를 선언해도 smoke가 실패한다', async () => {
      // The column comparison above passes when the table itself declares the grant, so this is the
      // check that keeps published legal versions immutable. Everything runs in one rolled-back
      // transaction: the session input tables and the extra grant disappear with it.
      await asMigrator(async (client) => {
        await client.query('BEGIN');
        try {
          await loadRoleGrantInputs(client);
          const widened = await client.query(
            `UPDATE pg_temp.role_grant_matrix SET columns = 'title withdrawnAt updatedAt'
             WHERE table_name = 'LegalDocumentVersion' AND role_name = 'backoffice_runtime'
               AND privileges = 'UPDATE'`,
          );
          expect(widened.rowCount).toBe(1);
          await client.query(
            `SELECT set_config('dormduri.grant_schema', $1, true),
                    set_config('dormduri.expected_table_owner', 'migration_owner', true),
                    set_config('dormduri.smoke_login_users', $2, true)`,
            [
              schemaName,
              Object.entries(LOGIN_USERS_BY_ROLE)
                .map(([role, user]) => `${role}=${user}`)
                .join(' '),
            ],
          );
          await client.query(readRoleGrantFile(ROLE_GRANT_FILES.apply));
          await expect(client.query(readRoleGrantFile(ROLE_GRANT_FILES.smoke))).rejects.toThrow(
            /published legal version content is writable:\n[^\n]*backoffice_runtime UPDATE on LegalDocumentVersion\.title/u,
          );
        } finally {
          await client.query('ROLLBACK');
        }
      });
      await expect(smokeAsMigrator()).resolves.toContain('role grant smoke ok');
    });

    it('표에 없는 table이나 분류되지 않은 열이 있으면 grant 적용이 실패한다', async () => {
      await asMigrator((client) =>
        client.query(`CREATE TABLE ${table('UnlistedTable')} ("id" text PRIMARY KEY)`),
      );
      try {
        await expect(applyAsMigrator()).rejects.toThrow(
          /relation UnlistedTable is not in role-grant-matrix\.csv/u,
        );
      } finally {
        await asMigrator((client) => client.query(`DROP TABLE ${table('UnlistedTable')}`));
      }

      await asMigrator((client) =>
        client.query(`ALTER TABLE ${table('UserAccount')} ADD COLUMN "unclassifiedNote" text`),
      );
      try {
        await expect(applyAsMigrator()).rejects.toThrow(
          /column UserAccount\.unclassifiedNote is not in column-classes\.csv/u,
        );
      } finally {
        await asMigrator((client) =>
          client.query(`ALTER TABLE ${table('UserAccount')} DROP COLUMN "unclassifiedNote"`),
        );
      }
      await expect(smokeAsMigrator()).resolves.toContain('role grant smoke ok');
    });

    it('표 밖 sequence나 routine이 있으면 grant 적용이 실패한다', async () => {
      for (const [create, drop, message] of [
        [
          `CREATE SEQUENCE ${table('PipelineSeq')}`,
          `DROP SEQUENCE ${table('PipelineSeq')}`,
          /sequence PipelineSeq needs a grant rule/u,
        ],
        [
          `CREATE FUNCTION ${quoteIdentifier(schemaName)}.pipeline_fn() RETURNS int LANGUAGE sql AS 'SELECT 1'`,
          `DROP FUNCTION ${quoteIdentifier(schemaName)}.pipeline_fn()`,
          /routine pipeline_fn needs a grant rule/u,
        ],
      ] as const) {
        await asMigrator((client) => client.query(create));
        try {
          await expect(applyAsMigrator()).rejects.toThrow(message);
        } finally {
          await asMigrator((client) => client.query(drop));
        }
      }
      await expect(smokeAsMigrator()).resolves.toContain('role grant smoke ok');
    });

    it('MAINTAIN·자동 부여 default privilege·사람 user의 추가 membership·직접 grant·간접 권한을 smoke가 거부한다', async () => {
      const human = `dormduri_ro_pipeline_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const outside = `dormduri_pipeline_outside_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const cases: readonly (readonly [string, string, RegExp])[] = [
        [
          `GRANT MAINTAIN ON ${table('UserAccount')} TO app_runtime`,
          `REVOKE MAINTAIN ON ${table('UserAccount')} FROM app_runtime`,
          /app_runtime MAINTAIN on UserAccount: expected denied, actual granted/u,
        ],
        [
          `ALTER DEFAULT PRIVILEGES FOR ROLE migration_owner IN SCHEMA ${quoteIdentifier(schemaName)} GRANT SELECT ON TABLES TO app_readonly`,
          `ALTER DEFAULT PRIVILEGES FOR ROLE migration_owner IN SCHEMA ${quoteIdentifier(schemaName)} REVOKE SELECT ON TABLES FROM app_readonly`,
          /migration_owner default privileges grant SELECT on new tables to app_readonly/u,
        ],
        [
          `GRANT retention_disclosure TO ${quoteIdentifier(human)}`,
          `REVOKE retention_disclosure FROM ${quoteIdentifier(human)}`,
          new RegExp(`LOGIN user ${human} is a member of app_readonly, retention_disclosure`, 'u'),
        ],
        // The disclosure user holds its own group and no other: retained data stays apart from the admin tables.
        [
          `GRANT backoffice_runtime TO ${quoteIdentifier(INTEGRATION_LOGIN_USERS.backofficeDisclosure.user)}`,
          `REVOKE backoffice_runtime FROM ${quoteIdentifier(INTEGRATION_LOGIN_USERS.backofficeDisclosure.user)}`,
          new RegExp(
            `LOGIN user ${INTEGRATION_LOGIN_USERS.backofficeDisclosure.user} is (?:also )?a member of (?:backoffice_runtime|.*backoffice_runtime)`,
            'u',
          ),
        ],
        [
          `GRANT SELECT ("id") ON ${table('UserAccount')} TO ${quoteIdentifier(human)}`,
          `REVOKE SELECT ("id") ON ${table('UserAccount')} FROM ${quoteIdentifier(human)}`,
          new RegExp(`${human} has a direct column grant on UserAccount\\.id`, 'u'),
        ],
        // Privileges without an ACL entry or a second direct membership: a predefined role
        // and a group inherited through a role outside the grant table.
        [
          `GRANT pg_read_all_data TO ${quoteIdentifier(human)}`,
          `REVOKE pg_read_all_data FROM ${quoteIdentifier(human)}`,
          new RegExp(`${human} SELECT on \\w+: expected denied, actual granted`, 'u'),
        ],
        [
          `CREATE ROLE ${quoteIdentifier(outside)} NOLOGIN; GRANT retention_disclosure TO ${quoteIdentifier(outside)}; GRANT ${quoteIdentifier(outside)} TO ${quoteIdentifier(human)}`,
          `DROP ROLE ${quoteIdentifier(outside)}`,
          new RegExp(`LOGIN user ${human} is also a member of retention_disclosure`, 'u'),
        ],
      ];
      // A human read-only user as bootstrap makes it: LOGIN and a member of app_readonly only.
      const before = smokeLoginCount(await smokeAsMigrator());
      await admin.query(`CREATE ROLE ${quoteIdentifier(human)} LOGIN`);
      await admin.query(`GRANT app_readonly TO ${quoteIdentifier(human)}`);
      try {
        // The human user is compared with the grant table without a URL of its own.
        expect(smokeLoginCount(await smokeAsMigrator())).toBe(before + 1);
        for (const [tamper, restore, message] of cases) {
          await admin.query(tamper);
          try {
            await expect(smokeAsMigrator()).rejects.toThrow(message);
          } finally {
            await admin.query(restore);
          }
        }
      } finally {
        await admin.query(`DROP ROLE ${quoteIdentifier(human)}`);
      }
      await expect(smokeAsMigrator()).resolves.toContain('role grant smoke ok');
    }, 120_000);

    // 다른 case가 CampusMaster 행을 직접 넣고 지우므로 reference data를 채우는 이 case는 마지막에 둔다.
    it('migrator가 배포 reference seed SQL(migrate image reference 단계)을 두 번 적용해도 같은 행이고 runtime이 가입 단과대를 읽는다', async () => {
      // Docker reference-seed stage와 같은 CLI로 만든다(apps/api/docker/Dockerfile).
      const sql = execFileSync(
        process.execPath,
        [resolve(import.meta.dirname, '../../../prisma/seeds/reference/export-sql.js')],
        { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
      );
      // psql --single-transaction(infra/database/apply-reference-seed.sh)과 같은 한 transaction.
      const applyReferenceSeed = () =>
        asMigrator(async (client) => {
          await client.query('BEGIN');
          try {
            await client.query(sql);
            await client.query('COMMIT');
          } catch (error) {
            await client.query('ROLLBACK');
            throw error;
          }
        });
      const countRows = () =>
        asMigrator(async (client) => {
          const result = await client.query<{
            campuses: number;
            colleges: number;
            activeColleges: number;
            dormitories: number;
            referenceTerms: number;
            updatedAt: string;
          }>(
            `SELECT
               (SELECT count(*)::int FROM ${table('CampusMaster')}) AS campuses,
               (SELECT count(*)::int FROM ${table('CollegeMaster')}) AS colleges,
               (SELECT count(*)::int FROM ${table('CollegeMaster')} WHERE "isActive") AS "activeColleges",
               (SELECT count(*)::int FROM ${table('Dormitory')}) AS dormitories,
               (SELECT count(*)::int FROM ${table('ModerationTerm')} WHERE source = 'REFERENCE') AS "referenceTerms",
               (SELECT max("updatedAt")::text FROM ${table('CollegeMaster')}) AS "updatedAt"`,
          );
          return result.rows[0];
        });

      await applyReferenceSeed();
      const first = await countRows();
      expect(first).toMatchObject({
        campuses: 3,
        colleges: COLLEGE_CATALOG.length,
        activeColleges: COLLEGE_CATALOG.filter((college) => college.isActive).length,
      });
      expect(first?.dormitories).toBeGreaterThan(0);
      expect(first?.referenceTerms).toBeGreaterThan(0);

      await applyReferenceSeed();
      const second = await countRows();
      expect({ ...second, updatedAt: undefined }).toEqual({ ...first, updatedAt: undefined });

      // 운영자 term(OPERATIONS)이 manifest 항목과 같은 행을 가지면 배포 reference 단계는 그 행을 넘겨받거나 바꾸지 않는다.
      const operatorTermId = await asMigrator(async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `UPDATE ${table('ModerationTerm')}
             SET source = 'OPERATIONS', "referenceKey" = NULL, "isActive" = FALSE
           WHERE id = (SELECT id FROM ${table('ModerationTerm')} WHERE source = 'REFERENCE' ORDER BY "referenceKey" LIMIT 1)
           RETURNING id`,
        );
        return rows[0]?.id;
      });
      expect(operatorTermId).toBeDefined();
      await applyReferenceSeed();
      const afterOperatorTerm = await countRows();
      expect(afterOperatorTerm?.referenceTerms).toBe((first?.referenceTerms ?? 0) - 1);
      const operatorTerm = await asMigrator(async (client) => {
        const { rows } = await client.query<{
          source: string;
          referenceKey: string | null;
          isActive: boolean;
        }>(
          `SELECT source::text AS source, "referenceKey", "isActive" FROM ${table('ModerationTerm')} WHERE id = $1`,
          [operatorTermId],
        );
        return rows[0];
      });
      expect(operatorTerm).toEqual({ source: 'OPERATIONS', referenceKey: null, isActive: false });

      // 가입(signup.command.ts)이 runtime LOGIN user로 활성 단과대를 찾는다.
      await withLogin(INTEGRATION_LOGIN_USERS.runtime, async (client) => {
        const { rows } = await client.query<{ code: string }>(
          `SELECT code FROM ${table('CollegeMaster')} WHERE code = 'CHUNCHEON_IT' AND "campusCode" = 'CHUNCHEON' AND "isActive"`,
        );
        expect(rows).toEqual([{ code: 'CHUNCHEON_IT' }]);
      });
      await expect(smokeAsMigrator()).resolves.toContain('role grant smoke ok');
    });
  },
);

function smokeLoginCount(summary: string): number {
  const match = /, (\d+) LOGIN users,/u.exec(summary);
  if (!match?.[1]) {
    throw new Error(`smoke summary without a LOGIN user count: ${summary}`);
  }
  return Number(match[1]);
}
