import { randomUUID } from 'node:crypto';
import {
  backofficeAcademicGrantResponseSchema,
  backofficeUserDetailResponseSchema,
  type BackofficeAcademicGrantKind,
} from '@repo/shared/backoffice';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  reauthenticate,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  adminDatabaseUrl,
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

const REASON = 'MEMBER_REQUEST';
const KINDS = ['COLLEGE', 'BIRTH_YEAR'] as const;

interface Allowance {
  academicYear: number;
  collegeChangeRemaining: number;
  birthYearCorrectionRemaining: number;
  resetReason: string;
}

/**
 * An operator opens one academic change of a member against real PostgreSQL as `dormduri_backoffice` with the grant table
 * applied (README §11): one transaction holds the audit row, the chance and the member's account change. What the member
 * does with it is in apps/api/test/integration/user/profiles/academic-change-grant.integration.spec.ts.
 */
describe('backoffice academic change grant of a member', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let support: RegisteredOperator;
  let stale: RegisteredOperator;
  let editor: RegisteredOperator;
  let sequence = 0;
  /** Both seasons ended long ago: no season runs or comes while this suite runs. */
  const seasons = { 2024: randomUUID(), 2025: randomUUID() };

  const grantRole = (operator: RegisteredOperator, role: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
      [randomUUID(), operator.accountId, role],
    );
  /** `registered` names the seasons whose registration left a profile copy, `joined` the ones that left none. */
  const member = async (
    options: {
      registered?: (keyof typeof seasons)[];
      joined?: (keyof typeof seasons)[];
      allowance?: Partial<Allowance>;
    } = {},
  ): Promise<string> => {
    sequence += 1;
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized", "emailVerifiedAt")
       VALUES ($1, $2, $2, now())`,
      [id, `granted${sequence}@school.test`],
    );
    const { registered = [], joined = [], allowance } = options;
    for (const year of [...registered, ...joined]) {
      const participantId = randomUUID();
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('SeasonParticipant')} ("id", "seasonId", "userId", "campusCodeSnapshot", "genderSnapshot")
         VALUES ($1, $2, $3, 'CHUNCHEON', 'M')`,
        [participantId, seasons[year], id],
      );
      if (!registered.includes(year)) continue;
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('SeasonParticipantProfileHistory')}
           ("id", "participantId", "seasonId", "nicknameSnapshot", "nicknameNormalizedSnapshot", "intro", "source")
         VALUES ($1, $2, $3, 'nickname', 'nickname', 'intro', 'SEASON_REGISTRATION')`,
        [randomUUID(), participantId, seasons[year]],
      );
    }
    if (allowance) {
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('UserAcademicIdentityChangeAllowance')}
           ("userId", "academicYear", "collegeChangeRemaining", "birthYearCorrectionRemaining", "resetReason")
         VALUES ($1, $2, $3, $4, 'INITIAL_CYCLE_ALLOWANCE')`,
        [
          id,
          allowance.academicYear ?? 2025,
          allowance.collegeChangeRemaining ?? 0,
          allowance.birthYearCorrectionRemaining ?? 0,
        ],
      );
    }
    return id;
  };
  const open = (
    userId: string,
    kind: BackofficeAcademicGrantKind,
    operator = support,
    body: object = { kind, reason: REASON },
  ) => test.http.post(`/users/${userId}/academic-grants`).set(bearer(operator.token)).send(body);
  const giveBasics = (userId: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserProfileBasics')} ("userId", "gender", "campus") VALUES ($1, 'F', 'CHUNCHEON')`,
      [userId],
    );
  const basicsOf = async (userId: string) =>
    (
      await sandbox.admin.query<Record<string, unknown>>(
        `SELECT "gender", "campus", "campusCorrectionRemaining", "genderCorrectionRemaining"
         FROM ${sandbox.table('UserProfileBasics')} WHERE "userId" = $1`,
        [userId],
      )
    ).rows[0] ?? null;
  const allowanceOf = async (userId: string) =>
    (
      await sandbox.admin.query<Allowance>(
        `SELECT "academicYear", "collegeChangeRemaining", "birthYearCorrectionRemaining", "resetReason"
         FROM ${sandbox.table('UserAcademicIdentityChangeAllowance')} WHERE "userId" = $1`,
        [userId],
      )
    ).rows[0] ?? null;
  const recordsOf = async (userId: string) => {
    const audits = await sandbox.admin.query<{ id: string }>(
      `SELECT "id", "actorAccountId", "targetType", "result", "metadata" FROM ${sandbox.table('AdminAuditEvent')}
       WHERE "action" = 'USER_ACADEMIC_GRANT' AND "targetId" = $1 ORDER BY "occurredAt", "id"`,
      [userId],
    );
    const changes = await sandbox.admin.query(
      `SELECT "type", "actorType", "actorUserId", "reason", "metadata", "operatorAuditEventId"
       FROM ${sandbox.table('AccountChangeEvent')} WHERE "userId" = $1 ORDER BY "createdAt", "id"`,
      [userId],
    );
    return { audits: audits.rows, changes: changes.rows };
  };
  const NO_RECORDS = { audits: [], changes: [] };

  /**
   * Runs `requests` while another transaction holds the table of the chances, and lets go once every request waits for
   * it. Each has read the member by then, so they overlap for certain.
   */
  const overlapped = async <T>(
    holder: Client,
    requests: readonly (() => PromiseLike<T>)[],
    chances = 'UserAcademicIdentityChangeAllowance',
  ): Promise<T[]> => {
    await holder.query(`LOCK TABLE ${sandbox.table(chances)} IN SHARE ROW EXCLUSIVE MODE`);
    const answers = Promise.all(requests.map((send) => send()));
    await expect
      .poll(
        async () =>
          (
            await sandbox.admin.query<{ waiting: number }>(
              `SELECT count(*)::int AS "waiting" FROM pg_stat_activity
               WHERE "wait_event_type" = 'Lock' AND "query" LIKE $2
                 AND "query" LIKE $1`,
              [`%${sandbox.schema}%`, `%"${chances}"%`],
            )
          ).rows[0]!.waiting,
        { timeout: 5_000 },
      )
      .toBe(requests.length);
    await holder.query('COMMIT');
    return answers;
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_academic_grant');
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('CampusMaster')} ("code", "nameKo", "isOperated") VALUES ('CHUNCHEON', '춘천캠퍼스', true)
       ON CONFLICT DO NOTHING`,
    );
    for (const [year, id] of Object.entries(seasons)) {
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('Season')}
           ("id", "academicYear", "semester", "name", "preparationStartDate", "matchingStartDate", "seasonEndDate")
         VALUES ($1, $2, 1, 'season', make_date($2, 1, 1), make_date($2, 2, 1), make_date($2, 3, 1))`,
        [id, Number(year)],
      );
    }
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    stale = await inviteOperator(test, owner, 'stale@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await grantRole(support, 'SUPPORT_OPERATOR');
    await grantRole(stale, 'SUPPORT_OPERATOR');
    await grantRole(editor, 'CONTENT_EDITOR');
    await reauthenticate(test, support);
    await reauthenticate(test, editor);
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('opens the college change of a member who used theirs, and records it', async () => {
    const target = await member({ allowance: { academicYear: 2024 } });

    const { body } = await open(target, 'COLLEGE').expect(200);

    // The answer carries the kind and no academic value.
    expect(backofficeAcademicGrantResponseSchema.parse(body)).toEqual({ kind: 'COLLEGE' });
    expect(body).toEqual({ kind: 'COLLEGE' });
    expect(await allowanceOf(target)).toEqual({
      academicYear: 2024,
      collegeChangeRemaining: 1,
      birthYearCorrectionRemaining: 0,
      resetReason: 'OPERATOR_GRANT',
    });
    const records = await recordsOf(target);
    expect(records).toEqual({
      audits: [
        {
          id: expect.any(String) as string,
          actorAccountId: support.accountId,
          targetType: 'USER_ACCOUNT',
          result: 'SUCCEEDED',
          metadata: { kind: 'COLLEGE', reason: REASON },
        },
      ],
      changes: [
        {
          type: 'ACADEMIC_CHANGE_GRANTED',
          actorType: 'ADMIN',
          actorUserId: null,
          reason: null,
          metadata: null,
          operatorAuditEventId: records.audits[0]!.id,
        },
      ],
    });
  });

  it('opens the birth year correction and leaves the college chance as it was', async () => {
    const target = await member({ registered: [2025], allowance: {} });

    const { body } = await open(target, 'BIRTH_YEAR').expect(200);

    expect(body).toEqual({ kind: 'BIRTH_YEAR' });
    expect(await allowanceOf(target)).toEqual({
      academicYear: 2025,
      collegeChangeRemaining: 0,
      birthYearCorrectionRemaining: 1,
      resetReason: 'INITIAL_CYCLE_ALLOWANCE',
    });
    const records = await recordsOf(target);
    expect(records.audits).toMatchObject([{ metadata: { kind: 'BIRTH_YEAR', reason: REASON } }]);
    expect(records.changes).toMatchObject([{ type: 'ACADEMIC_CHANGE_GRANTED' }]);
  });

  it('makes the row of a member without one from the last registered season, with no season running', async () => {
    const target = await member({ registered: [2024], joined: [2025] });

    await open(target, 'BIRTH_YEAR').expect(200);

    expect(await allowanceOf(target)).toEqual({
      academicYear: 2024,
      collegeChangeRemaining: 1,
      birthYearCorrectionRemaining: 1,
      resetReason: 'INITIAL_CYCLE_ALLOWANCE',
    });
    const both = await member({ registered: [2025, 2024] });
    await open(both, 'BIRTH_YEAR').expect(200);
    expect(await allowanceOf(both)).toMatchObject({ academicYear: 2025 });
  });

  it('opens it again once the member used it', async () => {
    const target = await member({ registered: [2025], allowance: {} });
    for (const kind of KINDS) {
      await open(target, kind).expect(200);
      await open(target, kind).expect(409);
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('UserAcademicIdentityChangeAllowance')}
         SET "collegeChangeRemaining" = 0, "birthYearCorrectionRemaining" = 0 WHERE "userId" = $1`,
        [target],
      );
      await open(target, kind).expect(200);
    }
    expect((await recordsOf(target)).changes).toHaveLength(4);
  });

  it.each([
    ['CAMPUS', 'campusCorrectionRemaining'],
    ['GENDER', 'genderCorrectionRemaining'],
  ] as const)(
    'opens the %s correction alone, one at a time and again once it is used',
    async (kind, chance) => {
      const target = await member();
      await giveBasics(target);
      const none = {
        gender: 'F',
        campus: 'CHUNCHEON',
        campusCorrectionRemaining: 0,
        genderCorrectionRemaining: 0,
      };

      const { body } = await open(target, kind).expect(200);

      expect(body).toEqual({ kind });
      expect(await basicsOf(target)).toEqual({ ...none, [chance]: 1 });
      const records = await recordsOf(target);
      expect(records.audits).toMatchObject([{ metadata: { kind, reason: REASON } }]);
      expect(records.changes).toMatchObject([
        {
          type: 'ACADEMIC_CHANGE_GRANTED',
          metadata: null,
          operatorAuditEventId: records.audits[0]!.id,
        },
      ]);

      await open(target, kind).expect(409);
      expect(await recordsOf(target)).toEqual(records);
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('UserProfileBasics')} SET "${chance}" = 0 WHERE "userId" = $1`,
        [target],
      );
      await open(target, kind).expect(200);
    },
  );

  it.each(['CAMPUS', 'GENDER'] as const)(
    'opens one of two overlapping %s corrections, and none for a member who withdrew',
    async (kind) => {
      const target = await member();
      await giveBasics(target);
      const holder = new Client({ connectionString: adminDatabaseUrl() });
      await holder.connect();
      try {
        await holder.query('BEGIN');
        const answers = await overlapped(
          holder,
          [() => open(target, kind), () => open(target, kind)],
          'UserProfileBasics',
        );
        expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
      } finally {
        await holder.end();
      }
      const records = await recordsOf(target);
      expect(records.audits).toHaveLength(1);
      expect(records.changes).toHaveLength(1);

      // A withdrawal deletes the basics, and the chance with them.
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('UserAccount')} SET "deletedAt" = now() WHERE "id" = $1`,
        [target],
      );
      await open(target, kind).expect(409);
      expect(await recordsOf(target)).toEqual(records);
    },
  );

  it.each<[string, BackofficeAcademicGrantKind, Parameters<typeof member>[0]]>([
    ['a college change the member never used', 'COLLEGE', { registered: [2025] }],
    ['a college change that is left', 'COLLEGE', { allowance: { collegeChangeRemaining: 1 } }],
    [
      'a birth year before the first registration',
      'BIRTH_YEAR',
      { joined: [2025], allowance: { collegeChangeRemaining: 1 } },
    ],
    [
      'a birth year correction that is left',
      'BIRTH_YEAR',
      { registered: [2025], allowance: { birthYearCorrectionRemaining: 1 } },
    ],
  ])('refuses %s, and leaves nothing', async (_name, kind, state) => {
    const target = await member(state);
    const before = await allowanceOf(target);

    const { body } = await open(target, kind).expect(409);

    expect(body).toMatchObject({ error: { code: 'conflict' } });
    expect(await allowanceOf(target)).toEqual(before);
    expect(await recordsOf(target)).toEqual(NO_RECORDS);
  });

  it('answers not_found for no member and conflict for a withdrawn one, and leaves nothing', async () => {
    const missing = randomUUID();
    const withdrawn = await member({ registered: [2025], allowance: {} });
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('UserAccount')} SET "deletedAt" = now() WHERE "id" = $1`,
      [withdrawn],
    );
    const before = await allowanceOf(withdrawn);

    for (const kind of KINDS) {
      expect((await open(missing, kind).expect(404)).body).toMatchObject({
        error: { code: 'not_found' },
      });
      expect((await open(withdrawn, kind).expect(409)).body).toMatchObject({
        error: { code: 'conflict' },
      });
    }

    expect(await recordsOf(missing)).toEqual(NO_RECORDS);
    expect(await recordsOf(withdrawn)).toEqual(NO_RECORDS);
    expect(await allowanceOf(withdrawn)).toEqual(before);
  });

  it('refuses without a recent passkey check, without the permission and with a bad request', async () => {
    const target = await member({ allowance: {} });
    const before = await allowanceOf(target);

    const unchecked = await open(target, 'COLLEGE', stale).expect(403);
    expect(unchecked.body).toMatchObject({ error: { code: 'reauthentication_required' } });
    const unpermitted = await open(target, 'COLLEGE', editor).expect(403);
    expect(unpermitted.body).toMatchObject({ error: { code: 'permission_denied' } });
    for (const body of [
      {},
      { kind: 'COLLEGE' },
      { kind: 'NICKNAME', reason: REASON },
      { kind: 'COLLEGE', reason: 'CURIOUS' },
      { kind: 'COLLEGE', reason: REASON, collegeCode: 'CHUNCHEON_NURSING' },
    ]) {
      await open(target, 'COLLEGE', support, body).expect(400);
    }
    await open('not-an-id', 'COLLEGE').expect(404);

    expect(await allowanceOf(target)).toEqual(before);
    expect(await recordsOf(target)).toEqual(NO_RECORDS);
  });

  it('shows the change in the member detail with the audit event of the operator', async () => {
    const target = await member({ allowance: {} });
    await open(target, 'COLLEGE').expect(200);
    const [audit] = (await recordsOf(target)).audits;

    const response = await test.http
      .get(`/users/${target}?purpose=SUPPORT_HANDLING`)
      .set(bearer(support.token))
      .expect(200);

    expect(
      backofficeUserDetailResponseSchema.parse(response.body).accountChanges.items,
    ).toMatchObject([
      { type: 'ACADEMIC_CHANGE_GRANTED', actorType: 'ADMIN', operatorAuditEventId: audit!.id },
    ]);
  });

  it.each<[string, BackofficeAcademicGrantKind, Parameters<typeof member>[0]]>([
    ['college changes', 'COLLEGE', { allowance: {} }],
    ['birth year corrections', 'BIRTH_YEAR', { registered: [2025], allowance: {} }],
    ['birth year corrections that make the row', 'BIRTH_YEAR', { registered: [2025] }],
  ])(
    'opens one of two overlapping %s and answers conflict to the other',
    async (_name, kind, state) => {
      const target = await member(state);
      const holder = new Client({ connectionString: adminDatabaseUrl() });
      await holder.connect();
      try {
        await holder.query('BEGIN');
        const answers = await overlapped(holder, [
          () => open(target, kind),
          () => open(target, kind),
        ]);

        expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
      } finally {
        await holder.end();
      }
      const records = await recordsOf(target);
      expect(records.audits).toHaveLength(1);
      expect(records.changes).toHaveLength(1);
    },
  );

  it.each<[string, BackofficeAcademicGrantKind, Parameters<typeof member>[0]]>([
    ['college change', 'COLLEGE', { allowance: {} }],
    ['birth year correction', 'BIRTH_YEAR', { registered: [2025], allowance: {} }],
    ['birth year correction that makes the row', 'BIRTH_YEAR', { registered: [2025] }],
  ])('leaves no chance behind when a withdrawal overlaps a %s', async (_name, kind, state) => {
    const target = await member(state);
    const withdrawal = new Client({ connectionString: adminDatabaseUrl() });
    await withdrawal.connect();
    try {
      await withdrawal.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
      await withdrawal.query(
        `UPDATE ${sandbox.table('UserAccount')} SET "deletedAt" = now() WHERE "id" = $1`,
        [target],
      );
      await withdrawal.query(
        `DELETE FROM ${sandbox.table('UserAcademicIdentityChangeAllowance')} WHERE "userId" = $1`,
        [target],
      );
      const [answer] = await overlapped(withdrawal, [() => open(target, kind)]);

      expect(answer!.status).toBe(409);
    } finally {
      await withdrawal.end();
    }
    expect(await allowanceOf(target)).toBeNull();
    expect(await recordsOf(target)).toEqual(NO_RECORDS);
  });

  it.each(['AccountChangeEvent', 'AdminAuditEvent'])(
    'opens nothing when %s cannot be written',
    async (table) => {
      const target = await member({ registered: [2025], allowance: {} });
      const before = await allowanceOf(target);
      await sandbox.admin.query(
        `CREATE FUNCTION ${sandbox.table('refuse_insert')}() RETURNS trigger LANGUAGE plpgsql
           AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`,
      );
      await sandbox.admin.query(
        `CREATE TRIGGER "refuse_insert" BEFORE INSERT ON ${sandbox.table(table)}
         FOR EACH ROW EXECUTE FUNCTION ${sandbox.table('refuse_insert')}()`,
      );
      try {
        for (const kind of KINDS) await open(target, kind).expect(500);
      } finally {
        await sandbox.admin.query(`DROP FUNCTION ${sandbox.table('refuse_insert')}() CASCADE`);
      }

      expect(await allowanceOf(target)).toEqual(before);
      expect(await recordsOf(target)).toEqual(NO_RECORDS);
    },
  );
});
