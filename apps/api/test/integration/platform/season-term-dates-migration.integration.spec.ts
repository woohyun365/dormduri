import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { INTEGRATION_ADMIN_DATABASE_URL_ENV } from '#api-test/integration/_support/integration-db-roles.js';

const MIGRATIONS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../packages/database/prisma/migrations',
);
const MIGRATION_SUFFIX = '_season_term_dates';

const migrationNames = readdirSync(MIGRATIONS_DIR)
  .filter((name) => /^\d+_/u.test(name))
  .sort();
const readMigration = (name: string) =>
  readFileSync(path.join(MIGRATIONS_DIR, name, 'migration.sql'), 'utf8');

/** The statements of the migration. It holds no function body, so a semicolon at a line end closes a statement. */
function termDateStatements(): string[] {
  const name = migrationNames.find((candidate) => candidate.endsWith(MIGRATION_SUFFIX));
  if (!name) throw new Error(`no migration ends with ${MIGRATION_SUFFIX}`);
  return readMigration(name)
    .replace(/^--.*$/gmu, '')
    .split(/;\s*$/mu)
    .map((statement) => statement.trim())
    .filter((statement) => statement !== '');
}

/** A schema as it was before the migration, so each case can put its own rows in first. */
async function createEarlierSchema() {
  const url = process.env[INTEGRATION_ADMIN_DATABASE_URL_ENV] ?? process.env.DATABASE_URL;
  if (!url) throw new Error('the integration admin database URL is required');
  const schema = `season_term_dates_${randomUUID().replaceAll('-', '')}`;
  const connect = async () => {
    const client = new Client({ connectionString: url });
    await client.connect();
    await client.query(`SET search_path TO "${schema}"`);
    return client;
  };
  const admin = await connect();
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const target = migrationNames.findIndex((name) => name.endsWith(MIGRATION_SUFFIX));
  for (const name of target === -1 ? migrationNames : migrationNames.slice(0, target)) {
    await admin.query(readMigration(name));
  }
  return {
    admin,
    /** Sends the statements one by one and drops the connection at the first error, as `prisma migrate deploy` does. */
    async migrate() {
      const client = await connect();
      try {
        for (const statement of termDateStatements()) await client.query(statement);
      } finally {
        await client.end();
      }
    },
    async drop() {
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    },
  };
}

type EarlierSchema = Awaited<ReturnType<typeof createEarlierSchema>>;

interface SeasonRow {
  id: string;
  campus?: 'CHUNCHEON' | 'SAMCHEOK';
  year?: number;
  preparation: string;
  matching: string;
  end: string;
  /** Room selection day by dormitory; `false` marks one that is not operated. */
  dormitories: readonly (readonly [day: string, isOperated: boolean])[];
}

const MATCHING_TERM: SeasonRow = {
  id: 'matching-term',
  preparation: '2026-01-01',
  matching: '2026-01-28',
  end: '2026-02-28',
  dormitories: [
    ['2026-02-11', true],
    ['2026-02-12', true],
    ['2026-02-20', false],
  ],
};

async function insertSeason(client: Client, season: SeasonRow) {
  const campus = season.campus ?? 'CHUNCHEON';
  await client.query(
    `INSERT INTO "CampusMaster" ("code", "nameKo", "isOperated") VALUES ($1::"Campus", 'campus', true)
     ON CONFLICT DO NOTHING`,
    [campus],
  );
  await client.query(
    `INSERT INTO "Season" ("id", "campusCode", "academicYear", "semester", "name", "preparationStartDate", "matchingStartDate", "seasonEndDate")
     VALUES ($1, $2::"Campus", $3, 1, $1, $4, $5, $6)`,
    [season.id, campus, season.year ?? 2026, season.preparation, season.matching, season.end],
  );
  for (const [index, [day, isOperated]] of season.dormitories.entries()) {
    const dormitoryId = `${season.id}-${index}`;
    await client.query(
      `INSERT INTO "Dormitory" ("id", "campusCode", "nameKo", "roomType", "genderPolicy") VALUES ($1, $2::"Campus", $1, 2, 'BOTH')`,
      [dormitoryId, campus],
    );
    await client.query(
      `INSERT INTO "SeasonDormitoryOperation" ("seasonId", "dormitoryId", "isOperated", "roomSelectionDate") VALUES ($1, $2, $3, $4)`,
      [season.id, dormitoryId, isOperated, day],
    );
  }
}

/** Everything the migration touches: columns, constraints and indexes, enum values, and the season rows. */
async function describeSchema(client: Client) {
  const { rows } = await client.query(
    `SELECT
       (SELECT json_agg(table_name || '.' || column_name ORDER BY table_name, ordinal_position) FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name IN ('Season', 'GlobalNotice')) AS columns,
       (SELECT json_agg(conname ORDER BY conname) FROM pg_constraint
         WHERE connamespace = current_schema()::regnamespace) AS constraints,
       (SELECT json_agg(indexname ORDER BY indexname) FROM pg_indexes WHERE schemaname = current_schema()) AS indexes,
       (SELECT json_agg(enumlabel ORDER BY enumtypid, enumsortorder) FROM pg_enum
         WHERE enumtypid IN ('"AdminAuditAction"'::regtype, '"AdminAuditTargetType"'::regtype)) AS labels,
       (SELECT json_agg(s ORDER BY s."id") FROM "Season" s) AS seasons`,
  );
  return rows[0] as Record<string, unknown>;
}

describe('season term dates migration', () => {
  describe('rows it cannot fill', () => {
    let schema: EarlierSchema;

    beforeAll(async () => {
      schema = await createEarlierSchema();
    });
    afterEach(async () => {
      await schema.admin.query('TRUNCATE "CampusMaster" CASCADE');
    });
    afterAll(async () => {
      await schema?.drop();
    });

    it.each<[string, RegExp, SeasonRow[]]>([
      [
        'no operated dormitory',
        /Season_term_dates_check/u,
        [{ ...MATCHING_TERM, dormitories: [['2026-02-12', false]] }],
      ],
      [
        'a last room selection day before matching starts',
        /Season_matching_dates_check/u,
        [{ ...MATCHING_TERM, dormitories: [['2026-01-27', true]] }],
      ],
      [
        'a season that ends the day after the last room selection day',
        /Season_term_dates_check/u,
        [{ ...MATCHING_TERM, end: '2026-02-13' }],
      ],
      [
        'two seasons of a campus that start preparing on one day',
        /Season_campusCode_preparationStartDate_key/u,
        [MATCHING_TERM, { ...MATCHING_TERM, id: 'same-start', year: 2027 }],
      ],
    ])('fails on %s and changes nothing', async (_name, reason, seasons) => {
      for (const season of seasons) await insertSeason(schema.admin, season);
      const before = await describeSchema(schema.admin);

      await expect(schema.migrate()).rejects.toThrow(reason);

      expect(await describeSchema(schema.admin)).toEqual(before);
    });
  });

  describe('a database it can fill', () => {
    let schema: EarlierSchema;
    const dates = (id: string) =>
      schema.admin
        .query(
          `SELECT "matchingEndDate"::text AS matching, "firstRoomSelectionDate"::text AS room,
                  "residenceStartDate"::text AS residence, "semesterEndDate"::text AS semester
           FROM "Season" WHERE "id" = $1`,
          [id],
        )
        .then(({ rows }) => rows[0] as unknown);

    beforeAll(async () => {
      schema = await createEarlierSchema();
      await insertSeason(schema.admin, MATCHING_TERM);
      await insertSeason(schema.admin, {
        ...MATCHING_TERM,
        id: 'other-campus',
        campus: 'SAMCHEOK',
        dormitories: [['2026-02-05', true]],
      });
      await schema.admin.query(
        `INSERT INTO "GlobalNotice" ("id", "title", "summary", "body") VALUES ('earlier', 't', 's', 'b')`,
      );
      await schema.migrate();
    });
    afterAll(async () => {
      await schema?.drop();
    });

    it('fills each season from its last operated room selection day and its end', async () => {
      expect(await dates('matching-term')).toEqual({
        matching: '2026-02-12',
        room: null,
        residence: '2026-02-13',
        semester: '2026-02-28',
      });
      expect(await dates('other-campus')).toEqual({
        matching: '2026-02-05',
        room: null,
        residence: '2026-02-06',
        semester: '2026-02-28',
      });
    });

    it('keeps earlier notices off the home, and a writer that does not know the column too', async () => {
      await schema.admin.query(
        `INSERT INTO "GlobalNotice" ("id", "title", "summary", "body") VALUES ('later', 't', 's', 'b')`,
      );
      const { rows } = await schema.admin.query(
        'SELECT "id", "showsOnHome" FROM "GlobalNotice" ORDER BY "id"',
      );
      expect(rows).toEqual([
        { id: 'earlier', showsOnHome: false },
        { id: 'later', showsOnHome: false },
      ]);
      await expect(
        schema.admin.query('UPDATE "GlobalNotice" SET "showsOnHome" = NULL'),
      ).rejects.toThrow(/null value/u);
    });

    it('adds the audit values of a season', async () => {
      const { rows } = await schema.admin.query(
        `SELECT 'SEASON_CREATE'::"AdminAuditAction"::text AS made, 'SEASON_UPDATE'::"AdminAuditAction"::text AS changed,
                'SEASON'::"AdminAuditTargetType"::text AS target`,
      );
      expect(rows).toEqual([{ made: 'SEASON_CREATE', changed: 'SEASON_UPDATE', target: 'SEASON' }]);
    });

    type Dates = readonly [
      preparation: string,
      matchingStart: string,
      matchingEnd: string | null,
      firstRoom: string | null,
      residence: string | null,
      semesterEnd: string | null,
    ];
    let year = 2030;
    const insertTerm = (dates: Dates) =>
      schema.admin.query(
        `INSERT INTO "Season" ("id", "campusCode", "academicYear", "semester", "name", "seasonEndDate",
           "preparationStartDate", "matchingStartDate", "matchingEndDate", "firstRoomSelectionDate", "residenceStartDate", "semesterEndDate")
         VALUES ($1, 'CHUNCHEON', $2, 1, 'term', '2027-08-31', $3, $4, $5, $6, $7, $8)`,
        [randomUUID(), (year += 1), ...dates],
      );

    it.each<[string, Dates]>([
      [
        'no new date, as the earlier code writes',
        ['2027-01-11', '2027-01-26', null, null, null, null],
      ],
      [
        'a term with matching',
        ['2027-01-12', '2027-01-26', '2027-02-16', '2027-02-12', '2027-02-27', '2027-08-31'],
      ],
      [
        'a term without matching',
        ['2027-01-13', '2027-02-26', null, null, '2027-02-27', '2027-08-31'],
      ],
    ])('accepts %s', async (_name, dates) => {
      await expect(insertTerm(dates)).resolves.toBeDefined();
    });

    it.each<[string, RegExp, Dates]>([
      [
        'preparation after matching starts',
        /Season_matching_dates_check/u,
        ['2027-01-27', '2027-01-26', '2027-02-16', null, '2027-02-27', '2027-08-31'],
      ],
      [
        'matching that starts after it ends',
        /Season_matching_dates_check/u,
        ['2027-01-14', '2027-02-17', '2027-02-16', null, '2027-02-27', '2027-08-31'],
      ],
      [
        'matching that ends on the first day of residence',
        /Season_matching_dates_check/u,
        ['2027-01-14', '2027-01-26', '2027-02-27', null, '2027-02-27', '2027-08-31'],
      ],
      [
        'residence that starts on the last day of the semester',
        /Season_term_dates_check/u,
        ['2027-01-14', '2027-01-26', '2027-02-16', null, '2027-08-31', '2027-08-31'],
      ],
      [
        'a first room selection day after matching ends',
        /Season_first_room_selection_check/u,
        ['2027-01-14', '2027-01-26', '2027-02-16', '2027-02-17', '2027-02-27', '2027-08-31'],
      ],
      [
        'an end of matching without residence and semester dates',
        /Season_term_dates_check/u,
        ['2027-01-14', '2027-01-26', '2027-02-16', null, null, null],
      ],
      [
        'a term without matching that starts preparing on the first day of residence',
        /Season_term_dates_check/u,
        ['2027-02-27', '2027-02-26', null, null, '2027-02-27', '2027-08-31'],
      ],
      [
        'a first room selection day before matching starts',
        /Season_first_room_selection_check/u,
        ['2027-01-14', '2027-01-26', '2027-02-16', '2027-01-25', '2027-02-27', '2027-08-31'],
      ],
      [
        'a first room selection day without matching',
        /Season_first_room_selection_check/u,
        ['2027-01-14', '2027-02-26', null, '2027-02-12', '2027-02-27', '2027-08-31'],
      ],
      [
        'residence without the last day of the semester',
        /Season_term_dates_check/u,
        ['2027-01-14', '2027-02-26', null, null, '2027-02-27', null],
      ],
    ])('refuses %s', async (_name, reason, dates) => {
      await expect(insertTerm(dates)).rejects.toThrow(reason);
    });
  });
});
