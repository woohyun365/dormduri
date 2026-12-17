import 'dotenv/config';
import pg from 'pg';
import { REFERENCE_SEED_LOCK_KEY } from './reference-seed-lock.js';

const { Client } = pg;

const LOCAL_DATABASE_URL =
  'postgresql://dormduri_dev:dormduri_dev_password@localhost:5432/dormduri?schema=public';

function resolveReferenceSeedDatabaseUrl() {
  const configuredUrl = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (configuredUrl) {
    return configuredUrl;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('DIRECT_URL or DATABASE_URL is required for production reference seeding.');
  }

  return LOCAL_DATABASE_URL;
}

export async function runReferenceSeed(seedName, seedReferenceData) {
  const client = new Client({
    connectionString: resolveReferenceSeedDatabaseUrl(),
    application_name: `dormduri-reference-seed:${seedName}`,
  });

  await client.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [REFERENCE_SEED_LOCK_KEY]);
    const summary = await seedReferenceData(client);
    await client.query('COMMIT');
    console.info(`[reference-seed] ${seedName} completed`, summary);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}
