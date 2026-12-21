import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { listSupportFaqQuerySchema, supportFaqSurfaceSchema } from '@repo/shared/support';

const apiSourceRoot = join(process.cwd(), 'src');
const supportRoot = join(apiSourceRoot, 'support');

const publicFaqReadPathFiles = [
  'cache/support-faq.cache.ts',
  'queries/support-faq.query.ts',
  'repositories/support-faq.repository.ts',
  'presenters/support-faq.presenter.ts',
] as const;

function readSupportSource(relativePath: string) {
  return readFileSync(join(supportRoot, relativePath), 'utf8');
}

describe('support public FAQ architecture boundary', () => {
  it('keeps public FAQ read path independent from private user/report/ticket persistence', () => {
    const forbiddenImportPattern =
      /from\s+['"]\.\.\/(?:tickets|notifications|reports|blocks|bookmarks|retention|users|auth|social-safety|operations)\//;
    const offendingFiles = publicFaqReadPathFiles.filter((relativePath) =>
      forbiddenImportPattern.test(readSupportSource(relativePath)),
    );

    expect(offendingFiles.map((path) => relative(supportRoot, join(supportRoot, path)))).toEqual(
      [],
    );
  });

  it('keeps FAQ presenter output on the public shared FAQ contract fields only', () => {
    const presenter = readSupportSource('presenters/support-faq.presenter.ts');

    expect(presenter).not.toMatch(
      /placementId|articleId|operator|memo|note|createdAt|published|sortOrder|updatedAt/,
    );
    expect(presenter).toContain('id: record.id');
    expect(presenter).toContain('question: record.question');
    expect(presenter).toContain('answer: record.answer');
  });

  it('reads the public FAQ of one placement at a time, the support center or the landing page', () => {
    const cache = readSupportSource('cache/support-faq.cache.ts');
    const query = readSupportSource('queries/support-faq.query.ts');
    const repository = readSupportSource('repositories/support-faq.repository.ts');

    // Every placement read filters by the surface it was given; an article opens from the support center only.
    expect(repository.match(/supportFaqPlacement\.find\w+\(/g)).toHaveLength(2);
    expect(repository.match(/surface: input\.surface,/g)).toHaveLength(2);
    expect(cache).toContain("const surface = query.surface ?? 'SUPPORT_CENTER'");
    expect(query).toContain("surface: 'SUPPORT_CENTER'");
    expect(listSupportFaqQuerySchema.shape.surface.safeParse('SUPPORT_CENTER').success).toBe(true);
    expect(listSupportFaqQuerySchema.shape.surface.safeParse('LANDING').success).toBe(true);
    expect(supportFaqSurfaceSchema.options).toEqual(['SUPPORT_CENTER', 'LANDING']);
  });
});
