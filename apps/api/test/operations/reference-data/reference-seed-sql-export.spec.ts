import { COLLEGE_CATALOG } from '@repo/profile-contract';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- production seed modules are plain JS and imported for architecture coverage
import { REFERENCE_SEED_LOCK_KEY } from '../../../prisma/seeds/reference/common/reference-seed-lock.js';
import {
  buildReferenceSeedSql,
  createRecordingClient,
  renderReferenceSeedSql,
  sqlLiteral,
  // @ts-expect-error -- production seed modules are plain JS and imported for architecture coverage
} from '../../../prisma/seeds/reference/export-sql.js';
// @ts-expect-error -- production seed modules are plain JS and imported for architecture coverage
import { seedAllReferenceData } from '../../../prisma/seeds/reference/seed-all-reference-data.js';

type RecordedQuery = { text: string; values: unknown[] };

describe('reference seed SQL export (migrate image reference 단계)', () => {
  it('로컬 seed와 같은 query·값을 같은 순서로 옮기고 매번 같은 SQL을 만든다', async () => {
    const recorder = createRecordingClient();
    const summary = await seedAllReferenceData(recorder);
    const queryCount: number = recorder.queries.length;
    const first = await buildReferenceSeedSql();
    const second = await buildReferenceSeedSql();

    expect(first.sql).toBe(second.sql);
    expect(first.summary).toEqual(summary);
    expect(first.statements).toBe(queryCount);
    expect(first.sql).toBe(renderReferenceSeedSql(recorder.queries));
    expect(first.sql.match(/^EXECUTE /gmu)).toHaveLength(queryCount);
  });

  it('한 transaction 안에서 로컬 seed와 같은 advisory lock을 잡은 뒤 표준 문자열 literal로 적용한다', async () => {
    const { sql }: { sql: string } = await buildReferenceSeedSql();
    const lines = sql.split('\n');

    expect(lines.slice(2, 4)).toEqual([
      'SET LOCAL standard_conforming_strings = on;',
      `SELECT pg_advisory_xact_lock(hashtext('${REFERENCE_SEED_LOCK_KEY}'));`,
    ]);
    expect(sql).not.toMatch(/^\s*(BEGIN|COMMIT|ROLLBACK)\b/imu);
    expect(sql).not.toMatch(/\b(DELETE FROM|TRUNCATE|DROP )/u);
    const prepared = [...sql.matchAll(/^PREPARE (reference_seed_\d+) AS$/gmu)].map((m) => m[1]);
    const deallocated = [...sql.matchAll(/^DEALLOCATE (reference_seed_\d+);$/gmu)].map((m) => m[1]);
    expect(deallocated).toEqual(prepared);
  });

  it('단과대 catalog(contract package) 전체가 CollegeMaster upsert로 들어간다', async () => {
    const recorder = createRecordingClient();
    await seedAllReferenceData(recorder);
    const collegeUpserts = (recorder.queries as RecordedQuery[]).filter(
      ({ text }) =>
        text.includes('INSERT INTO "CollegeMaster"') && text.includes('ON CONFLICT (code)'),
    );

    expect(collegeUpserts.map(({ values }) => values[0])).toEqual(
      COLLEGE_CATALOG.map((college) => college.code),
    );
    const { sql } = await buildReferenceSeedSql();
    expect(sql).toMatch(/^EXECUTE reference_seed_\d+\('CHUNCHEON_IT', 'CHUNCHEON', /mu);
  });

  it('값은 node-postgres가 보내는 text 꼴의 SQL literal이 되고 지원하지 않는 값은 거부한다', () => {
    expect(sqlLiteral("O'Neil")).toBe("'O''Neil'");
    expect(sqlLiteral('back\\slash')).toBe("'back\\slash'");
    expect(sqlLiteral(true)).toBe("'true'");
    expect(sqlLiteral(false)).toBe("'false'");
    expect(sqlLiteral(12)).toBe("'12'");
    expect(sqlLiteral(null)).toBe('NULL');
    expect(sqlLiteral(['a', 'b"c', "d'e", 'f\\g'])).toBe(`'{"a","b\\"c","d''e","f\\\\g"}'`);
    expect(sqlLiteral([])).toBe("'{}'");
    expect(() => {
      sqlLiteral('nul\0');
    }).toThrow('NUL');
    expect(() => {
      sqlLiteral(Number.NaN);
    }).toThrow('finite');
    expect(() => {
      sqlLiteral([1]);
    }).toThrow('strings');
    expect(() => {
      sqlLiteral({ key: 'value' });
    }).toThrow('unsupported');
  });

  it('끝 세미콜론이 든 query나 결과 행을 읽는 seed는 SQL로 옮기지 않는다', async () => {
    const recorder = createRecordingClient();
    await expect(recorder.query('SELECT 1;', [])).rejects.toThrow('single statement');
    const result = await recorder.query('SELECT 1', []);
    expect(() => {
      void result.rows;
    }).toThrow('cannot read query result rows');
  });
});
