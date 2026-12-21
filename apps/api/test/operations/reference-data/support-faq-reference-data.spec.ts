import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- seed reference data is plain JS and intentionally imported for regression coverage
import { SUPPORT_FAQ_REFERENCE_ROWS } from '../../../prisma/seed-data/reference/support-faq-seed-data.js';
import { supportTicketCategorySchema } from '@repo/shared/support';

type SupportFaqSeedRow = {
  id: string;
  category: string;
  question: string;
  answer: string;
  published: boolean;
  sortOrder: number;
  placements: Array<{ surface: string; sortOrder: number }>;
};

const supportFaqRows = SUPPORT_FAQ_REFERENCE_ROWS as SupportFaqSeedRow[];
const migrationsDirectory = join(process.cwd(), '../../packages/database/prisma/migrations');

/** The rows the first FAQ copy migration writes, in the shape of the seed rows. */
function readMigrationRows(): SupportFaqSeedRow[] {
  const directories = readdirSync(migrationsDirectory).filter((name) =>
    name.endsWith('_support_faq_first_copy'),
  );
  expect(directories).toHaveLength(1);
  const sql = readFileSync(join(migrationsDirectory, directories[0]!, 'migration.sql'), 'utf8');

  const articles = [
    ...sql.matchAll(/^\('([\w-]+)', '(\w+)', '([^']*)', E'([^']*)', (true|false), (\d+)\),?$/gm),
  ].map(([, id, category, question, answer, published, sortOrder]) => ({
    id: id!,
    category: category!,
    question: question!,
    answer: answer!.replaceAll('\\n', '\n'),
    published: published === 'true',
    sortOrder: Number(sortOrder),
    placements: [] as SupportFaqSeedRow['placements'],
  }));
  const placements = [
    ...sql.matchAll(/^\(gen_random_uuid\(\)::text, '([\w-]+)', '(\w+)', (\d+)\),?$/gm),
  ];
  // Every value line was read: one the patterns miss would drop out of the comparison.
  expect(articles.length + placements.length).toBe(sql.match(/^\(/gm)?.length);
  for (const [, articleId, surface, sortOrder] of placements) {
    articles
      .find((article) => article.id === articleId)!
      .placements.push({ surface: surface!, sortOrder: Number(sortOrder) });
  }
  return articles;
}

describe('support FAQ reference seed data', () => {
  it('기본 공개 FAQ는 모두 published이고 고객센터에, 앞 다섯은 Landing에도 놓인다', () => {
    expect(supportFaqRows).toHaveLength(11);

    for (const [index, row] of supportFaqRows.entries()) {
      expect(row.id).toMatch(/^support-/);
      expect(supportTicketCategorySchema.safeParse(row.category).success).toBe(true);
      expect(row.published).toBe(true);
      expect(row.question.trim().length).toBeGreaterThan(0);
      expect(row.answer.trim().length).toBeGreaterThan(0);
      expect(row.placements).toEqual(
        (index < 5 ? ['SUPPORT_CENTER', 'LANDING'] : ['SUPPORT_CENTER']).map((surface) => ({
          surface,
          sortOrder: row.sortOrder,
        })),
      );
    }
  });

  it('기본 FAQ는 Landing 문안 다섯 뒤에 Support Center에서 필요한 제품 경계를 설명한다', () => {
    expect(supportFaqRows.map((row) => row.id)).toEqual([
      'support-signup-eligibility',
      'support-candidates-after-signup',
      'support-matching-decision',
      'support-compatibility-score',
      'support-season-registration-each-season',
      'support-service-boundary-independent-service',
      'support-room-selection-not-guaranteed',
      'support-lifestyle-survey-disclaimer',
      'support-season-capability-boundary',
      'support-profile-privacy-warning',
      'support-channel-guidance',
    ]);
  });

  it('개발 seed와 모든 DB에 한 번 쓰는 migration의 FAQ 문안이 같다', () => {
    expect(readMigrationRows()).toEqual(supportFaqRows);
  });
});
