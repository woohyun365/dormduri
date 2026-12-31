import { expect, test } from '@playwright/test';
import { notFoundCopy } from '@/screens/not-found/model/notFoundCopy';

// Copy comes from the screen's constants, so the words can be refined without touching this test
// (fe.ds.copy-authority).
const missingPath = '/no-such-page';
const brandName = '돔두리';

test.describe('없는 주소', () => {
  // One way on, home, as the logo is (Owner 2026-12-28).
  test('HTTP 404와 한국어 제목, 홈으로 가는 길을 보이고 검색 색인에서 뺀다', async ({ page }) => {
    const response = await page.goto(missingPath);

    expect(response?.status()).toBe(404);
    await expect(page).toHaveTitle(`${brandName} | ${notFoundCopy.title}`);
    await expect(page.getByRole('heading', { level: 1, name: notFoundCopy.title })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('banner').getByRole('link', { name: brandName })).toHaveAttribute(
      'href',
      '/',
    );
    await expect(page.getByRole('main').getByRole('link')).toHaveCount(1);
    await expect(
      page.getByRole('main').getByRole('link', { name: notFoundCopy.home }),
    ).toHaveAttribute('href', '/');
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
  });
});
