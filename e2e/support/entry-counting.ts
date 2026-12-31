import { expect } from '@playwright/test';
import { runAuthE2eSql } from './auth-accounts';
import { USER_API_PORT } from './ports';

/** The rows that let the service count, as the published privacy policy writes them (@repo/product-metrics-contract). */
const TABLE = '주요 보유기간과 파기 기준';
const ROWS = ['가입 경로', '서비스 이용 통계'];

function runSql<T>(body: string, env: Record<string, string> = {}): T {
  return JSON.parse(
    runAuthE2eSql(
      `
        import pg from 'pg';
        const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
        try {
          ${body}
        } finally {
          await client.end();
        }
      `,
      env,
    ),
  ) as T;
}

/**
 * Puts the two rows into the privacy policy in effect of the run's schema, or takes them out. The seeded version has
 * neither, so the service does not count until a journey asks for it. Only the rows change: the version, its dates and the
 * list of versions stay as the other specs read them.
 */
export function writeCountingRows(present: boolean): void {
  const changed = runSql<number>(
    `
      const { rows: [version] } = await client.query(
        \`SELECT id, sections FROM "LegalDocumentVersion"
          WHERE kind = 'PRIVACY_POLICY' AND "withdrawnAt" IS NULL
            AND "effectiveDate" <= (NOW() AT TIME ZONE 'Asia/Seoul')::date
          ORDER BY "effectiveDate" DESC LIMIT 1\`,
      );
      const names = JSON.parse(process.env.ROWS);
      const table = version.sections.find((s) => s.type === 'table' && s.caption === process.env.TABLE);
      table.rows = table.rows.filter(([name]) => !names.includes(name));
      if (process.env.PRESENT === '1') table.rows.push(...names.map((name) => [name, name]));
      const result = await client.query('UPDATE "LegalDocumentVersion" SET sections = $2 WHERE id = $1', [
        version.id,
        JSON.stringify(version.sections),
      ]);
      console.log(JSON.stringify(result.rowCount));
    `,
    { TABLE, ROWS: JSON.stringify(ROWS), PRESENT: present ? '1' : '0' },
  );
  expect(changed, 'one privacy policy is in effect').toBe(1);
}

/** Waits until the user API counts: it keeps its last answer for a minute. The signals it asks with are of `OTHER`. */
export async function waitForCounting(): Promise<void> {
  await expect
    .poll(
      async () => {
        const response = await fetch(`http://127.0.0.1:${USER_API_PORT}/api/entry/signals`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'visited',
            entryPage: 'OTHER',
            channel: 'OTHER',
            linkId: null,
          }),
        });
        return ((await response.json()) as { counted?: boolean }).counted;
      },
      { message: 'the user API counts', timeout: 75_000, intervals: [1_000, 5_000] },
    )
    .toBe(true);
}

/** How often each step was counted for a channel, over every day of the run. */
export function countsOfChannel(channel: string): Record<string, number> {
  return runSql(
    `
      const { rows } = await client.query(
        \`SELECT metric, SUM(count)::int AS n FROM "ProductMetricCount"
          WHERE axis = 'CHANNEL' AND value = $1 GROUP BY metric\`,
        [process.env.CHANNEL],
      );
      console.log(JSON.stringify(Object.fromEntries(rows.map(({ metric, n }) => [metric, n]))));
    `,
    { CHANNEL: channel },
  );
}

/** Where the service keeps that a member came from; null when it keeps nothing. */
export function signupSourceOf(email: string): { channel: string; entryPage: string } | null {
  return runSql(
    `
      const { rows: [row] } = await client.query(
        \`SELECT s.channel, s."entryPage" FROM "SignupAttribution" s
          JOIN "UserAccount" a ON a.id = s."userId" WHERE a."emailNormalized" = $1\`,
        [process.env.EMAIL],
      );
      console.log(JSON.stringify(row ?? null));
    `,
    { EMAIL: email },
  );
}
