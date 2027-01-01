import { expect, test, type Page } from '@playwright/test';
import { inquiryDetailCopy } from '@/screens/support/model/supportCopy';

// The service's bar stays at the top while the page scrolls under it (fe.ds.member-bar, Owner 2026-12-30), and nothing the
// page is moved to stands under it.
const PAGES = [
  'support-page-inquirydetail--long-messages',
  'support-page-inquiryform--filled',
  'notifications-page-inbox--list',
  'safety-page-records--default',
  'settings-page-hub--default',
  'account-page-arrival--revision-notice',
  'account-page-delete--light',
];
/** Low, as the keyboard then passes the bar more often, and still high enough for the bar to stay. */
const HEIGHT = 500;
/** Every page scrolls, at every width. */
const LONG = 'main { padding-bottom: 100vh }';

async function open(page: Page, id: string, width: number, height = HEIGHT) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.locator('#storybook-root header a').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const scrollTo = (page: Page, top: number) =>
  page.evaluate((to) => window.scrollTo({ top: to, behavior: 'instant' }), top);

const barTop = (page: Page) =>
  page
    .locator('#storybook-root header')
    .first()
    .evaluate((bar) => Math.round(bar.getBoundingClientRect().top));

// The sizes are set here, so one project measures them all.
test.skip(({ isMobile }) => isMobile);

for (const id of PAGES) {
  test(`${id}: the bar stays, and the keyboard never stands under it`, async ({ page }) => {
    for (const width of [390, 834, 1280]) {
      await open(page, id, width);
      await page.addStyleTag({ content: LONG });
      const end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(end, `at ${width}px`).toBeGreaterThan(200);
      await scrollTo(page, end);
      expect(await barTop(page), `at ${width}px`).toBe(0);

      // Back from the last control to the first: each comes from above, where the bar is.
      const under = await page.evaluate(async () => {
        const root = document.querySelector('#storybook-root')!;
        const bar = root.querySelector('header')!;
        const stops = [
          ...root.querySelectorAll<HTMLElement>('a, button, summary, input, textarea'),
        ].filter((stop) => !bar.contains(stop) && stop.checkVisibility() && stop.tabIndex >= 0);
        document.documentElement.style.scrollBehavior = 'auto';
        const hidden: string[] = [];
        for (const stop of stops.reverse()) {
          stop.focus();
          await new Promise(requestAnimationFrame);
          const box = stop.getBoundingClientRect();
          const edge = bar.getBoundingClientRect();
          // Of a box of several lines the browser brings the line to write on only, so its upper edge may stand under the bar.
          const room = stop instanceof HTMLTextAreaElement ? box.height / 2 : 0;
          // Above the bar is the revision notice, at the page's top only.
          if (box.bottom > edge.top && box.top + room < edge.bottom) hidden.push(stop.textContent);
        }
        return hidden;
      });
      expect(under, `at ${width}px`).toEqual([]);
    }
  });
}

test('a link of the bar takes the focus without moving the page', async ({ page }) => {
  await open(page, PAGES[0]!, 390);
  await scrollTo(page, 600);
  for (const link of await page.locator('#storybook-root header a').all()) {
    await link.focus();
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.scrollY)).toBe(600);
  }
});

// The bar keeps its size from 140% on a phone (data-spacing="steady"), while the page's rem has grown.
test('with larger text, a link of the bar does not move the page either', async ({ page }) => {
  const browser = await page.context().newCDPSession(page);
  await browser.send('Page.enable');
  await browser.send('Page.setFontSizes', { fontSizes: { standard: 24 } });
  // A page that scrolls as a whole in a window this high: an inquiry holds its frame there.
  await open(page, 'notifications-page-inbox--list', 390, 844);
  await page.addStyleTag({ content: LONG });
  await scrollTo(page, 600);
  expect(await barTop(page)).toBe(0);
  for (const link of await page.locator('#storybook-root header a').all()) {
    await link.focus();
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.scrollY)).toBe(600);
  }
});

test('a window over the screen lies over the bar, and the page stands still under it', async ({
  page,
}) => {
  const atBar = () =>
    page.evaluate(() => document.elementFromPoint(40, 28)?.closest('dialog, header')?.tagName);
  await open(page, 'auth-page-reconsent--dark', 390);
  await page.addStyleTag({ content: LONG });
  await scrollTo(page, 100);
  expect(await atBar()).toBe('HEADER');
  await page.getByRole('button', { name: /보기/ }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await atBar()).toBe('DIALOG');
  expect(await barTop(page)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(100);

  for (const id of [
    'account-page-delete--confirming',
    'notices-page-onpages--arrival-window-single',
  ]) {
    await open(page, id, 390);
    await expect(page.locator('dialog[open]')).toBeVisible();
    expect(await atBar(), id).toBe('DIALOG');
  }
});

test('on a low screen, and on paper, the bar scrolls away with the page', async ({ page }) => {
  await open(page, PAGES[0]!, 844, 390);
  await scrollTo(page, 600);
  expect(await barTop(page)).toBeLessThan(-57);
  await page.setViewportSize({ width: 844, height: 480 });
  expect(await barTop(page)).toBe(0);
  await page.emulateMedia({ media: 'print' });
  expect(await barTop(page)).toBeLessThan(-57);
});

test('what is read fades into its place under the bar, not over it', async ({ page }) => {
  await open(page, PAGES[0]!, 390);
  await scrollTo(page, 600);
  const clip = { x: 0, y: 0, width: 390, height: 56 };
  const before = await page.screenshot({ clip });
  await page.addStyleTag({
    content: '::view-transition-group(*) { animation-duration: 20s !important }',
  });
  await page.evaluate(() => document.startViewTransition(() => undefined).ready);
  expect((await page.screenshot({ clip })).equals(before)).toBe(true);
});

test('the way back to an answer above the screen stands under the bar', async ({ page }) => {
  await open(page, 'support-page-inquirydetail--answered-while-open', 390);
  await scrollTo(page, 100_000);
  // The list's last message is the answer that comes; the page is made long enough to have left it above.
  await page.addStyleTag({ content: 'main { padding-bottom: 200vh }' });
  await scrollTo(page, 100_000);
  await page.getByRole('button', { name: '답변이 옴', exact: true }).click();
  const way = page.getByRole('button', { name: '새 답변 보기' });
  await expect(way).toBeVisible();
  expect((await way.boundingBox())!.y).toBeGreaterThanOrEqual(57 + 8);
  await way.click();
  const answer = page.getByRole('listitem').filter({ hasText: '방금' });
  await expect(answer).toBeFocused();
  await expect
    .poll(async () => Math.round((await answer.boundingBox())!.y))
    .toBeGreaterThanOrEqual(57);
  expect((await answer.boundingBox())!.y).toBeLessThan(57 + 40);
});

test('the way back goes away also when the phone is turned before it is pressed', async ({
  page,
}) => {
  await open(page, 'support-page-inquirydetail--answered-while-open', 390, 844);
  // An answer lower than the room kept for the bar, left above what shows of the talk, which scrolls in its frame.
  await page.addStyleTag({
    content:
      'main [role=region] > div { padding-bottom: 200vh } main li:last-child { height: 90px; overflow: hidden }',
  });
  await page
    .getByRole('region', { name: inquiryDetailCopy.talk })
    .evaluate((talk) => talk.scrollTo({ top: 100_000, behavior: 'instant' }));
  await page.getByRole('button', { name: '답변이 옴', exact: true }).click();
  const way = page.getByRole('button', { name: '새 답변 보기' });
  await expect(way).toBeVisible();
  await page.setViewportSize({ width: 844, height: 390 });
  await scrollTo(page, 100_000);
  await expect(way).toBeVisible();
  await way.click();
  await expect(way).toHaveCount(0);
});

test('on a phone the arrows of the revision notice stand over the close button of the notice band', async ({
  page,
}) => {
  await open(page, 'notices-page-onpages--arrival-with-revision', 390, 844);
  const ends = (selector: string) =>
    page
      .locator(selector)
      .evaluateAll((icons) => icons.map((icon) => Math.round(icon.getBoundingClientRect().right)));
  const [close] = await ends('#storybook-root section[data-spacing] button svg');
  expect(close).toBeDefined();
  expect(await ends('#storybook-root aside a > svg')).toEqual([close, close]);
});

// In a low window a list opens over its field when it has more room there, and the bar takes a part of that room.
for (const lower of [0, 60]) {
  test(`the list of a drawn select never opens under the bar, its field ${lower}px lower`, async ({
    page,
  }) => {
    await open(page, 'settings-page-college--default', 1280);
    await page.addStyleTag({ content: `main { padding-top: ${lower}px }` });
    await page.getByRole('combobox').click();
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    const field = (await page.getByRole('combobox').boundingBox())!;
    const box = (await list.boundingBox())!;
    expect(box.y < field.y).toBe(lower > 0);
    const bar = (await page.locator('#storybook-root header').first().boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  });
}
