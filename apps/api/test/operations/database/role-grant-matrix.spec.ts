import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DATABASE_POOL_MAX,
  DEFAULT_RETENTION_WORKER_DATABASE_POOL_MAX,
  RUNTIME_LISTEN_CONNECTIONS,
} from '#platform/database/database.config.js';
import {
  COLUMN_CLASSES,
  DATABASE_VIEWS,
  GRANT_PRIVILEGES,
  MANAGED_DATABASE_ROLES,
  readColumnClasses,
  readMigrationViews,
  readPrismaSchemaShape,
  readRoleGrantFile,
  readRoleGrantMatrix,
  ROLE_GRANT_FILES,
  type RoleGrantMatrixRow,
} from '#api-test/support/database/role-grant-inputs.js';

// Prisma migrate가 만드는 기록 table의 열(schema.prisma model이 아니다).
const PRISMA_MIGRATIONS_COLUMNS = [
  'id',
  'checksum',
  'finished_at',
  'migration_name',
  'logs',
  'rolled_back_at',
  'started_at',
  'applied_steps_count',
];

const RRPD_TABLES = [
  'RetainedIdentity',
  'RetainedIdentityHold',
  'RetentionCase',
  'RetainedVaultObject',
  'RetainedVaultObjectHold',
  'RetentionAccessLog',
  'ArchiveJob',
];

// Append-only records: the public API connection writes them and never changes or deletes them.
const APPEND_ONLY_RUNTIME_TABLES = [
  'AuthSecurityEvent',
  'ReportCaseEvent',
  'UserBlockEvent',
  'UserDisplayIdentityNicknameChangeEvent',
  'UserAcademicIdentityChangeEvent',
  'SeasonParticipantLifecycleEvent',
  'ActiveMatchLifecycleEvent',
  'ConversationThreadLifecycleEvent',
];

// Backoffice admin tables (docs/policies/operator-access.md, decision record db.integrity.role-separation). Only the two backoffice roles write them.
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
const ADMIN_CREDENTIAL_TABLES = [
  'AdminPasswordCredential',
  'AdminPasskeyCredential',
  'AdminTotpCredential',
  'AdminRecoveryCode',
];
// Rows the cleanup job removes: 3-year audit and access history, ended auth state after 7 days (data-retention.md DR-R5·DR-R6).
const ADMIN_RETENTION_DELETE_TABLES = [
  'AdminAuditEvent',
  'AdminRoleAssignment',
  'AdminApprovalRequest',
  'AdminSession',
  'AdminWebAuthnChallenge',
  'AdminInvitation',
  'AdminPasswordReset',
];
const USER_API_ROLES = ['app_runtime', 'retention_worker', 'retention_disclosure'] as const;
// Backoffice-owned content tables where backoffice_runtime may delete rows: notices, where an FAQ article is shown, and the
// notes members wrote when leaving, which the owner removes one at a time (data-retention.md DR-R31).
// The article itself stays; every other table outside the admin tables is deleted by retention_worker only.
const BACKOFFICE_CONTENT_TABLES: readonly string[] = [
  'GlobalNotice',
  'SupportFaqPlacement',
  'MemberFeedbackNote',
];
// Hashes of a member's request IP and browser; an operator sees neither (operator-access.md OA-R12).
// "LegalAcceptanceRecord" names the IP hash `ipHash`, and the code request tables `requestIpKey`.
const REQUEST_HASH_COLUMNS = ['requestIpHash', 'ipHash', 'requestIpKey', 'userAgentHash'];

/**
 * Grants the backoffice roles must never get outside the admin tables (decision D-BOF4, operator-access.md
 * OA-R11·OA-R12): RRPD tables, secret class columns, the request IP and browser hashes, deletes outside the backoffice
 * content tables, updates or deletes of append-only records, and any backoffice_retention grant. Inside the admin tables the cases above
 * guard credentials and cleanup. Returns one line per broken row.
 */
function backofficeGrantViolations(
  rows: readonly RoleGrantMatrixRow[],
  classes: readonly { table: string; column: string; columnClass: string }[],
): string[] {
  const secretColumns = (table: string) =>
    classes
      .filter((row) => row.table === table && row.columnClass === 'secret')
      .map((row) => row.column);
  const violations: string[] = [];
  for (const row of rows) {
    if (row.role !== 'backoffice_runtime' && row.role !== 'backoffice_retention') continue;
    if (ADMIN_TABLES.includes(row.table)) continue;
    const label = `${row.table},${row.role},${row.privileges.join(' ')},${row.columns}`;
    if (row.role === 'backoffice_retention')
      violations.push(`retention outside admin tables: ${label}`);
    if (RRPD_TABLES.includes(row.table)) violations.push(`RRPD table: ${label}`);
    const tokens = row.columns === '' ? [] : row.columns.split(/\s+/u);
    const secret = secretColumns(row.table);
    const reachesSecret =
      tokens.length === 0 || tokens.every((token) => token.startsWith('-'))
        ? secret.length > 0 && !tokens.includes('-secret')
        : tokens.some((column) => secret.includes(column));
    if (reachesSecret) violations.push(`secret column: ${label}`);
    // A row without columns or with exclusions only covers every column of its table, and no class excludes these.
    const requestHashes = classes.filter(
      ({ table, column }) => table === row.table && REQUEST_HASH_COLUMNS.includes(column),
    );
    const reachesRequestHash =
      tokens.length === 0 || tokens.every((token) => token.startsWith('-'))
        ? requestHashes.some(({ columnClass }) => !tokens.includes(`-${columnClass}`))
        : tokens.some((column) => REQUEST_HASH_COLUMNS.includes(column));
    if (reachesRequestHash) violations.push(`request hash column: ${label}`);
    if (row.privileges.includes('DELETE') && !BACKOFFICE_CONTENT_TABLES.includes(row.table)) {
      violations.push(`delete outside content tables: ${label}`);
    }
    if (
      APPEND_ONLY_RUNTIME_TABLES.includes(row.table) &&
      (row.privileges.includes('UPDATE') || row.privileges.includes('DELETE'))
    ) {
      violations.push(`append-only record change: ${label}`);
    }
  }
  return violations;
}

/**
 * role-grant-matrix.csv is the one grant table (infra/database/README.md, Grant 표).
 * apply-role-grants.sql and smoke-role-grants.sql both read it; this guard fails when a
 * model is missing, a row is malformed, or a least-privilege or append-only invariant breaks.
 */
describe('DB role grant table', () => {
  const schema = readPrismaSchemaShape();
  const matrix = readRoleGrantMatrix();
  const classes = readColumnClasses();
  const rowsFor = (table: string, role: string) =>
    matrix.filter((row) => row.table === table && row.role === role);
  const privilegesOf = (table: string, role: string) =>
    new Set(rowsFor(table, role).flatMap((row) => row.privileges));
  const describeRow = (row: RoleGrantMatrixRow) =>
    `${row.table},${row.role},${row.privileges.join(' ')},${row.columns}`;

  it('schema.prisma의 모든 model과 _prisma_migrations, migration이 만든 view가 표에 있고 표에만 있는 table은 없다', () => {
    const tables = new Set(matrix.map((row) => row.table));
    const expected = new Set([
      ...schema.models,
      ...Object.keys(DATABASE_VIEWS),
      '_prisma_migrations',
    ]);

    expect(schema.models.length).toBeGreaterThan(0);
    expect([...expected].filter((table) => !tables.has(table))).toEqual([]);
    expect([...tables].filter((table) => !expected.has(table))).toEqual([]);
  });

  it('선언한 view는 migration의 CREATE VIEW와 같고 선언한 열만 낸다', () => {
    const views = readMigrationViews();

    expect([...views.keys()].sort()).toEqual(Object.keys(DATABASE_VIEWS).sort());
    for (const [name, columns] of Object.entries(DATABASE_VIEWS)) {
      const selected = [...(views.get(name) ?? '').matchAll(/AS "(\w+)"/gu)].map(
        (match) => match[1],
      );
      expect(selected, name).toEqual([...columns]);
    }
  });

  it('행마다 role·권한·열 범위가 정한 형식이다', () => {
    const roles = new Set<string>([...MANAGED_DATABASE_ROLES, 'none']);
    const privileges = new Set<string>(GRANT_PRIVILEGES);
    const classNames = new Set<string>(COLUMN_CLASSES);
    const columnsByTable = new Map<string, Set<string>>([
      ['_prisma_migrations', new Set(PRISMA_MIGRATIONS_COLUMNS)],
    ]);
    for (const column of schema.columns) {
      columnsByTable.set(
        column.table,
        (columnsByTable.get(column.table) ?? new Set()).add(column.column),
      );
    }
    const problems: string[] = [];
    const seen = new Set<string>();

    for (const row of matrix) {
      if (!roles.has(row.role)) problems.push(`unknown role: ${describeRow(row)}`);
      if (
        row.role === 'none'
          ? row.privileges.length > 0 || row.columns !== ''
          : row.privileges.length === 0
      ) {
        problems.push(`privileges: ${describeRow(row)}`);
      }
      for (const privilege of row.privileges) {
        if (!privileges.has(privilege)) problems.push(`unknown privilege: ${describeRow(row)}`);
        const scope = `${row.table}|${row.role}|${privilege}|${row.columns === '' ? 'table' : 'columns'}`;
        if (seen.has(scope)) problems.push(`duplicate scope: ${describeRow(row)}`);
        seen.add(scope);
      }
      const tokens = row.columns === '' ? [] : row.columns.split(/\s+/u);
      const exclusions = tokens.filter((token) => token.startsWith('-'));
      if (exclusions.length > 0 && exclusions.length !== tokens.length) {
        problems.push(`mixed columns: ${describeRow(row)}`);
      }
      for (const token of exclusions) {
        if (!classNames.has(token.slice(1))) problems.push(`unknown class: ${describeRow(row)}`);
      }
      for (const token of tokens.filter((value) => !value.startsWith('-'))) {
        if (!columnsByTable.get(row.table)?.has(token))
          problems.push(`unknown column: ${describeRow(row)}`);
      }
    }

    expect(problems).toEqual([]);
  });

  it('runtime은 RRPD payload·식별 복원 table에 권한이 없고 migration 기록은 readiness가 세는 두 열만 읽는다', () => {
    for (const table of RRPD_TABLES.filter((name) => name !== 'RetentionCase')) {
      expect(rowsFor(table, 'app_runtime'), table).toEqual([]);
    }
    // /health/ready counts unfinished migrations that nobody marked rolled back, on the runtime connection
    // (getDatabaseReadiness.sql).
    // Migration names, checksums and logs stay closed (Owner 2026-11-10).
    expect(rowsFor('_prisma_migrations', 'app_runtime').map(describeRow)).toEqual([
      '_prisma_migrations,app_runtime,SELECT,finished_at rolled_back_at',
    ]);
    const readiness = readFileSync(
      path.resolve(process.cwd(), '../../packages/database/prisma/sql/getDatabaseReadiness.sql'),
      'utf8',
    );
    const used = PRISMA_MIGRATIONS_COLUMNS.filter((column) =>
      new RegExp(`\\b${column}\\b`, 'u').test(readiness),
    );
    expect(used).toEqual(['finished_at', 'rolled_back_at']);
    // Report intake records the retention anchor id in its own transaction.
    expect(rowsFor('RetentionCase', 'app_runtime').map(describeRow)).toEqual([
      'RetentionCase,app_runtime,INSERT,',
      'RetentionCase,app_runtime,SELECT,id',
    ]);
  });

  it('감사 table은 append-only이고 3년 폐기만 worker가 행을 지운다', () => {
    for (const table of ['SeasonOperationAuditEvent', 'RetentionAccessLog']) {
      for (const role of MANAGED_DATABASE_ROLES) {
        expect(privilegesOf(table, role).has('UPDATE'), `${table} ${role}`).toBe(false);
        expect(privilegesOf(table, role).has('DELETE'), `${table} ${role}`).toBe(
          role === 'retention_worker',
        );
      }
    }
    expect([...privilegesOf('SeasonOperationAuditEvent', 'app_runtime')].sort()).toEqual([
      'INSERT',
      'SELECT',
    ]);
    expect([...privilegesOf('RetentionAccessLog', 'retention_disclosure')].sort()).toEqual([
      'INSERT',
      'SELECT',
    ]);
  });

  it('공개 요청을 받는 runtime은 기록 table을 고치거나 지우지 못한다', () => {
    for (const table of APPEND_ONLY_RUNTIME_TABLES) {
      expect(rowsFor(table, 'app_runtime').map(describeRow), table).toEqual([
        `${table},app_runtime,SELECT INSERT,`,
      ]);
    }
  });

  it('관리자 table은 백오피스 role 둘만 쓰고 사용자 API credential은 닿지 않는다', () => {
    expect(schema.models.filter((model) => model.startsWith('Admin')).sort()).toEqual(
      [...ADMIN_TABLES].sort(),
    );
    for (const table of ADMIN_TABLES) {
      for (const role of USER_API_ROLES) {
        expect(rowsFor(table, role).map(describeRow), `${table} ${role}`).toEqual([]);
      }
      expect(privilegesOf(table, 'backoffice_runtime').has('SELECT'), table).toBe(true);
    }
  });

  it('관리자 감사는 backoffice_runtime에 append-only이고 폐기·익명화·정리는 backoffice_retention만 한다', () => {
    expect([...privilegesOf('AdminAuditEvent', 'backoffice_runtime')].sort()).toEqual([
      'INSERT',
      'SELECT',
    ]);
    for (const role of MANAGED_DATABASE_ROLES) {
      expect(privilegesOf('AdminAuditEvent', role).has('UPDATE'), role).toBe(false);
      if (role !== 'backoffice_retention') {
        expect(privilegesOf('AdminAuditEvent', role).has('DELETE'), role).toBe(false);
      }
    }

    const retentionRows = rowsFor('AdminAuditEvent', 'backoffice_retention').concat(
      ...ADMIN_TABLES.filter((table) => table !== 'AdminAuditEvent').map((table) =>
        rowsFor(table, 'backoffice_retention'),
      ),
    );
    // Cleanup never writes new rows and never rewrites access history.
    expect(
      retentionRows.filter((row) => row.privileges.includes('INSERT')).map(describeRow),
    ).toEqual([]);
    expect(
      ADMIN_TABLES.filter((table) =>
        privilegesOf(table, 'backoffice_retention').has('DELETE'),
      ).sort(),
    ).toEqual([...ADMIN_RETENTION_DELETE_TABLES].sort());
    // The only UPDATE is the anonymization of a deactivated account (data-retention.md DR-R5).
    expect(
      retentionRows.filter((row) => row.privileges.includes('UPDATE')).map(describeRow),
    ).toEqual([
      'AdminAccount,backoffice_retention,UPDATE,email displayName anonymizedAt updatedAt',
    ]);
    // It reads only the columns its conditions need: no table-level SELECT, no secret or content column.
    const classOf = new Map(classes.map((row) => [`${row.table}.${row.column}`, row.columnClass]));
    const selectRows = retentionRows.filter((row) => row.privileges.includes('SELECT'));
    expect(selectRows.filter((row) => row.columns === '').map(describeRow)).toEqual([]);
    expect(
      selectRows.flatMap((row) =>
        row.columns
          .split(/\s+/u)
          .filter((column) =>
            ['secret', 'content', 'identifier'].includes(
              classOf.get(`${row.table}.${column}`) ?? '',
            ),
          )
          .map((column) => `${row.table}.${column}`),
      ),
    ).toEqual([]);
  });

  it('backoffice_runtime은 감사·권한 내역을 지우지 않고 계정 익명화 열을 고치지 않는다', () => {
    for (const table of ADMIN_TABLES.filter((name) => !ADMIN_CREDENTIAL_TABLES.includes(name))) {
      expect(privilegesOf(table, 'backoffice_runtime').has('DELETE'), table).toBe(false);
    }
    // Deactivation deletes every credential at once (operator-access.md OA-R6).
    for (const table of ADMIN_CREDENTIAL_TABLES) {
      expect(privilegesOf(table, 'backoffice_runtime').has('DELETE'), table).toBe(true);
    }
    const accountUpdate = rowsFor('AdminAccount', 'backoffice_runtime').filter((row) =>
      row.privileges.includes('UPDATE'),
    );
    expect(accountUpdate).toHaveLength(1);
    expect(accountUpdate[0]!.columns, 'column-level UPDATE').not.toBe('');
    for (const column of ['email', 'displayName', 'anonymizedAt']) {
      expect(accountUpdate[0]!.columns.split(/\s+/u), column).not.toContain(column);
    }
  });

  it('게시 판 내용 열은 어느 관리 role도 고치거나 지우지 못하고 legal table 권한은 판 model 범위다', () => {
    // A published version is a public record: only the withdrawal time (and its Prisma @updatedAt) changes.
    const mutableVersionColumns = ['withdrawnAt', 'updatedAt'];
    for (const role of MANAGED_DATABASE_ROLES) {
      expect(privilegesOf('LegalDocumentVersion', role).has('DELETE'), role).toBe(false);
      for (const row of rowsFor('LegalDocumentVersion', role).filter((candidate) =>
        candidate.privileges.includes('UPDATE'),
      )) {
        expect(row.columns, `${role} column-level UPDATE`).not.toBe('');
        expect(
          row.columns.split(/\s+/u).filter((column) => !mutableVersionColumns.includes(column)),
          role,
        ).toEqual([]);
      }
    }
    expect(
      matrix
        .filter((row) =>
          [
            'LegalAcceptanceRecord',
            'LegalDocumentDraft',
            'LegalDocumentVersion',
            'LegalRevisionNotice',
          ].includes(row.table),
        )
        .map(describeRow)
        .sort(),
    ).toEqual(
      [
        'LegalAcceptanceRecord,app_readonly,SELECT,-secret -content',
        'LegalAcceptanceRecord,app_runtime,SELECT INSERT,',
        'LegalDocumentDraft,app_readonly,SELECT,-secret -content',
        'LegalDocumentDraft,backoffice_runtime,SELECT INSERT UPDATE,',
        'LegalDocumentVersion,app_readonly,SELECT,-secret -content',
        'LegalDocumentVersion,app_runtime,SELECT,',
        'LegalDocumentVersion,backoffice_runtime,SELECT INSERT,',
        'LegalDocumentVersion,backoffice_runtime,UPDATE,withdrawnAt updatedAt',
        // The user API writes one revision notice row per version and never changes it.
        'LegalRevisionNotice,app_readonly,SELECT,-secret -content',
        'LegalRevisionNotice,app_runtime,SELECT INSERT,',
      ].sort(),
    );
  });

  it('사람 조회 role은 읽기만 하고 model table에서는 secret·content 열을 뺀다', () => {
    const readonlyRows = matrix.filter((row) => row.role === 'app_readonly');

    expect(
      readonlyRows.flatMap((row) => row.privileges).filter((privilege) => privilege !== 'SELECT'),
    ).toEqual([]);
    // RRPD stays closed to people except the RetentionCase anchor id, which the restore drill
    // counts against the source (Owner 2026-11-08).
    const restoreDrillAnchor = (row: (typeof readonlyRows)[number]) =>
      row.table === 'RetentionCase' && row.columns === 'id';
    expect(readonlyRows.filter((row) => RRPD_TABLES.includes(row.table)).map(describeRow)).toEqual(
      readonlyRows.filter(restoreDrillAnchor).map(describeRow),
    );
    expect(readonlyRows.filter(restoreDrillAnchor)).toHaveLength(1);
    expect(
      readonlyRows
        .filter((row) => row.table !== '_prisma_migrations' && !restoreDrillAnchor(row))
        .filter(
          (row) =>
            !(
              row.columns.split(/\s+/u).includes('-secret') &&
              row.columns.split(/\s+/u).includes('-content')
            ),
        )
        .map(describeRow),
    ).toEqual([]);
    // Every model table except RRPD is readable for operations without secret·content.
    expect(
      schema.models.filter(
        (model) => !RRPD_TABLES.includes(model) && rowsFor(model, 'app_readonly').length === 0,
      ),
    ).toEqual([]);
  });

  it('사용자 API는 FAQ를 읽기만 한다', () => {
    // The backoffice owns FAQ writes; the first copy came with a migration.
    for (const table of ['SupportFaqArticle', 'SupportFaqPlacement']) {
      expect(rowsFor(table, 'app_runtime').map(describeRow)).toEqual([
        `${table},app_runtime,SELECT,`,
      ]);
    }
  });

  it('사용자 API는 공지를 읽기만 하고, 닫기 기록은 읽고 더하기만 한다', () => {
    // The backoffice owns notice writes. A member closes a notice once; the deletion worker removes the rows.
    expect(rowsFor('GlobalNotice', 'app_runtime').map(describeRow)).toEqual([
      'GlobalNotice,app_runtime,SELECT,',
    ]);
    expect(rowsFor('NoticeDismissal', 'app_runtime').map(describeRow)).toEqual([
      'NoticeDismissal,app_runtime,SELECT INSERT,',
    ]);
  });

  it('사용자 API는 보존 요청을 더하기만 하고, 재가입 제한은 대조에 필요한 열만 읽는다', () => {
    // The sweep handles the requests, and the withdrawal writes a block with the worker credential. Why an email is
    // blocked and whose it was stay closed to the role that answers public requests.
    expect(rowsFor('SafetyRetentionRequest', 'app_runtime').map(describeRow)).toEqual([
      'SafetyRetentionRequest,app_runtime,INSERT,',
    ]);
    expect(rowsFor('RegistrationBlock', 'app_runtime').map(describeRow)).toEqual([
      'RegistrationBlock,app_runtime,SELECT,id emailHash blockedUntil',
    ]);
  });

  it('사용자 API는 다시 가입한 계정의 기록을 새로 만들거나 지우지 않고 이은 계정만 적는다', () => {
    // The withdrawal writes the row with the worker credential and the sweep deletes it.
    expect(rowsFor('AccountCarryover', 'app_runtime').map(describeRow)).toEqual([
      'AccountCarryover,app_runtime,SELECT,id emailHash withdrawnUserId currentUserId keepUntil',
      'AccountCarryover,app_runtime,UPDATE,currentUserId linkedAt',
    ]);
  });

  it('사용자 API는 금칙어 사전을 읽기만 하고 닉네임 검토 목록에는 닿지 않는다', () => {
    expect(rowsFor('ModerationTerm', 'app_runtime').map(describeRow)).toEqual([
      'ModerationTerm,app_runtime,SELECT,',
    ]);
    expect(rowsFor('NicknameReviewItem', 'app_runtime')).toEqual([]);
  });

  it('worker·disclosure·backoffice는 정한 범위 밖 권한을 받지 않는다', () => {
    // The worker credential reaches AuthMailOutboxEvent to end a deleted member's queued legal revision notice
    // mails in the deletion transaction and to delete verification mail rows after 90 days (data-retention.md,
    // 탈퇴 시 데이터 처리, DR-R19): it reads the member, kind, status and deadline columns and clears the
    // envelope, and it cannot read the envelope.
    expect(rowsFor('AuthMailOutboxEvent', 'retention_worker').map(describeRow)).toEqual([
      'AuthMailOutboxEvent,retention_worker,SELECT,id targetUserId mailKind status completedAt expiresAt',
      'AuthMailOutboxEvent,retention_worker,UPDATE,status payloadCiphertext payloadIv payloadAuthTag completedAt updatedAt',
      'AuthMailOutboxEvent,retention_worker,DELETE,',
    ]);
    // Disposal tasks pick and delete outside the retained-data tables with the meta columns their conditions read;
    // body columns (support text, report detail, notification payload) stay closed. Child rows follow
    // by cascade, which runs with the owner's rights, so they get no grant.
    expect(
      matrix
        .filter((row) => row.role === 'retention_worker')
        .filter((row) => !RRPD_TABLES.includes(row.table))
        .filter((row) => row.privileges.includes('DELETE') || row.columns !== '')
        .map(describeRow),
    ).toEqual([
      'Season,retention_worker,SELECT,id seasonEndDate',
      'UserDismissedNotice,retention_worker,SELECT,userId',
      'UserDismissedNotice,retention_worker,DELETE,',
      'NoticeDismissal,retention_worker,SELECT,userId',
      'NoticeDismissal,retention_worker,DELETE,',
      'UserBookmark,retention_worker,SELECT,id seasonId',
      'UserBookmark,retention_worker,DELETE,',
      'UserBlock,retention_worker,SELECT,id blockerUserId blockedUserId unblockedAt carriedFromBlockId',
      'UserBlock,retention_worker,DELETE,',
      'ReportCase,retention_worker,SELECT,id reporterUserId targetUserId targetThreadId targetMessageId targetMatchRequestId status closedAt createdAt',
      'ReportCase,retention_worker,DELETE,',
      'Sanction,retention_worker,SELECT,id targetUserId kind endsAt revokedAt createdAt',
      'Sanction,retention_worker,DELETE,',
      'SafetyRetentionRequest,retention_worker,SELECT DELETE,',
      'SafetyRetentionRequest,retention_worker,UPDATE,skippedAt skipReason seasonEndDate',
      'RegistrationBlock,retention_worker,SELECT INSERT DELETE,',
      'RegistrationBlock,retention_worker,UPDATE,reason sanctionId blockedUntil',
      'AccountCarryover,retention_worker,SELECT INSERT DELETE,',
      'MemberFeedbackPeriod,retention_worker,SELECT,id endsOn',
      'MemberFeedbackPeriod,retention_worker,DELETE,',
      'MemberFeedbackNote,retention_worker,SELECT,id periodId',
      'MemberFeedbackNote,retention_worker,DELETE,',
      'ProductMetricCount,retention_worker,SELECT DELETE,',
      'ProductMetricCohort,retention_worker,SELECT DELETE,',
      'ProductMetricPeriod,retention_worker,SELECT DELETE,',
      'SignupAttribution,retention_worker,SELECT DELETE,',
      'ContentMeasure,retention_worker,SELECT,id targetUserId status createdAt',
      'ContentMeasure,retention_worker,DELETE,',
      'SupportTicket,retention_worker,SELECT,id requesterUserId category status closedAt createdAt',
      'SupportTicket,retention_worker,DELETE,',
      'MatchRequest,retention_worker,SELECT,id requesterParticipantId receiverParticipantId createdAt',
      'MatchRequest,retention_worker,DELETE,',
      'ActiveMatch,retention_worker,SELECT,id participantAId participantBId createdFromRequestId createdAt',
      'ActiveMatch,retention_worker,DELETE,',
      'UserNotification,retention_worker,SELECT,id readAt createdAt',
      'UserNotification,retention_worker,DELETE,',
      'NicknameReviewItem,retention_worker,SELECT,userId',
      'NicknameReviewItem,retention_worker,DELETE,',
      'ChatRealtimeOutboxEvent,retention_worker,INSERT DELETE,',
      'ChatRealtimeOutboxEvent,retention_worker,SELECT,id eventType aggregateType aggregateId',
      'AuthMailOutboxEvent,retention_worker,SELECT,id targetUserId mailKind status completedAt expiresAt',
      'AuthMailOutboxEvent,retention_worker,UPDATE,status payloadCiphertext payloadIv payloadAuthTag completedAt updatedAt',
      'AuthMailOutboxEvent,retention_worker,DELETE,',
      'UserAccount,retention_worker,SELECT UPDATE DELETE,',
      'UserPasswordCredential,retention_worker,SELECT DELETE,',
      'UserRecoveryEmail,retention_worker,SELECT DELETE,',
      'UserProfileBasics,retention_worker,SELECT DELETE,',
      'UserAcademicIdentity,retention_worker,SELECT DELETE,',
      'UserAcademicIdentityChangeAllowance,retention_worker,SELECT DELETE,',
      'SeasonParticipant,retention_worker,SELECT DELETE,',
      'SeasonParticipantProfileHistory,retention_worker,SELECT UPDATE DELETE,',
      'SeasonMatchHistoryEntry,retention_worker,SELECT UPDATE DELETE,',
      'ConversationThread,retention_worker,SELECT DELETE,',
      'ConversationThread,retention_worker,UPDATE,bodiesRetainedAt updatedAt',
      'LoginAttempt,retention_worker,SELECT DELETE,',
      'VerificationCode,retention_worker,SELECT DELETE,',
      'VerificationCodeRequestLog,retention_worker,SELECT DELETE,',
      'AuthSession,retention_worker,SELECT UPDATE DELETE,',
      'AuthRealtimeTicket,retention_worker,SELECT DELETE,',
      'AuthSecurityEvent,retention_worker,SELECT DELETE,',
      'SeasonOperationAuditEvent,retention_worker,SELECT,id createdAt',
      'SeasonOperationAuditEvent,retention_worker,DELETE,',
      'DataDisposalRecord,retention_worker,SELECT INSERT UPDATE DELETE,',
    ]);
    // The disposal record holds counts only; people read it for the monthly check.
    expect(rowsFor('DataDisposalRecord', 'app_readonly').map(describeRow)).toEqual([
      'DataDisposalRecord,app_readonly,SELECT,-secret -content',
    ]);
    expect(rowsFor('DataDisposalRecord', 'app_runtime')).toEqual([]);
    // Backoffice roles reach the admin tables; other tables arrive per feature, each adding only the tables, columns and
    // actions its production call sites use (infra/database/README.md, new role step; decision D-BOF4). The next case
    // bounds what any feature may add. The legal feature adds the legal drafts and versions and reads no member; the
    // operations overview and queue collector read the queue state and time columns of reports; the notice feature
    // writes notices and deletes drafts, and never reads who closed one ("NoticeDismissal"); the support feature reads
    // tickets and their messages, moves the state and time columns, and adds messages and member notifications. It reads
    // no notification payload or read time and no mail consent, and deletes none of them; the FAQ feature writes articles
    // and where they are shown, deletes no article, and counts tickets by the article they came from. The member lookup reads only the
    // columns its answer or its conditions name, and the row id Prisma always reads: no request IP or browser hash and no academic value.
    // The code mail lookup reads the same way: no code hash, no mail body and no request IP key. The session end of a member
    // sets the end time of a session and appends the member's two records; it reads no token hash and no device. The
    // academic grant writes the member's chances, and reads which seasons the member registered in and their academic year:
    // no profile, college or birth year of a season.
    // The report feature reads a report with the texts it names, moves its state, appends sanctions, content measures and
    // participation holds, sets the columns they project to (member state, hidden times, a text whose appeal time ran out)
    // and asks the user API for the retained rows. It reads a member's campus, never the gender next to it, to find the
    // season a measure without a report falls in. It takes a sanction or a content measure back by its closing columns
    // only and reads what became of a withdrawal it asked for; it never deletes a record or changes what a sanction was.
    // The member detail reads which accounts one person signed up with again and until when the link is kept, never the
    // email hash that found it. The feedback screen reads the counts and the notes, which name no member, and deletes one note at
    // a time. The product metrics screen reads
    // the totals and the campus, semester and matching start of a season, never the signup source of a member; it adds
    // promotion links and ends them, and deletes none. An operator makes a season and changes its dates and the dormitories it
    // operates: the grant leaves out the override columns, the year and semester of a season that exists, and every delete.
    expect(
      matrix
        .filter((row) => row.role === 'backoffice_runtime' || row.role === 'backoffice_retention')
        .filter((row) => !ADMIN_TABLES.includes(row.table))
        .map(describeRow),
    ).toEqual([
      'Dormitory,backoffice_runtime,SELECT,id campusCode nameKo roomType genderPolicy matchingSupported isActive sortOrder',
      'Season,backoffice_runtime,SELECT,id campusCode academicYear semester name preparationStartDate matchingStartDate matchingEndDate firstRoomSelectionDate residenceStartDate semesterEndDate seasonEndDate updatedAt',
      'Season,backoffice_runtime,INSERT,id campusCode academicYear semester name preparationStartDate matchingStartDate matchingEndDate firstRoomSelectionDate residenceStartDate semesterEndDate seasonEndDate createdAt updatedAt',
      'Season,backoffice_runtime,UPDATE,preparationStartDate matchingStartDate matchingEndDate firstRoomSelectionDate residenceStartDate semesterEndDate seasonEndDate updatedAt',
      'SeasonDormitoryOperation,backoffice_runtime,SELECT INSERT,',
      'SeasonDormitoryOperation,backoffice_runtime,UPDATE,isOperated roomSelectionDate updatedAt',
      'ReportCase,backoffice_runtime,SELECT,id reporterUserId targetType targetId targetUserId targetParticipantId targetThreadId targetMessageId targetMatchRequestId seasonId reason riskTier status detail targetSnapshot receivedAt reviewStartedAt closedAt resolution',
      'ReportCase,backoffice_runtime,UPDATE,status reviewStartedAt closedAt resolution updatedAt',
      'ReportCaseEvent,backoffice_runtime,INSERT,',
      'Sanction,backoffice_runtime,SELECT INSERT,',
      'Sanction,backoffice_runtime,UPDATE,revokedAt revokeReason revokeAuditEventId replacedBySanctionId',
      'SafetyRetentionRequest,backoffice_runtime,SELECT,id kind targetUserId requestedAt skippedAt skipReason seasonEndDate',
      'SafetyRetentionRequest,backoffice_runtime,INSERT,',
      'AccountCarryover,backoffice_runtime,SELECT,withdrawnUserId currentUserId keepUntil',
      'MemberFeedbackPeriod,backoffice_runtime,SELECT,',
      'MemberFeedbackCount,backoffice_runtime,SELECT,',
      'MemberFeedbackNote,backoffice_runtime,SELECT,id periodId body',
      'MemberFeedbackNote,backoffice_runtime,DELETE,',
      'ProductMetricCount,backoffice_runtime,SELECT,',
      'ProductMetricCohort,backoffice_runtime,SELECT,',
      'ProductMetricPeriod,backoffice_runtime,SELECT,',
      'PromotionLink,backoffice_runtime,SELECT INSERT,',
      'PromotionLink,backoffice_runtime,UPDATE,endedAt',
      'ParticipantVisibilityHold,backoffice_runtime,SELECT INSERT,',
      'ParticipantVisibilityHold,backoffice_runtime,UPDATE,releasedAt',
      'ContentMeasure,backoffice_runtime,SELECT INSERT,',
      'ContentMeasure,backoffice_runtime,UPDATE,status closedAt restoreReason restoreAuditEventId',
      'SupportTicket,backoffice_runtime,SELECT,id requesterUserId category subject status relatedEntityId appealCategory lastMessageAt statusChangedAt sourceFaqArticleId appealOutcome appealDecidedAt appealAuditEventId closedAt createdAt',
      'SupportTicket,backoffice_runtime,INSERT,id requesterUserId category subject status relatedEntityId appealCategory emailReplyConsent lastMessageAt statusChangedAt createdAt updatedAt',
      'SupportTicket,backoffice_runtime,UPDATE,status statusChangedAt appealOutcome appealDecidedAt appealAuditEventId closedAt lastMessageAt updatedAt',
      'SupportTicketMessage,backoffice_runtime,SELECT INSERT,',
      'SupportFaqArticle,backoffice_runtime,SELECT INSERT UPDATE,',
      'SupportFaqPlacement,backoffice_runtime,SELECT INSERT UPDATE DELETE,',
      'LegalDocumentVersion,backoffice_runtime,SELECT INSERT,',
      'LegalDocumentVersion,backoffice_runtime,UPDATE,withdrawnAt updatedAt',
      'LegalDocumentDraft,backoffice_runtime,SELECT INSERT UPDATE,',
      'MatchRequest,backoffice_runtime,SELECT,id seasonId requesterParticipantId note noteHiddenAt',
      'MatchRequest,backoffice_runtime,UPDATE,note noteHiddenAt',
      'GlobalNotice,backoffice_runtime,SELECT INSERT UPDATE DELETE,',
      'UserNotification,backoffice_runtime,SELECT,id recipientUserId sourceEventKey',
      'UserNotification,backoffice_runtime,INSERT,',
      'ModerationTerm,backoffice_runtime,SELECT INSERT,',
      'ModerationTerm,backoffice_runtime,UPDATE,matchMode surface isActive updatedAt',
      'NicknameReviewItem,backoffice_runtime,SELECT INSERT,',
      'NicknameReviewItem,backoffice_runtime,UPDATE,status closedAt operatorAuditEventId dismissedIdentityUpdatedAt dismissedTermIds updatedAt',
      'NotificationOutboxEvent,backoffice_runtime,SELECT,id',
      'NotificationOutboxEvent,backoffice_runtime,INSERT,',
      'NotificationMailOutboxEvent,backoffice_runtime,SELECT,id',
      'NotificationMailOutboxEvent,backoffice_runtime,INSERT,',
      'AuthMailOutboxEvent,backoffice_runtime,SELECT,id verificationCodeId status attemptCount providerErrorCategory createdAt completedAt',
      'UserAccount,backoffice_runtime,SELECT,id email emailNormalized emailVerifiedAt status suspendedUntil kind deletedAt createdAt',
      'UserAccount,backoffice_runtime,UPDATE,status suspendedUntil updatedAt',
      'UserProfileBasics,backoffice_runtime,SELECT,userId campus campusCorrectionRemaining genderCorrectionRemaining',
      'UserProfileBasics,backoffice_runtime,UPDATE,campusCorrectionRemaining genderCorrectionRemaining updatedAt',
      'AccountChangeEvent,backoffice_runtime,SELECT,id userId type actorType operatorAuditEventId createdAt',
      'AccountChangeEvent,backoffice_runtime,INSERT,id userId type actorType operatorAuditEventId createdAt',
      'UserDisplayIdentity,backoffice_runtime,SELECT,userId nickname nicknameNormalized updatedAt',
      'UserDisplayIdentity,backoffice_runtime,UPDATE,nickname nicknameNormalized nicknameChangedAt updatedAt',
      'UserAcademicIdentityChangeAllowance,backoffice_runtime,SELECT,userId collegeChangeRemaining birthYearCorrectionRemaining',
      'UserAcademicIdentityChangeAllowance,backoffice_runtime,INSERT,userId academicYear collegeChangeRemaining birthYearCorrectionRemaining resetReason createdAt updatedAt',
      'UserAcademicIdentityChangeAllowance,backoffice_runtime,UPDATE,collegeChangeRemaining birthYearCorrectionRemaining resetReason updatedAt',
      'UserDisplayIdentityNicknameChangeEvent,backoffice_runtime,SELECT,id userId source reason actorType operatorAuditEventId previousNickname previousNicknameNormalized nextNickname nextNicknameNormalized changedAt',
      'UserDisplayIdentityNicknameChangeEvent,backoffice_runtime,INSERT,id userId source reason actorType operatorAuditEventId contentMeasureId previousNickname previousNicknameNormalized nextNickname nextNicknameNormalized seasonProfileSnapshotUpdated changedAt createdAt',
      'UserAcademicIdentityChangeEvent,backoffice_runtime,SELECT,id userId source actorType changedAt',
      'SeasonParticipant,backoffice_runtime,SELECT,id userId seasonId hiddenByAdminAt deactivatedAt',
      'SeasonParticipant,backoffice_runtime,UPDATE,hiddenByAdminAt hiddenReasonCode deactivatedAt updatedAt',
      'SeasonParticipantProfile,backoffice_runtime,SELECT,participantId nicknameNormalizedSnapshot intro introHiddenAt',
      'SeasonParticipantProfile,backoffice_runtime,UPDATE,nicknameSnapshot nicknameNormalizedSnapshot intro introHiddenAt updatedAt',
      'SeasonParticipantProfileHistory,backoffice_runtime,SELECT,id participantId seasonId nicknameNormalizedSnapshot intro introHiddenAt retainedVaultObjectId redactedAt source',
      'SeasonParticipantProfileHistory,backoffice_runtime,UPDATE,nicknameSnapshot nicknameNormalizedSnapshot intro introHiddenAt',
      'SeasonMatchHistoryEntry,backoffice_runtime,SELECT,id counterpartParticipantId counterpartNicknameSnapshot',
      'SeasonMatchHistoryEntry,backoffice_runtime,UPDATE,counterpartNicknameSnapshot updatedAt',
      'ConversationMessage,backoffice_runtime,SELECT,id threadId senderParticipantId body bodyState bodyRetainedAt bodyDisposedAt sentAt deletedAt',
      'LoginAttempt,backoffice_runtime,SELECT,id emailNormalized failureCount lockedUntil lastFailedAt',
      'VerificationCode,backoffice_runtime,SELECT,id subjectKey purpose issuedAt',
      'VerificationCodeRequestLog,backoffice_runtime,SELECT,id subjectKey purpose createdAt',
      'AuthSession,backoffice_runtime,SELECT,id userId revokedAt expiresAt',
      'AuthSession,backoffice_runtime,UPDATE,revokedAt updatedAt',
      'AuthSecurityEvent,backoffice_runtime,SELECT,id type severity targetUserId emailHash createdAt',
      'AuthSecurityEvent,backoffice_runtime,INSERT,id type severity targetUserId metadata createdAt',
    ]);
    expect(
      matrix
        .filter((row) => row.role === 'retention_disclosure')
        .filter((row) => row.privileges.some((privilege) => privilege !== 'SELECT'))
        .map(describeRow),
    ).toEqual([
      'RetentionAccessLog,retention_disclosure,SELECT INSERT,',
      // Holds and their one-year review (OA-R11): a case and its holds, and the due date of the held row. Deletion and
      // the rest of each row stay with the user API worker.
      'RetentionCase,retention_disclosure,SELECT INSERT,',
      'RetentionCase,retention_disclosure,UPDATE,reviewDueAt updatedAt',
      'RetainedIdentity,retention_disclosure,UPDATE,disposeAfter updatedAt',
      'RetainedIdentityHold,retention_disclosure,SELECT INSERT,',
      'RetainedIdentityHold,retention_disclosure,UPDATE,holdReason holdUntil releasedAt releaseReason',
      'RetainedVaultObject,retention_disclosure,UPDATE,disposeAfter updatedAt',
      'RetainedVaultObjectHold,retention_disclosure,SELECT INSERT,',
      'RetainedVaultObjectHold,retention_disclosure,UPDATE,holdReason holdUntil releasedAt releaseReason',
    ]);
    expect(
      matrix
        .filter((row) => row.role === 'retention_disclosure')
        .filter((row) => !RRPD_TABLES.includes(row.table))
        .map(describeRow),
    ).toEqual([]);
  });

  it('backoffice role는 관리자 table 밖에서 RRPD·secret 열·콘텐츠 table 밖 삭제·append-only 기록 변경·정리 role 권한을 받지 않는다', () => {
    expect(backofficeGrantViolations(matrix, classes)).toEqual([]);
  });

  it('backoffice 권한 불변 조건은 금지한 행마다 실패를 낸다', () => {
    const secretTable = classes.find(
      (row) => row.columnClass === 'secret' && !ADMIN_TABLES.includes(row.table),
    )!;
    const forbidden = (table: string, role: string, privileges: string[], columns = '') => ({
      table,
      role,
      privileges,
      columns,
    });
    const cases: [RoleGrantMatrixRow, string][] = [
      [forbidden('RetainedIdentity', 'backoffice_runtime', ['SELECT'], 'id'), 'RRPD table'],
      [
        forbidden(secretTable.table, 'backoffice_runtime', ['SELECT'], secretTable.column),
        'secret column',
      ],
      [forbidden(secretTable.table, 'backoffice_runtime', ['SELECT']), 'secret column'],
      [forbidden(secretTable.table, 'backoffice_runtime', ['SELECT'], '-content'), 'secret column'],
      [
        forbidden('AuthSecurityEvent', 'backoffice_runtime', ['SELECT'], 'id requestIpHash'),
        'request hash column',
      ],
      [
        forbidden('AuthSecurityEvent', 'backoffice_runtime', ['SELECT'], 'userAgentHash'),
        'request hash column',
      ],
      [forbidden('AuthSecurityEvent', 'backoffice_runtime', ['SELECT']), 'request hash column'],
      [
        forbidden('LegalAcceptanceRecord', 'backoffice_runtime', ['SELECT'], 'id ipHash'),
        'request hash column',
      ],
      [
        forbidden('AuthSecurityEvent', 'backoffice_runtime', ['SELECT'], '-secret -content'),
        'request hash column',
      ],
      [
        forbidden(
          'VerificationCodeRequestLog',
          'backoffice_runtime',
          ['SELECT'],
          'id requestIpKey',
        ),
        'request hash column',
      ],
      [
        forbidden('SupportTicket', 'backoffice_runtime', ['DELETE']),
        'delete outside content tables',
      ],
      [
        forbidden('ReportCaseEvent', 'backoffice_runtime', ['UPDATE'], 'id'),
        'append-only record change',
      ],
      [
        forbidden('SupportTicket', 'backoffice_retention', ['SELECT'], 'id'),
        'retention outside admin tables',
      ],
    ];
    for (const [row, kind] of cases) {
      expect(backofficeGrantViolations([row], classes).join('\n'), kind).toContain(`${kind}:`);
    }
    // Allowed shapes pass: a column SELECT without secret columns and an admin table row.
    expect(
      backofficeGrantViolations(
        [
          forbidden(secretTable.table, 'backoffice_runtime', ['SELECT'], '-secret -content'),
          forbidden('AdminAuditEvent', 'backoffice_retention', ['DELETE']),
        ],
        classes,
      ),
    ).toEqual([]);
  });

  it('열 분류가 표의 제외 규칙이 쓰는 모든 table을 덮는다', () => {
    const classifiedTables = new Set(classes.map((row) => row.table));
    expect(
      matrix
        .filter((row) => row.columns.startsWith('-') && !classifiedTables.has(row.table))
        .map(describeRow),
    ).toEqual([]);
  });
});

describe('DB role grant SQL artifacts', () => {
  const bootstrap = readRoleGrantFile(ROLE_GRANT_FILES.bootstrap);
  const defaults = readRoleGrantFile(ROLE_GRANT_FILES.databaseDefaults);
  const defaultsStatements = defaults
    .split('\n')
    .filter((line) => !line.startsWith('--'))
    .join('\n');
  const apply = readRoleGrantFile(ROLE_GRANT_FILES.apply);
  const smoke = readRoleGrantFile(ROLE_GRANT_FILES.smoke);
  const inputs = readRoleGrantFile(ROLE_GRANT_FILES.inputs);

  it('bootstrap은 비밀번호 없이 group role·LOGIN user·membership·접속 상한을 만든다', () => {
    expect(bootstrap).not.toMatch(/\bPASSWORD\b/u);
    for (const role of ['migration_owner', ...MANAGED_DATABASE_ROLES]) {
      expect(bootstrap).toContain(`'${role}'`);
    }
    // LOGIN user, group, CONNECTION LIMIT (infra/database/README.md, Role과 LOGIN user).
    for (const user of [
      "ARRAY['dormduri_migrator', 'migration_owner', '3', 'set']",
      "ARRAY['dormduri_api', 'app_runtime', '16', 'noset']",
      "ARRAY['dormduri_retention_worker', 'retention_worker', '8', 'noset']",
      "ARRAY['dormduri_backoffice', 'backoffice_runtime', '12', 'noset']",
      "ARRAY['dormduri_backoffice_retention', 'backoffice_retention', '4', 'noset']",
      "ARRAY['dormduri_backoffice_disclosure', 'retention_disclosure', '4', 'noset']",
    ]) {
      expect(bootstrap).toContain(user);
    }
    expect(bootstrap).toContain(
      "'ALTER ROLE %I SET role = %L', 'dormduri_migrator', 'migration_owner'",
    );
    expect(bootstrap).toContain("'ALTER ROLE %I SET pgaudit.log = %L', human_user, 'all'");
    expect(bootstrap).toContain("'ALTER ROLE %I SET pgaudit.log = %L', session_user, 'all'");
    expect(bootstrap).toContain("'dormduri_ro_' || alias");
    expect(bootstrap).toContain('GRANT USAGE, CREATE ON SCHEMA %I TO %I WITH GRANT OPTION');
    expect(bootstrap).toContain(
      "'GRANT CREATE ON DATABASE %I TO %I', current_database(), 'migration_owner'",
    );
  });

  it('default privilege는 migration_owner 전역 형태로 PUBLIC 함수 실행만 막는다', () => {
    expect(defaults).toContain(
      'ALTER DEFAULT PRIVILEGES FOR ROLE migration_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;',
    );
    expect(defaultsStatements).not.toMatch(/\bIN SCHEMA\b/u);
    expect(defaultsStatements).not.toMatch(/\bGRANT\b/u);
  });

  it('입력 SQL의 관리 role 목록이 test의 목록과 같다(새 role은 둘에 함께 더한다)', () => {
    const managed = /role_grant_managed_roles\(\)[\s\S]*?SELECT ARRAY\[([^\]]*)\]/u.exec(
      inputs,
    )?.[1];
    expect(managed?.split(',').map((name) => name.trim().replaceAll("'", ''))).toEqual([
      ...MANAGED_DATABASE_ROLES,
    ]);
  });

  it('apply는 입력 검증 뒤 PUBLIC·관리 role 권한을 모두 지우고 표의 권한만 준다', () => {
    expect(apply).toContain('pg_temp.role_grant_input_problems(target_schema)');
    expect(apply).toContain("'REVOKE ALL ON TABLE %I.%I FROM PUBLIC, %s'");
    expect(apply).toContain('pg_temp.role_grant_expected(target_schema)');
    expect(apply).not.toMatch(/GRANT ALL\b/u);
    expect(inputs).toContain("format('relation %s is not in role-grant-matrix.csv'");
    expect(inputs).toContain("format('column %s.%s is not in column-classes.csv'");
    expect(inputs).toContain("format('sequence %s needs a grant rule'");
  });

  it('smoke는 같은 펼침을 읽고 PUBLIC·관리 role·LOGIN user의 table·열 권한을 모두 비교한다', () => {
    expect(smoke).toContain('pg_temp.role_grant_expected(target_schema)');
    expect(smoke).toContain('has_table_privilege(s.subject, r.relation_oid, p.privilege_type)');
    expect(smoke).toContain(
      'has_column_privilege(s.subject, r.relation_oid, a.attnum, p.privilege_type)',
    );
    expect(smoke).toContain(
      "'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'",
    );
    expect(smoke).toContain("pg_has_role(l.subject, o.other_role, 'MEMBER')");
    // PostgreSQL 17+ MAINTAIN, human LOGIN users' memberships, direct grants, default ACL.
    expect(smoke).toContain("ARRAY['MAINTAIN']");
    expect(smoke).toContain('FROM usable_memberships u');
    // LOGIN users without a smoke URL join the table·column comparison by role name.
    expect(inputs).toMatch(/unlisted AS \([\s\S]*HAVING count\(\*\) = 1/u);
    expect(smoke).toContain("format('%s has a direct grant on %s'");
    expect(smoke).toContain("'migration_owner default privileges grant %s on new %s to %s'");
    // Problem lines are compared by text: an aggregate ORDER BY <number> sorts by a constant, not a column.
    for (const source of [smoke, apply, inputs]) {
      expect(source).not.toMatch(/ORDER BY \d+\s*\)/u);
    }
    expect(smoke).toContain('default_transaction_read_only');
  });
});

/**
 * Connection budget (infra/database/README.md, Connection budget, #238): a service LOGIN user's CONNECTION LIMIT is
 * pool × 2 + 2 (old and new container overlap) and a one-off or human user's is pool + 1. The code default pool,
 * the two deploy env examples, the bootstrap SQL and the README Credential boundary table carry the same numbers.
 */
describe('DB connection budget', () => {
  const bootstrap = readRoleGrantFile(ROLE_GRANT_FILES.bootstrap);
  const repoRoot = path.resolve(process.cwd(), '../..');
  const readme = readFileSync(path.join(repoRoot, 'infra/database/README.md'), 'utf8');
  const bootstrapLimit = (user: string): number => {
    const match = new RegExp(
      `ARRAY\\['${user}', '[a-z_]+', '(\\d+)', '(?:set|noset)'\\]`,
      'u',
    ).exec(bootstrap);
    if (!match?.[1]) throw new Error(`no bootstrap row for ${user}`);
    return Number(match[1]);
  };
  const readmeLimit = (user: string): number => {
    const row = readme
      .split('\n')
      .find((line) => line.startsWith('|') && line.includes(`\`${user}\``));
    const cells = row?.split('|').map((cell) => cell.trim());
    const value = cells?.at(-2);
    if (!value || !/^\d+$/u.test(value)) throw new Error(`no README limit for ${user}`);
    return Number(value);
  };
  const envPool = (file: string, key: string): number => {
    const line = readFileSync(path.join(repoRoot, 'infra/user-host/api', file), 'utf8')
      .split('\n')
      .find((entry) => entry.startsWith(`${key}=`));
    if (!line) throw new Error(`${file} has no ${key}`);
    return Number(line.slice(key.length + 1));
  };

  it('service user CONNECTION LIMIT은 (code 기본 pool + pool 밖 연결) × 2 + 2이고 env 예시 둘이 같은 pool을 쓴다', () => {
    // The runtime user also holds the realtime platform LISTEN connection, outside its pool (#1180).
    const pools = [
      ['dormduri_api', 'DATABASE_POOL_MAX', DEFAULT_DATABASE_POOL_MAX, RUNTIME_LISTEN_CONNECTIONS],
      [
        'dormduri_retention_worker',
        'RETENTION_WORKER_DATABASE_POOL_MAX',
        DEFAULT_RETENTION_WORKER_DATABASE_POOL_MAX,
        0,
      ],
    ] as const;
    // Owner 2026-11-09(#238): db.t4g.micro max_connections 78이라 사용자 API runtime pool은 7이었고,
    // 실시간 LISTEN 연결 1을 더하면서 6으로 줄여 합을 그대로 두었다(Owner 2026-12-14, #1180).
    expect(DEFAULT_DATABASE_POOL_MAX).toBe(6);
    expect(RUNTIME_LISTEN_CONNECTIONS).toBe(1);
    for (const [user, key, pool, outsidePool] of pools) {
      expect(bootstrapLimit(user), user).toBe((pool + outsidePool) * 2 + 2);
      for (const file of ['.env.api.example', '.env.api.lightsail.example']) {
        expect(envPool(file, key), `${file} ${key}`).toBe(pool);
      }
    }
  });

  it('README Credential boundary 표의 CONNECTION LIMIT은 bootstrap SQL과 같다', () => {
    for (const user of [
      'dormduri_migrator',
      'dormduri_api',
      'dormduri_retention_worker',
      'dormduri_backoffice',
      'dormduri_backoffice_retention',
      'dormduri_backoffice_disclosure',
    ]) {
      expect(readmeLimit(user), user).toBe(bootstrapLimit(user));
    }
    expect(readme).toMatch(/예약 연결 5/u);
  });

  it('백오피스 user CONNECTION LIMIT은 예산 표 pool × 2 + 2이고 예산 합이 max_connections × 0.6 이하다', () => {
    // The backoffice API pool defaults arrive with apps/backoffice-api; until then the budget table is the source.
    const budgetPools = (label: string): number[] => {
      const row = readme
        .split('\n')
        .find((line) => line.startsWith('|') && line.split('|')[1]?.trim() === label);
      const cell = row?.split('|')[2]?.trim();
      if (!cell || !/^\d+( \/ \d+)*$/u.test(cell)) throw new Error(`no budget row for ${label}`);
      return cell.split(' / ').map(Number);
    };
    const userApi = budgetPools('사용자 API runtime / LISTEN / worker');
    const backoffice = budgetPools('백오피스 API runtime / 정리 / disclosure');
    const [migration] = budgetPools('migration(one-off)');
    const [human] = budgetPools('사람 조회');
    expect(userApi).toEqual([
      DEFAULT_DATABASE_POOL_MAX,
      RUNTIME_LISTEN_CONNECTIONS,
      DEFAULT_RETENTION_WORKER_DATABASE_POOL_MAX,
    ]);
    const [backofficeRuntime, backofficeRetention, backofficeDisclosure] = backoffice as [
      number,
      number,
      number,
    ];
    expect(bootstrapLimit('dormduri_backoffice')).toBe(backofficeRuntime * 2 + 2);
    expect(bootstrapLimit('dormduri_backoffice_retention')).toBe(backofficeRetention * 2 + 2);
    expect(bootstrapLimit('dormduri_backoffice_disclosure')).toBe(backofficeDisclosure * 2 + 2);

    const maxConnections = Number(/`max_connections` (\d+)/u.exec(readme)?.[1]);
    const reserved = Number(/예약 연결 (\d+)/u.exec(readme)?.[1]);
    const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
    const total = (sum(userApi) + sum(backoffice)) * 2 + migration! + human! + reserved;
    expect(maxConnections).toBe(78);
    expect(total).toBe(44);
    expect(total).toBeLessThanOrEqual(maxConnections * 0.6);
  });
});
