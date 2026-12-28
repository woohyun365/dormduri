import { readFileSync } from 'node:fs';
import path from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind } from '@repo/legal-contract';
import { privacyPage, termsPage } from '@/screens/legal/__stories__/storyDocuments';
import { legalScreenCopy } from '@/screens/legal/model/legalScreenCopy';
import PrivacyVersionsPage from '@/app/privacy/versions/page';
import TermsVersionsPage from '@/app/terms/versions/page';

const loaders = vi.hoisted(() => ({ loadLegalDocumentPage: vi.fn() }));
vi.mock('@/legal/api/legal-document.server', () => loaders);

const routes = [
  {
    path: '/privacy/versions',
    kind: LegalDocumentKind.PRIVACY_POLICY,
    Page: PrivacyVersionsPage,
    page: privacyPage,
  },
  {
    path: '/terms/versions',
    kind: LegalDocumentKind.TERMS_OF_SERVICE,
    Page: TermsVersionsPage,
    page: termsPage,
  },
] as const;

it('imports only the public entry of the legal screens (G-LU9)', () => {
  for (const { path: route } of routes) {
    const source = readFileSync(path.join(process.cwd(), 'src/app', route, 'page.tsx'), 'utf8');
    const screens = [...source.matchAll(/from\s+['"](@\/screens\/[^'"]*)['"]/g)].map(
      ([, from]) => from,
    );
    expect([route, screens]).toEqual([route, ['@/screens/legal']]);
  }
});

beforeEach(() => loaders.loadLegalDocumentPage.mockReset());

// The version lists read what the document's own address reads, the kept copy too when the API does not answer (LB-R6).
describe.each(routes)('$path', ({ path: address, kind, Page, page }) => {
  it.each([
    ['published', { status: 'published', data: page }],
    ['last-success', { status: 'last-success', data: page, checkedAt: '2026-11-25T09:30:00.000Z' }],
  ])('lists the versions of a %s answer', async (status, answer) => {
    loaders.loadLegalDocumentPage.mockResolvedValue(answer);
    render(await Page());
    expect(loaders.loadLegalDocumentPage).toHaveBeenCalledWith(kind, undefined);
    expect(within(screen.getByRole('main')).getAllByRole('listitem')).toHaveLength(
      page.versions.length,
    );
    expect(screen.queryAllByText(legalScreenCopy.lastSuccessNotice)).toHaveLength(
      status === 'published' ? 0 : 1,
    );
  });

  it('says it cannot show the list, with a way to try the list again', async () => {
    loaders.loadLegalDocumentPage.mockResolvedValue({ status: 'unavailable' });
    render(await Page());
    expect(within(screen.getByRole('main')).queryByRole('list')).toBeNull();
    expect(
      screen.getByRole('link', { name: legalScreenCopy.unavailableRetryLabel }),
    ).toHaveAttribute('href', address);
  });
});
