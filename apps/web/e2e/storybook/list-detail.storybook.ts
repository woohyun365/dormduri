import { expect, test, type Locator, type Page } from '@playwright/test';
import { recordsCopy } from '@/screens/safety/model/safetyCopy';
import { inquiriesCopy, inquiryDetailCopy } from '@/screens/support/model/supportCopy';
import { activityCopy } from '@/screens/ui/model/activityCopy';

// A list and what it opens, side by side from lg and each with a scroll of its own, and the frame of a talk, which holds its
// title and its box to write in at every width (fe.ds.list-beside-detail, fe.state.talk-opens-last, Owner 2027-01-01).
async function openStory(page: Page, id: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
const boxOf = async (locator: Locator) => (await locator.boundingBox())!;
/** How far the page itself can be moved. */
const pageRoom = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
const talkOf = (page: Page) => page.getByRole('region', { name: inquiryDetailCopy.talk });
const replyBox = (page: Page) => page.getByRole('textbox', { name: inquiryDetailCopy.reply });
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const scrollIn = (part: Locator, top: number) =>
  part.evaluate((element, to) => element.scrollTo({ top: to, behavior: 'instant' }), top);

const LONG_TALK = 'support-page-inquirydetail--grown-thread';
const LIVE = 'support-page-inquirydetail--answered-while-open';

// The sizes are set here, so one project measures them all.
test.skip(({ isMobile }) => isMobile);

for (const { width, height } of [
  { width: 320, height: 568 },
  { width: 390, height: 760 },
  { width: 820, height: 900 },
  { width: 1024, height: 768 },
  { width: 1440, height: 860 },
]) {
  test(`only the talk scrolls between its title and the box to write in at ${width}px`, async ({
    page,
  }) => {
    await openStory(page, LONG_TALK, width, height);
    const talk = talkOf(page);
    await expect.poll(() => talk.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await pageRoom(page)).toBe(0);
    for (const top of [0, 100_000]) {
      await scrollIn(talk, top);
      await expect(title(page)).toBeInViewport({ ratio: 1 });
      await expect(replyBox(page)).toBeInViewport({ ratio: 1 });
      const [head, part, box] = [
        await boxOf(title(page)),
        await boxOf(talk),
        await boxOf(replyBox(page)),
      ];
      expect(head.y + head.height).toBeLessThanOrEqual(part.y);
      expect(part.y + part.height).toBeLessThanOrEqual(box.y);
    }
    // The keyboard can move it. Safari gives a scrolled part no focus of its own, as Chromium does, so the part asks for it.
    await expect(talk).toHaveAttribute('tabindex', '0');
    await scrollIn(talk, 0);
    await talk.focus();
    await page.keyboard.press('End');
    await expect.poll(() => talk.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  });
}

// In a low window, and with the page's text at 200%, a held frame would leave no room for the talk.
for (const [name, width, height, text] of [
  ['a phone on its side', 844, 390, 100],
  ['a low desktop window', 1280, 500, 100],
  ['text at 200% on a phone', 390, 844, 200],
  ['text at 200% on a desktop', 1440, 860, 200],
] as const) {
  test(`the page scrolls as a whole with ${name}, and still opens at the last message`, async ({
    page,
  }) => {
    await page.addInitScript((size) => {
      addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.fontSize = `${size}%`;
      });
    }, text);
    await openStory(page, LONG_TALK, width, height);
    expect(await pageRoom(page)).toBeGreaterThan(200);
    expect(
      await talkOf(page).evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBeLessThanOrEqual(1);
    await expect(page.getByRole('listitem').last()).toBeInViewport();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      // Less than none where a scrollbar takes its own room.
    ).toBeLessThanOrEqual(0);
  });
}

for (const width of [1024, 1440]) {
  test(`the list and what it opens stand side by side and scroll apart at ${width}px`, async ({
    page,
  }) => {
    await openStory(page, 'support-page-inquiries--many', width, 768);
    const list = page.getByRole('region', { name: inquiriesCopy.title });
    const unchosen = page.getByText(inquiriesCopy.unchosen);
    await expect(unchosen).toBeVisible();
    expect(await pageRoom(page)).toBe(0);
    const before = await boxOf(unchosen.locator('..'));
    const listed = await boxOf(list);
    expect(listed.x + listed.width).toBeLessThan(before.x);
    expect(listed.y).toBe(before.y);
    // They end together, over the same gap at the window's end.
    expect(Math.abs(listed.y + listed.height - before.y - before.height)).toBeLessThanOrEqual(1);
    await scrollIn(list, 100_000);
    expect(await list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByRole('link').last()).toBeAttached();
    expect(await boxOf(unchosen.locator('..'))).toEqual(before);
    await expect(title(page)).toBeInViewport({ ratio: 1 });
  });
}

test('the row of what is open is marked, and below lg the list is not there', async ({ page }) => {
  for (const [story, name] of [
    [LONG_TALK, inquiriesCopy.title],
    ['safety-page-measuredetail--active', recordsCopy.title],
  ] as const) {
    await openStory(page, story, 1024, 768);
    const list = page.getByRole('region', { name });
    // The tabs over the records mark the one that is open too; they are no rows.
    const rows = list.locator('a:not(nav a)');
    await expect(rows.and(page.locator('[aria-current="page"]'))).toHaveCount(1);
    await expect(rows.and(page.locator(':not([aria-current])')).first()).toBeVisible();
    await page.setViewportSize({ width: 1023, height: 768 });
    await expect(list).toHaveCount(0);
    await expect(title(page)).toBeVisible();
  }
});

// The list cannot be chosen from, so nothing stands beside it to say that nothing is.
test('a list that is read, empty or not read has no box beside it', async ({ page }) => {
  for (const state of ['loading', 'empty', 'unavailable'])
    for (const [list, words] of [
      ['support-page-inquiries', inquiriesCopy.unchosen],
      ['safety-page-records', recordsCopy.unchosen],
    ] as const) {
      await openStory(page, `${list}--${state}`, 1280, 800);
      await expect(page.getByText(words)).toBeHidden();
    }
});

// The list of the years is cut off by the part of the page it stands in, which begins close above it.
for (const { name, width, height, text } of [
  { name: 'beside what it opens', width: 1024, height: 768, text: '100%' },
  { name: 'in a low window', width: 1024, height: 420, text: '100%' },
  { name: 'in one column with larger text', width: 1024, height: 768, text: '200%' },
])
  test(`the years open where the list of records shows them, ${name}`, async ({ page }) => {
    await openStory(page, 'safety-page-records--default', width, height);
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
    const field = page.getByRole('combobox', { name: recordsCopy.years.name });
    await field.click();
    const every = page.getByRole('option', { name: recordsCopy.years.every });
    await expect(every).toBeInViewport({ ratio: 1 });
    const [button, years] = [await boxOf(field), await boxOf(page.getByRole('listbox'))];
    expect(years.y).toBeGreaterThanOrEqual(button.y + button.height);
    // The focus ring and the shadow have room, so the part never moves sideways.
    const list = page.getByRole('region', { name: recordsCopy.title });
    expect(await list.evaluate((part) => part.scrollWidth - part.clientWidth)).toBe(0);
  });

test('a suspended member has no list beside the inquiry', async ({ page }) => {
  await openStory(page, 'support-page-inquirydetail--withdrawal-open', 1440, 860);
  await expect(page.getByRole('region', { name: inquiriesCopy.title })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: activityCopy.menuName })).toHaveCount(0);
});

const answer = (page: Page) => page.getByRole('button', { name: '답변이 옴', exact: true });
const arrived = (page: Page) => page.getByRole('listitem').filter({ hasText: '방금' });
const way = (page: Page) =>
  page.getByRole('button', { name: inquiryDetailCopy.showAnswer, exact: true });

for (const { width, height } of [
  { width: 390, height: 760 },
  { width: 1440, height: 860 },
]) {
  test(`a new answer shows at the end of the talk, and moves no one who reads further up, at ${width}px`, async ({
    page,
  }) => {
    await openStory(page, LIVE, width, height);
    const talk = talkOf(page);
    const top = () => talk.evaluate((element) => element.scrollTop);
    await expect.poll(top).toBeGreaterThan(0);
    await scrollIn(talk, 100_000);
    const end = await top();
    await answer(page).click();
    await expect(arrived(page)).toHaveCount(1);
    await expect.poll(top).toBeGreaterThan(end);
    await expect(arrived(page).first()).toBeInViewport({ ratio: 1 });
    await expect(way(page)).toHaveCount(0);

    await scrollIn(talk, 0);
    await answer(page).click();
    await expect(arrived(page)).toHaveCount(2);
    await expect(way(page)).toBeVisible();
    expect(await top()).toBe(0);
    // It stands at the end of the talk that the answer is past, clear of the box to write in.
    const [button, part] = [await boxOf(way(page)), await boxOf(talk)];
    expect(button.y + button.height).toBeLessThanOrEqual(part.y + part.height);
    expect(button.y).toBeGreaterThan(part.y + part.height / 2);
  });
}

test('a new answer shows also where the page scrolls as a whole, for a member at its end', async ({
  page,
}) => {
  await openStory(page, LIVE, 844, 390);
  await expect(page.getByRole('listitem').last()).toBeInViewport();
  await answer(page).click();
  await expect(arrived(page)).toHaveCount(1);
  await expect(arrived(page)).toBeInViewport({ ratio: 1 });
  await expect(way(page)).toHaveCount(0);

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await answer(page).click();
  await expect(arrived(page)).toHaveCount(2);
  await expect(way(page)).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

// A box of many lines under the talk leaves the last message in sight for a member who was at the end.
test('the talk stays at its end while the box to write in grows', async ({ page }) => {
  await openStory(page, LIVE, 390, 760);
  const talk = talkOf(page);
  await scrollIn(talk, 100_000);
  const before = await talk.evaluate((element) => element.clientHeight);
  await replyBox(page).fill('한 줄\n'.repeat(6).trim());
  await expect.poll(() => talk.evaluate((element) => element.clientHeight)).toBeLessThan(before);
  await expect
    .poll(() =>
      talk.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop),
    )
    .toBeLessThanOrEqual(1);
});

// The line that the appeal was sent stands over a talk a little longer than its part: a part that changes its size does not
// take it away.
test('a talk that opens at its top stays there while its part changes its size', async ({
  page,
}) => {
  await openStory(page, 'support-page-inquirydetail--restricted-appeal-sent', 390, 700);
  const talk = talkOf(page);
  const room = () => talk.evaluate((element) => element.scrollHeight - element.clientHeight);
  const top = () => talk.evaluate((element) => element.scrollTop);
  await expect.poll(room).toBeGreaterThan(0);
  expect(await top()).toBe(0);
  const before = await room();
  await page.setViewportSize({ width: 390, height: 680 });
  await expect.poll(room).toBeGreaterThan(before);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  expect(await top()).toBe(0);
});

// WebKit draws what scrolls in a box over what follows it in the page: the button would be under the words it sends.
test('the button that sends can be pressed once the box scrolls', async ({ page }) => {
  await openStory(page, LONG_TALK, 390, 760);
  const box = replyBox(page);
  await box.fill('한 줄\n'.repeat(12).trim());
  expect(
    await box.evaluate((element) => element.scrollHeight - element.clientHeight),
  ).toBeGreaterThan(0);
  const send = page.getByRole('button', { name: inquiryDetailCopy.replySend, exact: true });
  await send.click({ trial: true, timeout: 3000 });
});

// A phone's keyboard lies over the page and changes only what is seen of it, which no browser here has: the test says so.
test('over a keyboard the title, the last message and the box are in what is left of the window', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const seen = window.visualViewport!;
    Object.assign(window, {
      keyboard(height: number, pageTop: number) {
        Object.defineProperty(seen, 'height', { configurable: true, get: () => height });
        Object.defineProperty(seen, 'pageTop', { configurable: true, get: () => pageTop });
        seen.dispatchEvent(new Event('resize'));
      },
    });
  });
  const keyboard = (height: number, top = 0) =>
    page.evaluate(
      ([height, top]) =>
        (window as unknown as { keyboard: (height: number, top: number) => void }).keyboard(
          height,
          top,
        ),
      [height, top] as const,
    );
  for (const [story, words] of [
    [LONG_TALK, '알겠습니다.'],
    ['support-page-inquirydetail--open', '신청서를 낸 뒤에'],
    ['support-page-inquirydetail--waiting-user', '신청 기간 안이라'],
  ] as const) {
    await openStory(page, story, 390, 700);
    const talk = talkOf(page);
    const last = talk.getByText(words);
    const bar = page.getByRole('banner');
    await replyBox(page).focus();
    for (const answer of ['', '한 줄\n'.repeat(9).trim()]) {
      await keyboard(360);
      await replyBox(page).fill(answer);
      await expect(bar).toBeHidden();
      await expect.poll(async () => bottomOf(replyBox(page))).toBeLessThanOrEqual(360);
      expect((await boxOf(title(page))).y).toBeGreaterThanOrEqual(0);
      const [part, message] = [await boxOf(talk), await boxOf(last)];
      expect(part.height).toBeGreaterThan(100);
      if (answer === '') expect(message.y).toBeLessThan(part.y + part.height);
      expect(message.y + message.height).toBeGreaterThan(part.y);
      // The browser moved what is seen of the page: the frame stands there.
      await keyboard(360, 40);
      await expect.poll(async () => bottomOf(replyBox(page))).toBeLessThanOrEqual(400);
      expect((await boxOf(title(page))).y).toBeGreaterThanOrEqual(40);
    }
    // A press on the button takes the focus before the keyboard goes: the button is still where it was pressed.
    await replyBox(page).evaluate((element) => element.blur());
    await keyboard(360, 40);
    expect(await bottomOf(replyBox(page))).toBeLessThanOrEqual(400);
    await keyboard(700);
    await expect(bar).toBeVisible();
    await expect.poll(async () => bottomOf(replyBox(page))).toBeGreaterThan(600);
  }
});
async function bottomOf(part: Locator) {
  const { y, height } = await boxOf(part);
  return y + height;
}
