import { expect } from '@playwright/test';
import { runAuthE2eSql } from './auth-accounts';

/** A date as the backoffice and the reconsent gate read it: the calendar day in Korea (KST). */
export function kstDate(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(at);
}

/** The KST calendar day `days` after `date` (YYYY-MM-DD). */
export function addKstDays(date: string, days: number): string {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

/**
 * Stands in for the days a published reconsent version waits: the one terms of service version that asks for consent
 * and is still scheduled gets today's (KST) effective date in the run's schema (global-setup.ts makes the schema for
 * this run only). The reconsent gate reads the published versions straight from the database and compares their
 * effective date with today; the user API does not read the stored content digest, which keeps the date it was
 * approved with.
 */
export function bringReconsentVersionIntoEffect(): void {
  const moved = JSON.parse(
    runAuthE2eSql(
      `
        import pg from 'pg';
        const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
        try {
          const result = await client.query(
            \`UPDATE "LegalDocumentVersion"
                SET "effectiveDate" = (NOW() AT TIME ZONE 'Asia/Seoul')::date
              WHERE kind = 'TERMS_OF_SERVICE'
                AND "consentRequired"
                AND "withdrawnAt" IS NULL
                AND "effectiveDate" > (NOW() AT TIME ZONE 'Asia/Seoul')::date
              RETURNING id\`,
          );
          console.log(JSON.stringify(result.rowCount));
        } finally {
          await client.end();
        }
      `,
      {},
    ),
  ) as number;
  expect(moved, 'one scheduled terms of service version asks for consent').toBe(1);
}
