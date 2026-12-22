import { expect, test } from '@playwright/test';
import { landingCopy } from '@web/screens/landing/model/landingCopy';
import { USER_API_PORT } from './support/ports';

type LandingFaq = { items: { question: string; answer: string }[] };

// A signed-in browser goes from `/` to its arrival screen, and the project default storage state is the seeded viewer.
test.use({ storageState: { cookies: [], origins: [] } });

// The landing's questions come from the API's published FAQ rows (the first copy the migrations write). The landing
// waits half a second for them and draws the rest without them, so the page is opened again until they are there: the
// first read of a dev server can take longer.
test('the landing shows the published questions, opens an answer and has no FAQ rich result', async ({
  page,
  request,
}) => {
  const published = await request.get(
    `http://127.0.0.1:${USER_API_PORT}/api/support/faq?surface=LANDING`,
  );
  expect(published.ok()).toBe(true);
  const { items } = (await published.json()) as LandingFaq;
  const [first] = items;
  expect(first, 'a published landing question').toBeDefined();

  const faq = page.getByRole('region', { name: landingCopy.faqTitle });
  await expect(async () => {
    await page.goto('/');
    await expect(faq).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 40_000 });

  await expect(faq.locator('summary')).toContainText(items.map(({ question }) => question));
  // An answer keeps its line breaks, which the text matcher folds.
  const answer = faq.getByText(first!.answer.replace(/\s+/gu, ' '));
  await expect(answer).toBeHidden();
  await faq.getByText(first!.question).click();
  await expect(answer).toBeVisible();
  await expect(faq.getByRole('link', { name: landingCopy.faqMore })).toHaveAttribute(
    'href',
    '/support',
  );
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
});
