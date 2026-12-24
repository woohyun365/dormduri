import { runAuthE2eSql } from './auth-accounts';

/** Runs one statement on the run's schema (global-setup.ts) as its owner and returns the rows. */
export function queryRunSchema<T>(sql: string, values: readonly string[] = []): T[] {
  return JSON.parse(
    runAuthE2eSql(
      `
        import pg from 'pg';
        const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
        try {
          const result = await client.query(process.env.OPS_SQL, JSON.parse(process.env.OPS_SQL_VALUES));
          console.log(JSON.stringify(result.rows));
        } finally {
          await client.end();
        }
      `,
      { OPS_SQL: sql, OPS_SQL_VALUES: JSON.stringify(values) },
    ),
  ) as T[];
}
