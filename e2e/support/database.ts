import { spawnSync } from 'node:child_process';
import path from 'node:path';
import {
  adminDatabaseUrl,
  createE2eDatabase,
  type E2eDatabase,
} from '@backoffice-web/e2e/support/database';

/**
 * One disposable schema for the whole run. The backoffice e2e harness applies the production role bootstrap, every
 * migration and the grant table to it; the user API seed then fills it as the schema owner. The user API and the
 * backoffice API read the same schema, so a version the backoffice publishes is the user API's to serve. The data of
 * the development database (the tables of schema `public`) is not touched; like the backoffice e2e, the role bootstrap
 * sets the production roles, their local passwords and the schema and database default privileges on the admin database.
 */
export const API_DIR = path.resolve(__dirname, '../../apps/api');

export interface CrossAppDatabase extends E2eDatabase {
  /** The schema as its owner for Prisma, which reads `schema` (the user API). */
  readonly ownerUrl: string;
  /** The same for plain `pg` clients (the seed and the spec helpers), which read `options`, not `schema`. */
  readonly ownerPgUrl: string;
}

function schemaUrls(schema: string): { ownerUrl: string; ownerPgUrl: string } {
  const owner = new URL(adminDatabaseUrl());
  owner.searchParams.set('schema', schema);
  const pg = new URL(owner);
  pg.searchParams.set('options', `-c search_path=${schema}`);
  return { ownerUrl: owner.toString(), ownerPgUrl: pg.toString() };
}

/** Runs the user API seed (reference data, fixture users, the Home fixtures and the legal documents). */
export function seedUserData(pgUrl: string, env: NodeJS.ProcessEnv = {}): void {
  const result = spawnSync(process.execPath, ['prisma/seed.js'], {
    cwd: API_DIR,
    env: { ...process.env, ...env, DATABASE_URL: pgUrl, DIRECT_URL: pgUrl },
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`user API seed failed with exit code ${result.status}`);
}

export async function createCrossAppDatabase(): Promise<CrossAppDatabase> {
  const database = await createE2eDatabase();
  const urls = schemaUrls(database.schema);
  try {
    seedUserData(urls.ownerPgUrl);
  } catch (error) {
    await database.drop();
    throw error;
  }
  return Object.assign(database, urls);
}
