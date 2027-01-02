import { expect, test, type Page } from '@playwright/test';
import { dormitories, term } from '@/screens/term-profile/__stories__/fixtures';
import {
  lifestyleAnswers,
  questionTitle,
  registrationCopy as copy,
} from '@/screens/term-profile/model/copy';
import type { QuestionId } from '@/screens/term-profile/model/questions';

// The registration of a term's profile in a real browser: what a press, the arrow keys and Enter do to an answer, where the
// focus and the page stand at a new question, and that every kind of question fits a phone.
const PAGE = 'termprofile-page-registration--';

async function openStory(page: Page, name: string) {
  await page.goto(`/iframe.html?id=${PAGE}${name}&viewMode=story`);
  await expect(page.locator('#storybook-root h1')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

const question = (page: Page, id: QuestionId) =>
  page.getByRole('heading', { level: 1, name: questionTitle(id, term).join(' ') });
const next = (page: Page) => page.getByRole('button', { name: copy.next, exact: true });

test('a press goes on, and the new question starts at its top with the focus on its title', async ({
  page,
}) => {
  await openStory(page, 'habit');
  await expect(next(page)).toHaveCount(0);
  await page.getByRole('radio', { name: lifestyleAnswers.bedtime.AFTER_02 }).click();
  await expect(question(page, 'wakeTime')).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('the keyboard alone answers: the arrows stay at the question, and Enter goes on', async ({
  page,
}) => {
  await openStory(page, 'habit');
  await page.getByRole('radio').first().focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: lifestyleAnswers.bedtime['24_02'] })).toBeChecked();
  // Longer than a pressed answer is shown before it goes on.
  await page.waitForTimeout(500);
  await expect(question(page, 'bedtime')).toBeVisible();
  await expect(next(page)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(question(page, 'wakeTime')).toBeFocused();
});

test('the dormitory waits for the button', async ({ page }) => {
  await openStory(page, 'dormitory');
  await expect(next(page)).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('radio', { name: dormitories[1]!.name }).click();
  await page.waitForTimeout(500);
  await expect(question(page, 'dormitory')).toBeVisible();
  await next(page).click();
  await expect(question(page, 'grade')).toBeFocused();
});

for (const [size, viewport] of [
  ['a low phone', { width: 360, height: 500 }],
  ['a low wide window', { width: 1100, height: 500 }],
] as const) {
  test(`the focus never stands under the bar on ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const name of ['many-answers', 'important-topics-both-must-match', 'mbti', 'last-term']) {
      await openStory(page, name);
      // Measured where the page has come to, not on its way there.
      await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
      const parts = page.locator('main').locator('input, button');
      for (let at = 0; at < (await parts.count()); at += 1) {
        const under = await parts.nth(at).evaluate((part) => {
          const top = () => part.getBoundingClientRect().top;
          window.scrollTo(0, top() + window.scrollY - 1);
          (part as HTMLElement).focus();
          return document.querySelector('header')!.getBoundingClientRect().bottom - top();
        });
        expect.soft(under, `${name} ${at}`).toBeLessThanOrEqual(0);
      }
    }
  });
}

test('sixteen short answers stand four to a row on the narrowest phone', async ({ page }) => {
  // The second width is what a scrollbar of 15px leaves.
  for (const width of [320, 305]) {
    await page.setViewportSize({ width, height: 568 });
    await openStory(page, 'mbti');
    const rows = await page
      .locator('label')
      .evaluateAll((tiles) => new Set(tiles.map((tile) => tile.getBoundingClientRect().top)).size);
    expect(rows, `${width}px`).toBe(4);
  }
});

const KINDS = [
  'dormitory-picked',
  'many-answers',
  'wish-answered',
  'important-topics-both-must-match',
  'mbti',
  'intro-long',
  'resume',
  'last-term',
];

test('every kind of question fits a small phone, and each part to press is large enough', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 568 });
  for (const name of KINDS) {
    await openStory(page, name);
    const found = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const root = document.querySelector('#storybook-root')!;
      const past = [...root.querySelectorAll('main *')].filter(
        (part) => part.checkVisibility() && part.getBoundingClientRect().right > width + 0.5,
      );
      const small = [...root.querySelectorAll('button, label')].filter((part) => {
        const { width: wide, height: high } = part.getBoundingClientRect();
        return wide < 44 || high < 44;
      });
      return { past: past.length, small: small.map((part) => part.textContent) };
    });
    expect.soft(found, name).toEqual({ past: 0, small: [] });
  }
});
