import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BACKOFFICE_LOGIN_USERS,
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

/**
 * The runtime and cleanup LOGIN users reach only the admin tables (infra/database/README.md grant 표). The RRPD tables stay
 * out of their reach; only the disclosure user reads them, and it reaches nothing else (#236, OA-R11). Outside the admin
 * tables the runtime user works on support tickets: it reads and answers them and adds the member's notification, and
 * changes or deletes nothing else. Its own content, notices, FAQ articles and the word list, it writes, and the nickname
 * review items a check opens. It reads a report with the texts it names, moves its state, appends the records of a decision
 * and sets the columns they project to: the account state, the participation, the hidden text (OA-R12, IE). Of the other
 * member columns it reads only those the member lookup and the nickname check use. It writes the end time of a session and
 * appends the two records of that action (AU-R155). For the academic grant (PM-R51, PM-R52) it reads which seasons a member
 * registered in and writes the member's chances. It replaces a nickname where the service shows it and appends the change
 * (community-safety.md 닉네임 제재 특칙). It makes a season and changes its dates and the dormitories it operates
 * (data-retention.md DR-R152). It writes nothing else there.
 */
describe('backoffice database boundary', () => {
  let sandbox: IntegrationSandbox;

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_boundary');
  });

  afterAll(async () => {
    await sandbox?.cleanup();
  });

  const RRPD_AND_USER_READS = [
    'SELECT 1 FROM "RetainedVaultObject" LIMIT 1',
    'SELECT 1 FROM "RetainedIdentity" LIMIT 1',
    'SELECT 1 FROM "RetainedVaultObjectHold" LIMIT 1',
    'SELECT 1 FROM "RetentionAccessLog" LIMIT 1',
    'SELECT 1 FROM "RetentionCase" LIMIT 1',
    'SELECT 1 FROM "UserPasswordCredential" LIMIT 1',
    'SELECT "gender" FROM "UserProfileBasics" LIMIT 1',
    'SELECT 1 FROM "ReportCaseEvent" LIMIT 1',
  ];
  // PostgreSQL lets one granted column carry a SELECT that names no column, so the queue tables are refused by the
  // columns outside the grant: the report and ticket columns no route shows.
  const QUEUE_COLUMNS_OUTSIDE_GRANT = [
    'SELECT "emailReplyConsent" FROM "SupportTicket" LIMIT 1',
    'SELECT "updatedAt" FROM "SupportTicket" LIMIT 1',
    'SELECT "optionalBlockResult" FROM "ReportCase" LIMIT 1',
    'SELECT "falseReportDisclaimerAcceptedAt" FROM "ReportCase" LIMIT 1',
    'SELECT "reportCaseId" FROM "SafetyRetentionRequest" LIMIT 1',
    'SELECT "operatorAuditEventId" FROM "SafetyRetentionRequest" LIMIT 1',
    'SELECT 1 FROM "RegistrationBlock" LIMIT 1',
    'SELECT "clientMessageId" FROM "ConversationMessage" LIMIT 1',
    'SELECT "status" FROM "MatchRequest" LIMIT 1',
  ];
  // The runtime user answers tickets and counts them by the FAQ article they came from; the retention user reaches none of
  // this.
  const SUPPORT_READS = [
    'SELECT "status", "lastMessageAt" FROM "SupportTicket" LIMIT 1',
    'SELECT "sourceFaqArticleId" FROM "SupportTicket" LIMIT 1',
    'SELECT "appealOutcome", "appealDecidedAt", "appealAuditEventId" FROM "SupportTicket" LIMIT 1',
    'SELECT "id", "requesterUserId", "category", "subject", "relatedEntityId", "appealCategory", "statusChangedAt", "closedAt", "createdAt" FROM "SupportTicket" LIMIT 1',
    'SELECT * FROM "SupportTicketMessage" LIMIT 1',
    'SELECT "id", "recipientUserId", "sourceEventKey" FROM "UserNotification" LIMIT 1',
    'SELECT "id" FROM "NotificationOutboxEvent" LIMIT 1',
  ];
  // The report detail and its decision read these; the retention user reaches none of them.
  const REPORT_READS = [
    'SELECT "id", "reporterUserId", "targetId", "targetUserId", "status", "riskTier", "detail", "targetSnapshot", "receivedAt" FROM "ReportCase" LIMIT 1',
    'SELECT * FROM "Sanction" LIMIT 1',
    'SELECT * FROM "ContentMeasure" LIMIT 1',
    'SELECT * FROM "ParticipantVisibilityHold" LIMIT 1',
    'SELECT "id", "senderParticipantId", "body" FROM "ConversationMessage" LIMIT 1',
    'SELECT "participantId", "intro", "introHiddenAt" FROM "SeasonParticipantProfile" LIMIT 1',
    'SELECT "id", "participantId", "intro", "introHiddenAt", "retainedVaultObjectId", "redactedAt" FROM "SeasonParticipantProfileHistory" LIMIT 1',
    'SELECT "id", "name", "preparationStartDate", "seasonEndDate" FROM "Season" LIMIT 1',
    'SELECT "userId", "campus" FROM "UserProfileBasics" LIMIT 1',
    'SELECT "id", "note", "noteHiddenAt" FROM "MatchRequest" LIMIT 1',
  ];
  // The member lookup reads these columns (operator-access.md OA-R12); the retention user reaches none of the tables.
  const MEMBER_READS = [
    'SELECT "id", "email", "emailNormalized", "emailVerifiedAt", "status", "suspendedUntil", "kind", "deletedAt", "createdAt" FROM "UserAccount" LIMIT 1',
    'SELECT "userId", "nickname", "nicknameNormalized" FROM "UserDisplayIdentity" LIMIT 1',
    'SELECT "id", "emailNormalized", "failureCount", "lockedUntil", "lastFailedAt" FROM "LoginAttempt" LIMIT 1',
    'SELECT "id", "type", "severity", "targetUserId", "emailHash", "createdAt" FROM "AuthSecurityEvent" LIMIT 1',
    'SELECT "id", "userId", "type", "actorType", "operatorAuditEventId", "createdAt" FROM "AccountChangeEvent" LIMIT 1',
    'SELECT "id", "userId", "revokedAt", "expiresAt" FROM "AuthSession" LIMIT 1',
    'SELECT "id", "userId", "source", "reason", "actorType", "previousNickname", "nextNickname", "changedAt" FROM "UserDisplayIdentityNicknameChangeEvent" LIMIT 1',
    'SELECT "id", "userId", "source", "actorType", "changedAt" FROM "UserAcademicIdentityChangeEvent" LIMIT 1',
    'SELECT "id", "subjectKey", "purpose", "createdAt" FROM "VerificationCodeRequestLog" LIMIT 1',
    'SELECT "id", "subjectKey", "purpose", "issuedAt" FROM "VerificationCode" LIMIT 1',
    'SELECT "id", "verificationCodeId", "status", "attemptCount", "providerErrorCategory", "createdAt", "completedAt" FROM "AuthMailOutboxEvent" LIMIT 1',
  ];
  // The member detail shows the accounts one person signed up with again; the feedback screen shows counts of no one.
  const REJOIN_AND_FEEDBACK_READS = [
    'SELECT "withdrawnUserId", "currentUserId", "keepUntil" FROM "AccountCarryover" LIMIT 1',
    'SELECT * FROM "MemberFeedbackPeriod" LIMIT 1',
    'SELECT * FROM "MemberFeedbackCount" LIMIT 1',
  ];
  const REJOIN_AND_FEEDBACK_TABLES = [
    'AccountCarryover',
    'MemberFeedbackPeriod',
    'MemberFeedbackCount',
  ];
  const MEMBER_TABLES = [
    'UserAccount',
    'UserDisplayIdentity',
    'LoginAttempt',
    'AuthSession',
    'AuthSecurityEvent',
    'AccountChangeEvent',
    'UserDisplayIdentityNicknameChangeEvent',
    'UserAcademicIdentityChangeEvent',
    'VerificationCodeRequestLog',
    'VerificationCode',
    'AuthMailOutboxEvent',
  ];
  const MEMBER_COLUMNS_OUTSIDE_GRANT = [
    'SELECT "updatedAt" FROM "UserAccount" LIMIT 1',
    'SELECT "nicknameChangedAt" FROM "UserDisplayIdentity" LIMIT 1',
    'SELECT "createdAt" FROM "LoginAttempt" LIMIT 1',
    'SELECT "requestIpHash" FROM "AuthSecurityEvent" LIMIT 1',
    'SELECT "userAgentHash" FROM "AuthSecurityEvent" LIMIT 1',
    'SELECT "metadata" FROM "AuthSecurityEvent" LIMIT 1',
    'SELECT "sessionId" FROM "AuthSecurityEvent" LIMIT 1',
    'SELECT "sessionTokenHash" FROM "AuthSession" LIMIT 1',
    'SELECT "refreshTokenHash" FROM "AuthSession" LIMIT 1',
    'SELECT "previousRefreshTokenHash" FROM "AuthSession" LIMIT 1',
    'SELECT "deviceName" FROM "AuthSession" LIMIT 1',
    'SELECT "reason" FROM "AccountChangeEvent" LIMIT 1',
    'SELECT "metadata" FROM "AccountChangeEvent" LIMIT 1',
    'SELECT "actorId" FROM "UserDisplayIdentityNicknameChangeEvent" LIMIT 1',
    'SELECT "previousCollegeCode" FROM "UserAcademicIdentityChangeEvent" LIMIT 1',
    'SELECT "nextBirthYear" FROM "UserAcademicIdentityChangeEvent" LIMIT 1',
    'SELECT "requestIpKey" FROM "VerificationCodeRequestLog" LIMIT 1',
    'SELECT "requestIpKey" FROM "VerificationCode" LIMIT 1',
    'SELECT "codeHash" FROM "VerificationCode" LIMIT 1',
    'SELECT "grantTokenHash" FROM "VerificationCode" LIMIT 1',
    'SELECT "eligibleUserId" FROM "VerificationCode" LIMIT 1',
    'SELECT "payloadCiphertext" FROM "AuthMailOutboxEvent" LIMIT 1',
    'SELECT "providerMessageId" FROM "AuthMailOutboxEvent" LIMIT 1',
    'SELECT "targetUserId" FROM "AuthMailOutboxEvent" LIMIT 1',
    'SELECT "emailHash" FROM "AccountCarryover" LIMIT 1',
  ];
  const QUEUE_TABLE_READS = [
    'SELECT 1 FROM "SupportTicket" LIMIT 1',
    'SELECT 1 FROM "ReportCase" LIMIT 1',
  ];

  it('refuses dormduri_backoffice every RRPD read and the user tables and columns outside its grant (#236)', async () => {
    for (const sql of [
      ...RRPD_AND_USER_READS,
      ...QUEUE_COLUMNS_OUTSIDE_GRANT,
      ...MEMBER_COLUMNS_OUTSIDE_GRANT,
    ]) {
      await expect(sandbox.asUser(BACKOFFICE_LOGIN_USERS.runtime, sql), sql).rejects.toThrow(
        /permission denied/u,
      );
    }
  });

  it('lets dormduri_backoffice read the member lookup columns and write no member table but those of a session end, an academic grant, a nickname change or a sanction', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    for (const sql of MEMBER_READS) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'UPDATE "UserAccount" SET "email" = "email"',
      'UPDATE "UserAccount" SET "deletedAt" = "deletedAt"',
      'UPDATE "UserDisplayIdentity" SET "userId" = "userId"',
      'UPDATE "LoginAttempt" SET "failureCount" = 0',
      'UPDATE "AuthSession" SET "expiresAt" = now()',
      'UPDATE "AuthSession" SET "sessionTokenHash" = NULL',
      'UPDATE "AuthSession" SET "userId" = "userId"',
      'INSERT INTO "AuthSession" ("id", "userId", "expiresAt") VALUES (\'s\', \'u\', now())',
      'UPDATE "AuthSecurityEvent" SET "severity" = "severity"',
      'INSERT INTO "AuthSecurityEvent" ("id", "type", "emailHash") VALUES (\'e\', \'LOGIN_SUCCESS\', \'h\')',
      'INSERT INTO "AuthSecurityEvent" ("id", "type", "requestIpHash") VALUES (\'e\', \'LOGIN_SUCCESS\', \'h\')',
      'UPDATE "AccountChangeEvent" SET "type" = "type"',
      'INSERT INTO "AccountChangeEvent" ("id", "userId", "type", "actorType", "reason") VALUES (\'c\', \'u\', \'PASSWORD_CHANGED\', \'USER\', \'r\')',
      ...MEMBER_TABLES.map((table) => `DELETE FROM "${table}"`),
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice read rejoined accounts and feedback counts, and write neither', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    for (const sql of REJOIN_AND_FEEDBACK_READS) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'UPDATE "AccountCarryover" SET "keepUntil" = "keepUntil"',
      'UPDATE "MemberFeedbackPeriod" SET "endsOn" = "endsOn"',
      'UPDATE "MemberFeedbackCount" SET "count" = "count"',
      ...REJOIN_AND_FEEDBACK_TABLES.map((table) => `DELETE FROM "${table}"`),
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice read and delete feedback notes, and neither write one nor see when one came in', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    for (const sql of [
      'SELECT "id", "periodId", "body" FROM "MemberFeedbackNote" LIMIT 1',
      'DELETE FROM "MemberFeedbackNote" WHERE "id" = \'none\'',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'INSERT INTO "MemberFeedbackNote" ("id", "periodId", "body") VALUES (\'n\', \'p\', \'b\')',
      'UPDATE "MemberFeedbackNote" SET "body" = "body"',
      // The row version of PostgreSQL grows with time.
      'SELECT xmin FROM "MemberFeedbackNote" LIMIT 1',
      'SELECT ctid FROM "MemberFeedbackNote" LIMIT 1',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice replace a nickname where it is shown, and never change what was recorded of it', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    const userId = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO "UserAccount" ("id", "email", "emailNormalized") VALUES ($1, 'nickname@example.test', 'nickname@example.test')`,
      [userId],
    );
    const change = (auditEventId: string | null, measureId: string | null) =>
      sandbox.asUser(
        runtime,
        `INSERT INTO "UserDisplayIdentityNicknameChangeEvent"
           ("id", "userId", "source", "reason", "actorType", "operatorAuditEventId", "contentMeasureId", "previousNickname", "previousNicknameNormalized", "nextNickname", "nextNicknameNormalized", "seasonProfileSnapshotUpdated", "changedAt")
         VALUES ($1, $2, 'POLICY_ENFORCEMENT', 'REPORT_REVIEW', 'ADMIN', $3, $4, 'a', 'a', 'b', 'b', false, now())`,
        [randomUUID(), userId, auditEventId, measureId],
      );
    for (const sql of [
      'UPDATE "UserDisplayIdentity" SET "nickname" = "nickname", "nicknameNormalized" = "nicknameNormalized", "nicknameChangedAt" = NULL, "updatedAt" = now()',
      'UPDATE "SeasonParticipantProfile" SET "nicknameSnapshot" = \'n\', "nicknameNormalizedSnapshot" = \'n\', "updatedAt" = now()',
      'UPDATE "SeasonParticipantProfileHistory" SET "nicknameSnapshot" = \'n\', "nicknameNormalizedSnapshot" = \'n\'',
      'UPDATE "SeasonMatchHistoryEntry" SET "counterpartNicknameSnapshot" = "counterpartNicknameSnapshot", "updatedAt" = now()',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    await expect(change(randomUUID(), randomUUID())).resolves.toBeDefined();
    await expect(change(null, randomUUID())).rejects.toThrow(/_operator_check/u);
    await expect(change(randomUUID(), null)).rejects.toThrow(/_operator_check/u);
    for (const sql of [
      'UPDATE "UserDisplayIdentityNicknameChangeEvent" SET "reason" = "reason"',
      'DELETE FROM "UserDisplayIdentityNicknameChangeEvent"',
      'DELETE FROM "UserDisplayIdentity"',
      'INSERT INTO "SeasonMatchHistoryEntry" ("id") VALUES (\'m\')',
      'DELETE FROM "SeasonMatchHistoryEntry"',
      'UPDATE "SeasonMatchHistoryEntry" SET "counterpartParticipantId" = "counterpartParticipantId"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice write the academic chances of a member, and read no academic value or lifestyle of a season profile', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    const userId = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO "UserAccount" ("id", "email", "emailNormalized") VALUES ($1, 'grant@example.test', 'grant@example.test')`,
      [userId],
    );
    for (const sql of [
      `INSERT INTO "UserAcademicIdentityChangeAllowance"
         ("userId", "academicYear", "collegeChangeRemaining", "birthYearCorrectionRemaining", "resetReason", "createdAt", "updatedAt")
       VALUES ('${userId}', 2025, 0, 0, 'INITIAL_CYCLE_ALLOWANCE', now(), now())`,
      `UPDATE "UserAcademicIdentityChangeAllowance"
       SET "collegeChangeRemaining" = 1, "birthYearCorrectionRemaining" = 1, "resetReason" = 'OPERATOR_GRANT', "updatedAt" = now()
       WHERE "userId" = '${userId}'`,
      'SELECT "userId", "collegeChangeRemaining", "birthYearCorrectionRemaining" FROM "UserAcademicIdentityChangeAllowance" LIMIT 1',
      'SELECT "id", "userId", "seasonId" FROM "SeasonParticipant" LIMIT 1',
      'SELECT "id", "participantId", "source" FROM "SeasonParticipantProfileHistory" LIMIT 1',
      'SELECT "id", "academicYear" FROM "Season" LIMIT 1',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'SELECT 1 FROM "UserAcademicIdentity" LIMIT 1',
      'SELECT "academicYear" FROM "UserAcademicIdentityChangeAllowance" LIMIT 1',
      'SELECT "resetReason" FROM "UserAcademicIdentityChangeAllowance" LIMIT 1',
      'UPDATE "UserAcademicIdentityChangeAllowance" SET "academicYear" = 2026',
      'UPDATE "UserAcademicIdentityChangeAllowance" SET "userId" = "userId"',
      'DELETE FROM "UserAcademicIdentityChangeAllowance"',
      'SELECT "genderSnapshot" FROM "SeasonParticipant" LIMIT 1',
      'SELECT "campusCodeSnapshot" FROM "SeasonParticipant" LIMIT 1',
      'SELECT "dormitoryId" FROM "SeasonParticipant" LIMIT 1',
      'UPDATE "SeasonParticipant" SET "seasonId" = "seasonId"',
      'DELETE FROM "SeasonParticipant"',
      'SELECT "collegeCode" FROM "SeasonParticipantProfileHistory" LIMIT 1',
      'SELECT "birthYear" FROM "SeasonParticipantProfileHistory" LIMIT 1',
      'SELECT "nicknameSnapshot" FROM "SeasonParticipantProfileHistory" LIMIT 1',
      'SELECT "bedtime" FROM "SeasonParticipantProfileHistory" LIMIT 1',
      'SELECT "mbti" FROM "SeasonParticipantProfileHistory" LIMIT 1',
      'UPDATE "SeasonParticipantProfileHistory" SET "source" = "source"',
      'DELETE FROM "SeasonParticipantProfileHistory"',
      'UPDATE "Season" SET "academicYear" = "academicYear"',
      'DELETE FROM "Season"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
    await expect(
      sandbox.asUser(
        runtime,
        'UPDATE "UserAcademicIdentityChangeAllowance" SET "birthYearCorrectionRemaining" = 2 WHERE "userId" = $1',
        [userId],
      ),
    ).rejects.toThrow(/birthYearCorrection_check/u);
  });

  it('lets dormduri_backoffice make a season and change its dates and dormitories, and neither rename, force nor delete one', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    await sandbox.admin.query(
      `INSERT INTO "CampusMaster" ("code", "nameKo", "isOperated") VALUES ('DOGYE', '도계캠퍼스', true)`,
    );
    await sandbox.admin.query(
      `INSERT INTO "Dormitory" ("id", "campusCode", "nameKo", "roomType", "genderPolicy")
       VALUES ('term-hall', 'DOGYE', '가온관', 2, 'BOTH')`,
    );
    for (const sql of [
      'SELECT "id", "campusCode", "nameKo", "roomType", "genderPolicy", "matchingSupported", "isActive", "sortOrder" FROM "Dormitory" LIMIT 1',
      `INSERT INTO "Season"
         ("id", "campusCode", "academicYear", "semester", "name", "preparationStartDate", "matchingStartDate", "matchingEndDate",
          "firstRoomSelectionDate", "residenceStartDate", "semesterEndDate", "seasonEndDate", "createdAt", "updatedAt")
       VALUES ('term', 'DOGYE', 2027, 1, '2027년 1학기', '2027-01-12', '2027-01-26', '2027-02-16',
          '2027-02-12', '2027-02-27', '2027-08-31', '2027-08-31', now(), now())`,
      `INSERT INTO "SeasonDormitoryOperation" ("seasonId", "dormitoryId", "isOperated", "roomSelectionDate", "createdAt", "updatedAt")
       VALUES ('term', 'term-hall', true, '2027-02-12', now(), now())`,
      'SELECT "matchingEndDate", "firstRoomSelectionDate", "residenceStartDate", "semesterEndDate", "updatedAt" FROM "Season" LIMIT 1',
      'SELECT * FROM "SeasonDormitoryOperation" LIMIT 1',
      `UPDATE "Season"
       SET "preparationStartDate" = '2027-01-13', "matchingStartDate" = '2027-01-27', "matchingEndDate" = '2027-02-17',
           "firstRoomSelectionDate" = NULL, "residenceStartDate" = '2027-02-28', "semesterEndDate" = '2027-08-30',
           "seasonEndDate" = '2027-08-30', "updatedAt" = now()
       WHERE "id" = 'term'`,
      `UPDATE "SeasonDormitoryOperation" SET "isOperated" = false, "roomSelectionDate" = '2027-02-17', "updatedAt" = now()`,
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'UPDATE "Season" SET "semester" = "semester"',
      'UPDATE "Season" SET "name" = "name"',
      'UPDATE "Season" SET "campusCode" = "campusCode"',
      'UPDATE "Season" SET "overrideState" = NULL',
      'SELECT "overrideState" FROM "Season" LIMIT 1',
      'SELECT "overrideReason" FROM "Season" LIMIT 1',
      `INSERT INTO "Season" ("id", "campusCode", "academicYear", "semester", "name", "preparationStartDate", "matchingStartDate", "seasonEndDate", "overrideState")
       VALUES ('forced', 'DOGYE', 2028, 1, 'f', '2028-01-12', '2028-01-26', '2028-08-31', 'SEASON_OPEN')`,
      'UPDATE "SeasonDormitoryOperation" SET "dormitoryId" = "dormitoryId"',
      'DELETE FROM "SeasonDormitoryOperation"',
      'UPDATE "Dormitory" SET "isActive" = "isActive"',
      'INSERT INTO "Dormitory" ("id") VALUES (\'d\')',
      'DELETE FROM "Dormitory"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice open a correction of the campus and the gender, and change neither', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    for (const sql of [
      'SELECT "userId", "campusCorrectionRemaining", "genderCorrectionRemaining" FROM "UserProfileBasics" LIMIT 1',
      'UPDATE "UserProfileBasics" SET "campusCorrectionRemaining" = 1, "genderCorrectionRemaining" = 1, "updatedAt" = now()',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'SELECT "gender" FROM "UserProfileBasics" LIMIT 1',
      'UPDATE "UserProfileBasics" SET "gender" = \'F\'',
      'UPDATE "UserProfileBasics" SET "campus" = \'SAMCHEOK\'',
      'DELETE FROM "UserProfileBasics"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice read the product metrics and hand out a promotion link, and reach no signup source', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    const linkId = randomUUID();
    for (const sql of [
      'SELECT * FROM "ProductMetricCount" LIMIT 1',
      'SELECT * FROM "ProductMetricCohort" LIMIT 1',
      'SELECT * FROM "ProductMetricPeriod" LIMIT 1',
      'SELECT "id", "campusCode", "academicYear", "semester", "name", "matchingStartDate", "seasonEndDate" FROM "Season" LIMIT 1',
      `INSERT INTO "PromotionLink" ("id", "name", "channel", "page", "utmSource", "utmMedium", "utmCampaign")
       VALUES ('${linkId}', 'poster', 'PRINT', 'LANDING', 'dormitory', 'poster', 'spring')`,
      'SELECT * FROM "PromotionLink" LIMIT 1',
      `UPDATE "PromotionLink" SET "endedAt" = now() WHERE "id" = '${linkId}'`,
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'SELECT 1 FROM "SignupAttribution" LIMIT 1',
      'DELETE FROM "SignupAttribution"',
      `INSERT INTO "ProductMetricCount" ("startsOn", "metric", "axis", "value", "count") VALUES (now(), 'visited', 'ALL', 'ALL', 1)`,
      'UPDATE "ProductMetricCount" SET "count" = 0',
      'UPDATE "ProductMetricCohort" SET "stayedCount" = 0',
      'DELETE FROM "ProductMetricPeriod"',
      'UPDATE "PromotionLink" SET "channel" = "channel"',
      'DELETE FROM "PromotionLink"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice end a session and append its records, and refuses a record without its audit event', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    const userId = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO "UserAccount" ("id", "email", "emailNormalized") VALUES ($1, 'end@example.test', 'end@example.test')`,
      [userId],
    );
    const change = (actorType: string, auditEventId: string | null) =>
      sandbox.asUser(
        runtime,
        `INSERT INTO "AccountChangeEvent" ("id", "userId", "type", "actorType", "operatorAuditEventId", "createdAt")
         VALUES ($1, $2, 'SESSIONS_ENDED_BY_OPERATOR', $3::"AccountChangeActorType", $4, now())`,
        [randomUUID(), userId, actorType, auditEventId],
      );
    for (const sql of [
      'UPDATE "AuthSession" SET "revokedAt" = now(), "updatedAt" = now()',
      `INSERT INTO "AuthSecurityEvent" ("id", "type", "severity", "targetUserId", "metadata", "createdAt")
       VALUES ('${randomUUID()}', 'SESSION_REVOKE_ALL', 'WARNING', '${userId}', '{}', now())`,
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    await expect(change('ADMIN', randomUUID())).resolves.toBeDefined();
    for (const [actorType, auditEventId] of [
      ['ADMIN', null],
      ['USER', randomUUID()],
    ] as const) {
      await expect(change(actorType, auditEventId), actorType).rejects.toThrow(
        /AccountChangeEvent_operator_audit_check/u,
      );
    }
  });

  it('lets dormduri_backoffice read a report and move its state, and change nothing the reporter wrote', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    for (const sql of [
      ...REPORT_READS,
      'UPDATE "ReportCase" SET "status" = "status", "reviewStartedAt" = "reviewStartedAt", "closedAt" = "closedAt", "resolution" = "resolution", "updatedAt" = now()',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'UPDATE "ReportCase" SET "detail" = \'d\'',
      'UPDATE "ReportCase" SET "reason" = "reason"',
      'UPDATE "ReportCase" SET "riskTier" = "riskTier"',
      'UPDATE "ReportCase" SET "targetSnapshot" = NULL',
      'UPDATE "ReportCase" SET "reporterUserId" = "reporterUserId"',
      'UPDATE "ReportCase" SET "receivedAt" = now()',
      'DELETE FROM "ReportCase"',
      'UPDATE "ReportCaseEvent" SET "occurredAt" = now()',
      'DELETE FROM "ReportCaseEvent"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice append the records of a decision and take a measure back, and never change what it was or delete a record', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    for (const sql of [
      'UPDATE "Sanction" SET "revokedAt" = "revokedAt", "revokeReason" = "revokeReason", "revokeAuditEventId" = "revokeAuditEventId", "replacedBySanctionId" = "replacedBySanctionId"',
      'UPDATE "ContentMeasure" SET "status" = "status", "closedAt" = "closedAt", "restoreReason" = "restoreReason", "restoreAuditEventId" = "restoreAuditEventId"',
      'SELECT "id", "kind", "targetUserId", "requestedAt", "skippedAt", "skipReason", "seasonEndDate" FROM "SafetyRetentionRequest" LIMIT 1',
      'UPDATE "ParticipantVisibilityHold" SET "releasedAt" = "releasedAt"',
      'UPDATE "SeasonParticipantProfile" SET "intro" = "intro", "introHiddenAt" = "introHiddenAt"',
      'UPDATE "MatchRequest" SET "note" = "note", "noteHiddenAt" = "noteHiddenAt"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'UPDATE "Sanction" SET "endsAt" = now()',
      'UPDATE "Sanction" SET "startsAt" = now()',
      'UPDATE "Sanction" SET "kind" = "kind"',
      'UPDATE "Sanction" SET "targetUserId" = "targetUserId"',
      'UPDATE "SafetyRetentionRequest" SET "skippedAt" = now()',
      'DELETE FROM "Sanction"',
      'UPDATE "ContentMeasure" SET "deletionDueAt" = now()',
      'DELETE FROM "ContentMeasure"',
      'DELETE FROM "ParticipantVisibilityHold"',
      'DELETE FROM "SafetyRetentionRequest"',
      'INSERT INTO "RegistrationBlock" ("id") VALUES (\'b\')',
      'UPDATE "SeasonParticipant" SET "seasonId" = "seasonId"',
      'UPDATE "SeasonParticipantProfile" SET "participantId" = "participantId"',
      'UPDATE "MatchRequest" SET "status" = "status"',
      'UPDATE "ConversationMessage" SET "body" = \'b\'',
      ...[
        'SeasonParticipant',
        'SeasonParticipantProfile',
        'MatchRequest',
        'ConversationMessage',
      ].map((table) => `DELETE FROM "${table}"`),
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice answer tickets and write down a mailed appeal, and change nothing the member wrote', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    for (const sql of [
      ...SUPPORT_READS,
      'UPDATE "SupportTicket" SET "status" = "status", "statusChangedAt" = "statusChangedAt", "closedAt" = "closedAt", "lastMessageAt" = "lastMessageAt", "updatedAt" = now()',
      'UPDATE "SupportTicket" SET "appealOutcome" = NULL, "appealDecidedAt" = NULL, "appealAuditEventId" = NULL',
      `INSERT INTO "SupportTicket" (
         "id", "requesterUserId", "category", "subject", "status", "relatedEntityId", "appealCategory",
         "emailReplyConsent", "lastMessageAt", "statusChangedAt", "createdAt", "updatedAt"
       ) SELECT 't', "id", 'APPEAL', 's', 'OPEN', 'n', 'SANCTION', false, now(), now(), now(), now()
         FROM "UserAccount" LIMIT 0`,
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'UPDATE "SupportTicket" SET "subject" = \'s\'',
      'UPDATE "SupportTicket" SET "requesterUserId" = \'u\'',
      'UPDATE "SupportTicket" SET "emailReplyConsent" = true',
      'UPDATE "SupportTicket" SET "sourceFaqArticleId" = NULL',
      'INSERT INTO "SupportTicket" ("id", "requesterUserId", "category", "subject", "sourceFaqArticleId") VALUES (\'t\', \'u\', \'ACCOUNT\', \'s\', \'f\')',
      'INSERT INTO "SupportTicket" ("id", "requesterUserId", "category", "subject", "appealOutcome") VALUES (\'t\', \'u\', \'APPEAL\', \'s\', \'UPHELD\')',
      'DELETE FROM "SupportTicket"',
      'UPDATE "SupportTicketMessage" SET "body" = \'b\'',
      'DELETE FROM "SupportTicketMessage"',
      'SELECT "payload" FROM "UserNotification" LIMIT 1',
      'SELECT "readAt" FROM "UserNotification" LIMIT 1',
      'UPDATE "UserNotification" SET "readAt" = now()',
      'DELETE FROM "UserNotification"',
      'SELECT "lastError" FROM "NotificationOutboxEvent" LIMIT 1',
      'UPDATE "NotificationOutboxEvent" SET "status" = "status"',
      'DELETE FROM "NotificationOutboxEvent"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice write FAQ articles and where they are shown, and delete no article', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    const [articleId, placementId] = [randomUUID(), randomUUID()];
    await expect(
      sandbox.asUser(
        runtime,
        `INSERT INTO "SupportFaqArticle" ("id", "category", "question", "answer") VALUES ($1, 'OTHER', 'q', 'a')`,
        [articleId],
      ),
    ).resolves.toBeDefined();
    await expect(
      sandbox.asUser(
        runtime,
        `INSERT INTO "SupportFaqPlacement" ("id", "articleId", "surface") VALUES ($1, $2, 'LANDING')`,
        [placementId, articleId],
      ),
    ).resolves.toBeDefined();
    for (const sql of [
      'SELECT * FROM "SupportFaqArticle" LIMIT 1',
      'SELECT * FROM "SupportFaqPlacement" LIMIT 1',
      'UPDATE "SupportFaqArticle" SET "published" = true, "answer" = \'b\'',
      'UPDATE "SupportFaqPlacement" SET "sortOrder" = 1',
      'DELETE FROM "SupportFaqPlacement"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).resolves.toBeDefined();
    }
    await expect(sandbox.asUser(runtime, 'DELETE FROM "SupportFaqArticle"')).rejects.toThrow(
      /permission denied/u,
    );
    for (const table of ['SupportFaqArticle', 'SupportFaqPlacement']) {
      await expect(
        sandbox.asUser(BACKOFFICE_LOGIN_USERS.retention, `SELECT 1 FROM "${table}" LIMIT 1`),
        table,
      ).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice write notices and never read who closed one', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    const [noticeId, userId] = [randomUUID(), randomUUID()];
    await expect(
      sandbox.asUser(
        runtime,
        `INSERT INTO "GlobalNotice" ("id", "title", "summary", "body", "updatedAt") VALUES ($1, 't', 's', 'b', now())`,
        [noticeId],
      ),
    ).resolves.toBeDefined();
    await expect(
      sandbox.asUser(runtime, 'UPDATE "GlobalNotice" SET "revision" = 2 WHERE "id" = $1', [
        noticeId,
      ]),
    ).resolves.toBeDefined();
    for (const sql of [
      'SELECT 1 FROM "NoticeDismissal" LIMIT 1',
      `INSERT INTO "NoticeDismissal" ("userId", "noticeId") VALUES ('u', 'n')`,
      'DELETE FROM "NoticeDismissal"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
    // A cancelled schedule may have been closed by members before: its rows go with the draft, by the foreign key.
    await sandbox.admin.query(
      `INSERT INTO "UserAccount" ("id", "email", "emailNormalized") VALUES ($1, 'm@example.test', 'm@example.test')`,
      [userId],
    );
    await sandbox.admin.query(
      'INSERT INTO "NoticeDismissal" ("userId", "noticeId") VALUES ($1, $2)',
      [userId, noticeId],
    );
    await expect(
      sandbox.asUser(runtime, 'DELETE FROM "GlobalNotice" WHERE "id" = $1', [noticeId]),
    ).resolves.toBeDefined();
    const left = await sandbox.admin.query('SELECT 1 FROM "NoticeDismissal"');
    expect(left.rowCount).toBe(0);
  });

  it('lets dormduri_backoffice change how a term applies and close a review item, and nothing else of them', async () => {
    const runtime = BACKOFFICE_LOGIN_USERS.runtime;
    const [termId, itemId, userId] = [randomUUID(), randomUUID(), randomUUID()];
    await sandbox.admin.query(
      `INSERT INTO "UserAccount" ("id", "email", "emailNormalized") VALUES ($1, 'n@example.test', 'n@example.test')`,
      [userId],
    );
    for (const [sql, params] of [
      [
        `INSERT INTO "ModerationTerm" ("id", "term", "normalizedTerm", "category", "matchMode", "surface") VALUES ($1, 'w', 'w', 'BLOCKED_TEXT', 'EXACT', 'ALL')`,
        [termId],
      ],
      [
        `UPDATE "ModerationTerm" SET "matchMode" = 'PREFIX', "surface" = 'NICKNAME', "isActive" = false, "updatedAt" = now() WHERE "id" = $1`,
        [termId],
      ],
      ['SELECT * FROM "ModerationTerm" LIMIT 1', []],
      ['SELECT "userId", "updatedAt" FROM "UserDisplayIdentity" LIMIT 1', []],
      [
        'INSERT INTO "NicknameReviewItem" ("id", "userId", "detectedAt") VALUES ($1, $2, now())',
        [itemId, userId],
      ],
      [
        `UPDATE "NicknameReviewItem" SET "status" = 'CLEARED', "closedAt" = now(), "updatedAt" = now() WHERE "id" = $1`,
        [itemId],
      ],
      ['SELECT * FROM "NicknameReviewItem" LIMIT 1', []],
    ] as const) {
      await expect(sandbox.asUser(runtime, sql, [...params]), sql).resolves.toBeDefined();
    }
    for (const sql of [
      `UPDATE "ModerationTerm" SET "normalizedTerm" = 'x'`,
      `UPDATE "ModerationTerm" SET "term" = 'x'`,
      `UPDATE "ModerationTerm" SET "category" = 'RESERVED_NICKNAME'`,
      `UPDATE "ModerationTerm" SET "source" = 'REFERENCE'`,
      'DELETE FROM "ModerationTerm"',
      'UPDATE "NicknameReviewItem" SET "userId" = "userId"',
      'UPDATE "NicknameReviewItem" SET "detectedAt" = now()',
      'DELETE FROM "NicknameReviewItem"',
    ]) {
      await expect(sandbox.asUser(runtime, sql), sql).rejects.toThrow(/permission denied/u);
    }
    for (const sql of [
      'SELECT 1 FROM "ModerationTerm" LIMIT 1',
      'SELECT 1 FROM "NicknameReviewItem" LIMIT 1',
    ]) {
      await expect(sandbox.asUser(BACKOFFICE_LOGIN_USERS.retention, sql), sql).rejects.toThrow(
        /permission denied/u,
      );
    }
  });

  it('refuses dormduri_backoffice_retention the same reads and the queue tables', async () => {
    for (const sql of [
      ...RRPD_AND_USER_READS,
      ...QUEUE_TABLE_READS,
      ...QUEUE_COLUMNS_OUTSIDE_GRANT,
      ...REPORT_READS,
      ...SUPPORT_READS,
      ...MEMBER_TABLES.map((table) => `SELECT 1 FROM "${table}" LIMIT 1`),
      ...REJOIN_AND_FEEDBACK_READS,
      'SELECT "subject" FROM "SupportTicket" LIMIT 1',
      'SELECT "requesterUserId" FROM "SupportTicket" LIMIT 1',
      'SELECT "id" FROM "SupportTicket" LIMIT 1',
      'SELECT 1 FROM "SupportTicketMessage" LIMIT 1',
      'UPDATE "SupportTicket" SET "status" = "status"',
    ]) {
      await expect(sandbox.asUser(BACKOFFICE_LOGIN_USERS.retention, sql), sql).rejects.toThrow(
        /permission denied/u,
      );
    }
  });

  it('lets dormduri_backoffice_disclosure read the RRPD tables and write only holds, review dates and access logs', async () => {
    const disclosure = BACKOFFICE_LOGIN_USERS.disclosure;
    for (const table of [
      'RetentionCase',
      'RetainedIdentity',
      'RetainedIdentityHold',
      'RetainedVaultObject',
      'RetainedVaultObjectHold',
      'RetentionAccessLog',
    ]) {
      await expect(
        sandbox.asUser(disclosure, `SELECT * FROM "${table}" LIMIT 1`),
        table,
      ).resolves.toBeDefined();
      await expect(sandbox.asUser(disclosure, `DELETE FROM "${table}"`), table).rejects.toThrow(
        /permission denied/u,
      );
    }
    for (const sql of [
      'UPDATE "RetentionCase" SET "reviewDueAt" = "reviewDueAt"',
      'UPDATE "RetainedIdentity" SET "disposeAfter" = "disposeAfter"',
      'UPDATE "RetainedVaultObject" SET "disposeAfter" = "disposeAfter"',
      ...['RetainedIdentityHold', 'RetainedVaultObjectHold'].map(
        (table) =>
          `UPDATE "${table}" SET "holdReason" = "holdReason", "holdUntil" = "holdUntil", "releasedAt" = "releasedAt", "releaseReason" = "releaseReason"`,
      ),
    ]) {
      await expect(sandbox.asUser(disclosure, sql), sql).resolves.toBeDefined();
    }
    for (const sql of [
      'UPDATE "RetentionCase" SET "reason" = "reason"',
      'UPDATE "RetainedIdentity" SET "emailHash" = "emailHash"',
      'UPDATE "RetainedIdentity" SET "encryptedIdentifierPayload" = "encryptedIdentifierPayload"',
      'UPDATE "RetainedVaultObject" SET "encryptedPayload" = "encryptedPayload"',
      'UPDATE "RetainedIdentityHold" SET "retentionCaseId" = "retentionCaseId"',
      'UPDATE "RetentionAccessLog" SET "result" = "result"',
      'SELECT 1 FROM "ArchiveJob" LIMIT 1',
      'SELECT 1 FROM "UserAccount" LIMIT 1',
      'SELECT 1 FROM "UserProfileBasics" LIMIT 1',
      'SELECT 1 FROM "SupportTicket" LIMIT 1',
      'SELECT 1 FROM "ReportCase" LIMIT 1',
      'SELECT 1 FROM "AdminAccount" LIMIT 1',
      'SELECT 1 FROM "AdminApprovalRequest" LIMIT 1',
      'SELECT 1 FROM "AdminAuditEvent" LIMIT 1',
    ]) {
      await expect(sandbox.asUser(disclosure, sql), sql).rejects.toThrow(/permission denied/u);
    }
  });

  it('lets dormduri_backoffice append audit rows only with the database clock', async () => {
    const insert = (columns: string, values: string) =>
      sandbox.asUser(
        BACKOFFICE_LOGIN_USERS.runtime,
        `INSERT INTO "AdminAuditEvent" (${columns}) VALUES (${values})`,
      );
    await expect(
      insert(
        '"id", "actorType", "action", "result"',
        `'${randomUUID()}', 'SYSTEM', 'AUDIT_REVIEW', 'SUCCEEDED'`,
      ),
    ).resolves.toBeDefined();
    await expect(
      insert(
        '"id", "occurredAt", "actorType", "action", "result"',
        `'${randomUUID()}', now() - interval '4 years', 'SYSTEM', 'AUDIT_REVIEW', 'SUCCEEDED'`,
      ),
    ).rejects.toThrow(/permission denied/u);
    for (const sql of [
      'UPDATE "AdminAuditEvent" SET "reason" = "reason"',
      'DELETE FROM "AdminAuditEvent"',
    ]) {
      await expect(sandbox.asUser(BACKOFFICE_LOGIN_USERS.runtime, sql), sql).rejects.toThrow(
        /permission denied/u,
      );
    }
  });

  it('gives dormduri_backoffice_retention no audit append and no audit content', async () => {
    for (const sql of [
      `INSERT INTO "AdminAuditEvent" ("id", "actorType", "action", "result") VALUES ('${randomUUID()}', 'SYSTEM', 'LOGIN', 'SUCCEEDED')`,
      'SELECT "reason" FROM "AdminAuditEvent" LIMIT 1',
      'SELECT "metadata" FROM "AdminAuditEvent" LIMIT 1',
      'SELECT "email" FROM "AdminAccount" LIMIT 1',
      'SELECT "tokenHash" FROM "AdminSession" LIMIT 1',
    ]) {
      await expect(sandbox.asUser(BACKOFFICE_LOGIN_USERS.retention, sql), sql).rejects.toThrow(
        /permission denied/u,
      );
    }
  });
});
