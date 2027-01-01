import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  arrivedAnswer,
  grownInquiry,
  inquiries,
  longInquiry,
  olderInquiry,
  resolvedInquiry,
} from '@/screens/support/__stories__/fixtures';
import { inquiryDetailCopy } from '@/screens/support/model/supportCopy';
import { withdrawalCancelCopy } from '@/screens/support/model/withdrawalCancel';
import type { InquiryDetail } from '@/screens/support/model/supportRows';

// The messages after an inquiry's text stand like a chat at every width (Owner 2026-12-26 PC9-Q49): the operators' on the
// left, the member's on the right, none across the whole width, and a long one stays in its bubble. In the forced colors of
// a high contrast mode, which drop the bubbles' fills, each keeps an edge.
const STORIES: readonly (readonly [id: string, inquiry: InquiryDetail])[] = [
  ['support-page-inquirydetail--resolved', resolvedInquiry],
  ['support-page-inquirydetail--long-messages', longInquiry],
];

async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

// Asks the page to scroll sideways: beside a classic scrollbar (Linux desktop) a comparison of widths would pass an
// overflow narrower than the bar (e2e/landing.spec.ts).
const scrolledSideways = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo({ left: 10_000, top: window.scrollY, behavior: 'instant' });
    return window.scrollX;
  });

const bubble = (page: Page, body: string) =>
  page.getByRole('listitem').getByText(body.split('\n')[0]!);
/** The part of an inquiry that scrolls between its title and the box to write in. */
const talkOf = (page: Page) => page.getByRole('region', { name: inquiryDetailCopy.talk });
const talkTop = (page: Page) => talkOf(page).evaluate((talk) => talk.scrollTop);
const scrollTalk = (page: Page, top: number) =>
  talkOf(page).evaluate((talk, to) => talk.scrollTo({ top: to, behavior: 'instant' }), top);

for (const width of [320, 390, 1280]) {
  for (const [id, { messages }] of STORIES) {
    test(`${id}: each side keeps its place at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openStory(page, id);
      const thread = (await page
        .getByRole('list')
        .filter({ has: bubble(page, messages[1]!.body) })
        .boundingBox())!;
      for (const { sender, body } of messages.slice(1)) {
        const box = (await bubble(page, body).boundingBox())!;
        const left = Math.round(box.x - thread.x);
        const right = Math.round(thread.x + thread.width - box.x - box.width);
        if (sender === 'USER') {
          expect(right, body).toBe(0);
          expect(left, body).toBeGreaterThan(thread.width * 0.1);
        } else {
          expect(left, body).toBe(0);
          expect(right, body).toBeGreaterThan(thread.width * 0.1);
        }
      }
      expect(await scrolledSideways(page)).toBe(0);
    });
  }
}

// A subject is up to 120 characters in an inquiry written before the limit became 50 (SC-R8): the list and the head of the
// inquiry, which stays over the talk, show its first two lines, one step smaller than the name of a page in the head, and the
// talk starts with all of it (Owner 2027-01-01).
test('a long subject takes two lines in the list and over its inquiry, and stands whole at the start of the talk', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openStory(page, 'support-page-inquiries--older-subject');
  const heading = page.getByRole('heading', { level: 1 });
  const fontSize = (element: Element) => parseFloat(getComputedStyle(element).fontSize);
  const pageName = await heading.evaluate(fontSize);
  const lines = (subject: string) =>
    page.getByText(subject, { exact: true }).evaluate((element) => ({
      shown: Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight)),
      cut: element.scrollHeight > element.clientHeight,
    }));
  expect(await lines(olderInquiry.subject)).toEqual({ shown: 2, cut: true });
  expect(await lines(inquiries[1]!.subject)).toEqual({ shown: 1, cut: false });

  await openStory(page, 'support-page-inquirydetail--older-subject');
  await expect(heading).toHaveText(olderInquiry.subject);
  expect(await heading.evaluate(fontSize)).toBeLessThan(pageName);
  const inTalk = talkOf(page).getByText(olderInquiry.subject, { exact: true });
  await expect(inTalk).toBeVisible();
  const cut = (element: Element) => element.scrollHeight > element.clientHeight + 1;
  expect(await heading.evaluate(cut)).toBe(true);
  expect(await inTalk.evaluate(cut)).toBe(false);

  await openStory(page, 'support-page-inquirydetail--resolved');
  await expect(heading).toHaveText(resolvedInquiry.subject);
  await expect(talkOf(page).getByText(resolvedInquiry.subject, { exact: true })).toHaveCount(0);
});

test('each message keeps an edge in forced colors', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openStory(page, 'support-page-inquirydetail--resolved');
  for (const { body } of resolvedInquiry.messages.slice(1)) {
    const edge = await bubble(page, body).evaluate((element) => {
      const { borderTopWidth, borderTopColor } = getComputedStyle(element);
      return { width: borderTopWidth, color: borderTopColor };
    });
    expect(edge.width, body).toBe('1px');
    expect(edge.color, body).not.toMatch(/^rgba\(.*, 0\)$/);
  }
});

// The box for a follow-up (Owner 2026-12-26 PC9-Q50, on every width since 2026-12-29): it starts at one line with the send
// button inside its right end, grows with what is written and scrolls inside from about seven lines.
const OPEN = 'support-page-inquirydetail--resolved';

async function composer(page: Page) {
  const box = page.getByRole('textbox', { name: inquiryDetailCopy.reply });
  const send = page.getByRole('button', { name: inquiryDetailCopy.replySend, exact: true });
  // Read at once: the page may scroll to the words being written.
  const places = async () =>
    box.evaluate(
      (area, button) => ({
        box: area.getBoundingClientRect().toJSON() as DOMRect,
        send: button!.getBoundingClientRect().toJSON() as DOMRect,
      }),
      await send.elementHandle(),
    );
  return { box, send, places };
}

for (const width of [320, 390, 834, 1280]) {
  test(`the follow-up box grows from one line with its button inside at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openStory(page, OPEN);
    const { box, send, places } = await composer(page);
    const bottom = ({ y, height }: { y: number; height: number }) => Math.round(y + height);
    // The button stands in the end of the box, over none of its words.
    const inside = async () => {
      const { box: area, send: button } = await places();
      const wordsEnd = await box.evaluate(
        (element) =>
          element.getBoundingClientRect().right -
          parseFloat(getComputedStyle(element).paddingRight),
      );
      expect(button.x).toBeGreaterThanOrEqual(wordsEnd);
      expect(button.x + button.width).toBeLessThanOrEqual(area.x + area.width);
      expect(button.y).toBeGreaterThanOrEqual(area.y);
      const under = bottom(area) - bottom(button);
      expect(under).toBeGreaterThanOrEqual(0);
      expect(under).toBeLessThanOrEqual(8);
    };

    const empty = await places();
    expect(empty.box.height).toBe(54);
    expect([empty.send.width, empty.send.height]).toEqual([44, 44]);
    await inside();

    await box.pressSequentially('첫 줄');
    await box.press('Enter');
    await box.pressSequentially('둘째 줄');
    await expect(box).toHaveValue('첫 줄\n둘째 줄');
    const two = await places();
    expect(two.box.height).toBeGreaterThan(empty.box.height);
    await inside();

    await box.fill(Array.from({ length: 20 }, (_, index) => `${index + 1}번째 줄`).join('\n'));
    const long = await places();
    expect(long.box.height).toBeLessThanOrEqual(208);
    await inside();
    expect(await box.evaluate((area) => area.scrollHeight > area.clientHeight)).toBe(true);

    await box.fill('');
    await send.click();
    await expect(box).toHaveAccessibleDescription(inquiryDetailCopy.replyMissing);
    await expect(box).toBeFocused();
    const missing = await page
      .getByText(inquiryDetailCopy.replyMissing)
      .evaluate((words) => words.getBoundingClientRect().top);
    expect(missing).toBeGreaterThanOrEqual(bottom((await places()).box));
    expect(await scrolledSideways(page)).toBe(0);
  });
}

test('the follow-up box keeps its look, its words and the focus as the page gets wider', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openStory(page, OPEN);
  const { box, places } = await composer(page);
  await box.fill('쓰던 글');
  await expect(box).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(box).toHaveValue('쓰던 글');
  await expect(box).toBeFocused();
  const { box: area, send } = await places();
  expect(area.height).toBe(54);
  expect(send.y).toBeGreaterThanOrEqual(area.y);
  expect(send.y + send.height).toBeLessThanOrEqual(area.y + area.height);
  expect(send.x + send.width).toBeLessThanOrEqual(area.x + area.width);
});

// A talk longer than the screen opens at its last message, as a chat does (Owner 2026-12-30). A last message that is on the
// screen anyway leaves the page at its top, and so does what stands at the top to be read first: an appeal's decision.
const pageTop = (page: Page) => page.evaluate(() => window.scrollY);
const pageRoom = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 834, height: 1112 },
  { width: 1280, height: 800 },
]) {
  test(`a long talk opens at its last message at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openStory(page, 'support-page-inquirydetail--grown-thread');
    await expect(bubble(page, grownInquiry.messages.at(-1)!.body)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('textbox', { name: inquiryDetailCopy.reply })).toBeInViewport({
      ratio: 1,
    });
    // Only the page moves: the reading still starts at the title.
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  });
}

test('a last message with more under it than the screen holds opens at its start', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 170 });
  await openStory(page, 'support-page-inquirydetail--grown-thread');
  const last = page.getByRole('listitem').last();
  await expect.poll(() => pageTop(page)).toBeGreaterThan(0);
  const start = await last.evaluate((element) => element.getBoundingClientRect().top);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(start).toBeLessThan(40);
});

const talkAt = (page: Page) =>
  page
    .getByRole('region', { name: inquiryDetailCopy.talk })
    .evaluate((talk) => ({ top: talk.scrollTop, room: talk.scrollHeight - talk.clientHeight }));

test('a talk whose last message is on the screen opens at its top', async ({ page }) => {
  const id = 'support-page-inquirydetail--resolved';
  await page.setViewportSize({ width: 390, height: 1400 });
  await openStory(page, id);
  // A window where only the space under the last message does not fit: the talk could move, and has no reason to.
  const spare = await page
    .getByRole('region', { name: inquiryDetailCopy.talk })
    .evaluate((talk) => talk.clientHeight - talk.firstElementChild!.clientHeight);
  await page.setViewportSize({ width: 390, height: 1400 - spare - 12 });
  await openStory(page, id);
  await expect(page.getByRole('listitem').last()).toBeInViewport({ ratio: 1 });
  await expect.poll(() => talkAt(page)).toEqual({ top: 0, room: 12 });
  expect(await pageTop(page)).toBe(0);
});

test('a talk that fits once its fonts are here goes back to its top', async ({ page }) => {
  const id = 'support-page-inquirydetail--resolved';
  await page.setViewportSize({ width: 390, height: 1400 });
  await openStory(page, id);
  const spare = await page
    .getByRole('region', { name: inquiryDetailCopy.talk })
    .evaluate((talk) => talk.clientHeight - talk.firstElementChild!.clientHeight);
  await page.setViewportSize({ width: 390, height: 1400 - spare - 12 });
  // Higher lines, as another font has them until the page's own came.
  await page.addInitScript((name) => {
    const early = new CSSStyleSheet();
    early.replaceSync(`[aria-label="${name}"] li { padding-bottom: 20px }`);
    document.adoptedStyleSheets = [early];
  }, inquiryDetailCopy.talk);
  await openStory(page, id);
  await expect.poll(async () => (await talkAt(page)).top).toBeGreaterThan(12);
  await page.evaluate(() => {
    document.adoptedStyleSheets = [];
  });
  await expect.poll(() => talkAt(page)).toEqual({ top: 0, room: 12 });
});

// What stands under the last message is more than space: one who went down to it is not taken back to the top.
test('a member at the button under the last message stays there when the talk grows or its window changes', async ({
  page,
}) => {
  const ask = page.getByRole('button', { name: withdrawalCancelCopy.action, exact: true });
  // The browser tells of a scroll or a new size in its next frame, and the page notes the place then.
  const told = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  const resize = async (height: number) => {
    await page.setViewportSize({ width: 390, height });
    await expect.poll(() => page.evaluate(() => window.innerHeight)).toBe(height);
    await told();
  };
  const scrollTo = async (place: 'top' | 'end') => {
    await talkOf(page).evaluate(
      (talk, top) => talk.scrollTo({ top: top ?? talk.scrollHeight, behavior: 'instant' }),
      place === 'top' ? 0 : null,
    );
    await told();
  };
  const toEnd = async () => {
    const { top, room } = await talkAt(page);
    return Math.round(room - top);
  };

  await page.setViewportSize({ width: 390, height: 1400 });
  await openStory(page, 'support-page-inquirydetail--withdrawal-cancel-refused');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // A window where the last message is in sight from the top and the button under it is not.
  const left = await talkOf(page).evaluate(
    (talk) =>
      talk.getBoundingClientRect().bottom -
      [...talk.querySelectorAll('li')].at(-1)!.getBoundingClientRect().bottom,
  );
  const height = Math.ceil(1400 - left + 12);
  await resize(height);
  await scrollTo('top');
  await expect(page.getByRole('listitem').last()).toBeInViewport({ ratio: 1 });
  await expect(ask).not.toBeInViewport();

  await scrollTo('end');
  await expect.poll(toEnd).toBe(0);
  await resize(height - 8);
  await expect.poll(toEnd).toBe(0);
  await expect(ask).toBeInViewport({ ratio: 1 });

  await ask.click();
  await page
    .getByRole('button', { name: withdrawalCancelCopy.confirm.submit, exact: true })
    .click();
  await expect(page.getByText(withdrawalCancelCopy.failed.title)).toBeInViewport({ ratio: 1 });
  await expect(ask).toBeInViewport({ ratio: 1 });
  await expect.poll(toEnd).toBe(0);
});

// In a window too low for the frame, where the page would move, and in the frame.
for (const height of [300, 600]) {
  test(`a decided appeal opens at its top in a window ${height}px high`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height });
    await openStory(page, 'support-page-inquirydetail--appeal-upheld');
    await expect(page.getByRole('listitem').last()).toBeAttached();
    expect((await talkAt(page)).room + (await pageRoom(page))).toBeGreaterThan(40);
    expect((await talkAt(page)).top).toBe(0);
    expect(await pageTop(page)).toBe(0);
  });
}

// An answer to an inquiry left open (#1557, Owner 2026-12-26 ILM-Q1): it joins the thread above the box. No browser keeps a
// box being written in where it is when something comes above it, and on a phone it would go under the keyboard, so the
// page does. An answer beyond the screen has a button that leads to it and goes away once the answer is on the screen.
const LIVE = 'support-page-inquirydetail--answered-while-open';
const wayToAnswer = (page: Page) =>
  page.getByRole('button', { name: inquiryDetailCopy.showAnswer, exact: true });
const top = (locator: Locator) =>
  locator.evaluate((element) => element.getBoundingClientRect().top);
/** What is left of the window under it. */
const under = (locator: Locator) =>
  locator.evaluate((element) => window.innerHeight - element.getBoundingClientRect().bottom);

// `held`: the frame stands in the window and only the talk scrolls, so the box is at the window's foot.
for (const { width, height, held } of [
  { width: 390, height: 450, held: false },
  { width: 1280, height: 800, held: true },
]) {
  for (const [answered, press] of [
    ['answered', '답변이 옴'],
    ['answered and closed', '답변하고 닫음'],
  ] as const) {
    test(`the box being written in stays in its place when the inquiry is ${answered} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openStory(page, LIVE);
      const box = page.getByRole('textbox', { name: inquiryDetailCopy.reply });
      await box.click();
      await box.pressSequentially('쓰던 글');
      await box.press('ArrowLeft');
      const before = await top(box);
      const room = await under(box);
      expect((await pageRoom(page)) <= 0).toBe(held);
      await page.getByRole('button', { name: press, exact: true }).click();
      await expect(bubble(page, arrivedAnswer)).toBeAttached();
      if (held) {
        // The box stands at the foot of the frame: it goes up by what comes under it, and by no more.
        const { action } = inquiryDetailCopy.unsent;
        const lowest = answered === 'answered' ? box : page.getByText(action, { exact: true });
        await expect
          .poll(async () => Math.abs((await under(lowest)) - room))
          .toBeLessThanOrEqual(1);
        expect((await top(box)) - before).toBeLessThanOrEqual(1);
      } else {
        // A closed inquiry's page is shorter: its end may hold the box a little lower, still on the screen.
        const atEnd = await page.evaluate(
          () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1,
        );
        if (!atEnd) expect(Math.abs((await top(box)) - before)).toBeLessThanOrEqual(1);
      }
      await expect(box).toBeInViewport({ ratio: 1 });
      await expect(box).toBeFocused();
      await page.keyboard.type('X');
      await expect(box).toHaveValue('쓰던 X글');
    });
  }
}

test('an empty box that has the focus stays in its place when the inquiry closes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 450 });
  await openStory(page, LIVE);
  const box = page.getByRole('textbox', { name: inquiryDetailCopy.reply });
  await box.click();
  const before = await top(box);
  await page.getByRole('button', { name: '답변하고 닫음', exact: true }).click();
  await expect(bubble(page, arrivedAnswer)).toBeAttached();
  await expect(box).toHaveAccessibleDescription(inquiryDetailCopy.unsent.reason);
  await expect(box).toBeFocused();
  expect(Math.abs((await top(box)) - before)).toBeLessThanOrEqual(1);
});

test('an answer below the screen has a button that leads to it and then goes away', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openStory(page, LIVE);
  await scrollTalk(page, 0);
  await page.getByRole('button', { name: '답변이 옴', exact: true }).click();
  await expect(bubble(page, arrivedAnswer)).not.toBeInViewport();
  expect(await talkTop(page)).toBe(0);
  await wayToAnswer(page).click();
  await expect(bubble(page, arrivedAnswer)).toBeInViewport();
  await expect(page.getByRole('listitem').filter({ hasText: '방금' })).toBeFocused();
  await expect(wayToAnswer(page)).toHaveCount(0);
  await scrollTalk(page, 0);
  await expect(bubble(page, arrivedAnswer)).not.toBeInViewport();
  await expect(wayToAnswer(page)).toHaveCount(0);
});

test('an answer that is on the screen has no button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openStory(page, LIVE);
  await scrollTalk(page, 100_000);
  await page.getByRole('button', { name: '답변이 옴', exact: true }).click();
  await expect(bubble(page, arrivedAnswer)).toBeInViewport();
  await expect(wayToAnswer(page)).toHaveCount(0);
});
