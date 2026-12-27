import { expect, test } from '@playwright/test';
import { startBackofficeApi, type BackofficeApi } from './support/api-server';
import { createE2eDatabase, type E2eDatabase } from './support/database';
import { createOperators, OPERATOR_FIXTURES, type SeededOperator } from './support/operators';

/**
 * The seed operator helper (support/operators.ts) on its own disposable database and API, so the ordered flow keeps
 * the run's bootstrap code. Each operator's session holds exactly its role's permissions (D-BOF2).
 */
const PORT = Number(process.env.BACKOFFICE_E2E_OPERATOR_API_PORT ?? 4312);

const CONTENT = [
  'admin:notice:edit',
  'admin:notice:publish',
  'admin:faq:edit',
  'admin:faq:publish',
];
const SUPPORT = [
  'admin:operations:read',
  'admin:support:read',
  'admin:support:reply',
  'admin:report:read',
  'admin:report:decide',
  'admin:appeal:decide',
  'admin:sanction:decide',
  'admin:user:read',
  'admin:user:session-end',
  'admin:user:nickname-enforce',
  'admin:user:academic-grant',
  'admin:moderation:term-write',
  'admin:moderation:nickname-review',
  'admin:feedback:read',
];

let database: E2eDatabase | undefined;
let api: BackofficeApi | undefined;
let operators: Record<string, SeededOperator>;

test.beforeAll(async () => {
  // Three steps in one hook: the database, the API (up to 30 seconds by itself) and the operators.
  test.setTimeout(120_000);
  database = await createE2eDatabase();
  api = await startBackofficeApi(database, {
    port: PORT,
    owner: { email: OPERATOR_FIXTURES[0].email, displayName: OPERATOR_FIXTURES[0].key },
  });
  operators = await createOperators(`http://127.0.0.1:${PORT}`, api.bootstrapCode);
});

test.afterAll(async () => {
  await api?.stop();
  await database?.drop();
});

test('the seed helper makes the four operators, each holding only its role bundle', async () => {
  const sessionOf = async (operator: SeededOperator) => {
    const response = await fetch(`http://127.0.0.1:${PORT}/auth/session`, {
      headers: { Authorization: `Bearer ${operator.token}` },
    });
    expect(response.status, operator.key).toBe(200);
    return (await response.json()) as { roles: string[]; permissions: string[] };
  };
  const owner = await sessionOf(operators['operator-owner']!);
  expect(owner.roles).toEqual(['OWNER']);
  for (const permission of [...CONTENT, ...SUPPORT]) {
    expect(owner.permissions).toContain(permission);
  }
  const content = await sessionOf(operators['operator-content']!);
  expect(content).toMatchObject({ roles: ['CONTENT_EDITOR'], permissions: [...CONTENT].sort() });
  const support = await sessionOf(operators['operator-support']!);
  expect(support).toMatchObject({ roles: ['SUPPORT_OPERATOR'], permissions: [...SUPPORT].sort() });
  const none = await sessionOf(operators['operator-no-permission']!);
  expect(none).toMatchObject({ roles: ['AUDITOR'], permissions: ['admin:audit:read'] });
});

test('the seed retention officer looks up and exports retained data and decides nothing', async () => {
  const response = await fetch(`http://127.0.0.1:${PORT}/auth/session`, {
    headers: { Authorization: `Bearer ${operators['operator-retention']!.token}` },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    roles: ['RETENTION_OFFICER'],
    permissions: [
      'admin:restricted:retained-vault-export',
      'admin:restricted:retained-vault-read',
      'admin:restricted:retention-hold',
    ],
  });
});
