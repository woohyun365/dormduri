import { servicePaths } from '@web/screens/ui/model/servicePaths';
import type { Page } from '@playwright/test';
import { loginOperator } from '../support/ops-operators';
import { expect, test } from '../support/ops-recording';
import { BACKOFFICE_WEB_URL, USER_WEB_URL } from '../support/ports';

const ANSWERS = { first: '처음 올린 답이에요.', changed: '운영자가 고친 답이에요.' };
/** The user API keeps the public questions for 30 seconds (apps/api/src/engagement/support/cache/support-faq.cache.ts). */
const SHOWN_WITHIN_MS = 45_000;

/** Opens the page until it shows the answer under the question. */
async function expectAnswer(page: Page, path: string, asked: string, answer: string) {
  await expect(async () => {
    await page.goto(path);
    const question = page.locator('details').filter({ hasText: asked });
    await question.locator('summary').click({ timeout: 1_000 });
    await expect(question.getByText(answer, { exact: true })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: SHOWN_WITHIN_MS, intervals: [1_000] });
}

/**
 * A question an operator publishes and then changes shows on the landing and in the help center, which read the same rows.
 */
test('a published question and its change reach the landing and the help center', async ({
  openRecordedContext,
}, testInfo) => {
  test.setTimeout(150_000);
  // The question of a failed attempt stays published.
  const asked = `운영 여정에서 올린 질문인가요? (${testInfo.retry + 1}번째)`;
  const operator = await loginOperator(
    await openRecordedContext('operator', { baseURL: BACKOFFICE_WEB_URL }),
    'operator-content',
  );
  await operator.goto('/faq/new');
  await operator.getByLabel('질문', { exact: true }).fill(asked);
  await operator.getByLabel('답', { exact: true }).fill(ANSWERS.first);
  await operator.getByLabel('고객센터 순서', { exact: true }).fill('1');
  await operator.getByLabel('랜딩 순서', { exact: true }).fill('1');
  await operator.getByRole('button', { name: '초안 저장', exact: true }).click();
  await expect(operator.getByRole('heading', { level: 1, name: 'FAQ 초안' })).toBeVisible();
  await operator.getByRole('button', { name: '게시', exact: true }).click();
  await operator
    .getByRole('alertdialog', { name: 'FAQ 게시' })
    .getByRole('button', { name: '게시하기', exact: true })
    .click();
  await expect(operator.getByText(/^FAQ를 게시했습니다\./u)).toBeVisible();

  const visitor = await (await openRecordedContext('visitor', { baseURL: USER_WEB_URL })).newPage();
  await expectAnswer(visitor, servicePaths.support, asked, ANSWERS.first);
  await expectAnswer(visitor, '/', asked, ANSWERS.first);

  await operator.getByLabel('답', { exact: true }).fill(ANSWERS.changed);
  await operator.getByRole('button', { name: '게시한 FAQ 고치기', exact: true }).click();
  await expect(operator.getByText(/^FAQ를 고쳤습니다\./u)).toBeVisible();
  await expectAnswer(visitor, servicePaths.support, asked, ANSWERS.changed);
  await expectAnswer(visitor, '/', asked, ANSWERS.changed);
});
