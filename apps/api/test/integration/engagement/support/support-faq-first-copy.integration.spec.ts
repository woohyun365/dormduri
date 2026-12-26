import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
// @ts-expect-error -- seed reference data is plain JS and intentionally imported for regression coverage
import { SUPPORT_FAQ_REFERENCE_ROWS } from '../../../../prisma/seed-data/reference/support-faq-seed-data.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  type IntegrationDatabaseSandbox,
} from '#api-test/integration/_support/integration-db.js';

interface SupportFaqSeedRow {
  id: string;
  placements: Array<{ surface: string; sortOrder: number }>;
}

/** What a new database holds after `migrate deploy` alone: no seed, and no truncate as the other suites do. */
describe('support FAQ first copy in a migrated database', () => {
  let sandbox: IntegrationDatabaseSandbox;
  let admin: PrismaClient;

  beforeAll(async () => {
    sandbox = await createIntegrationDatabaseSandbox('support_faq_first_copy');
    admin = createIntegrationAdminPrisma(sandbox);
  });

  afterAll(async () => {
    await admin?.$disconnect();
    await sandbox?.cleanup();
  });

  it('migration만으로 게시된 FAQ 11건이 고객센터 11곳·Landing 5곳에 놓인다', async () => {
    const seedRows = SUPPORT_FAQ_REFERENCE_ROWS as SupportFaqSeedRow[];
    const articles = await admin.supportFaqArticle.findMany({
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        category: true,
        question: true,
        answer: true,
        published: true,
        sortOrder: true,
        placements: { orderBy: { surface: 'asc' }, select: { surface: true, sortOrder: true } },
      },
    });

    expect(articles).toEqual(seedRows);
    await expect(
      admin.supportFaqPlacement.groupBy({
        by: ['surface'],
        _count: true,
        orderBy: { surface: 'asc' },
      }),
    ).resolves.toEqual([
      { surface: 'SUPPORT_CENTER', _count: 11 },
      { surface: 'LANDING', _count: 5 },
    ]);
  });
});
