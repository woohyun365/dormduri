import { expect, test, type Page } from '@playwright/test';
import { devicesCopy } from '@/screens/account/model/devicesCopy';

// A question over the screen is a window (Owner 2026-12-29). While it is open nothing behind it takes a press or the
// keyboard, and closing it without an answer gives the focus back to the button that opened it, so the next key goes on
// from there. Checked in a browser because jsdom does not make the page behind a modal dialog inert.
async function openDevices(page: Page) {
  await page.goto('/iframe.html?id=account-page-devices--pressed&viewMode=story');
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

const QUESTIONS = [
  {
    name: 'one device',
    title: devicesCopy.confirmTitle,
    // Two devices have the button: the last one, so a focus that goes to the first says so.
    opener: (page: Page) =>
      page
        .getByRole('list', { name: devicesCopy.listName })
        .getByRole('button', { name: new RegExp(`^${devicesCopy.logout}`, 'u') })
        .last(),
  },
  {
    name: 'every other device',
    title: devicesCopy.othersConfirmTitle,
    opener: (page: Page) =>
      page.getByRole('button', { name: devicesCopy.logoutOthers, exact: true }),
  },
];

for (const { name, title, opener } of QUESTIONS) {
  test(`the question about ${name} holds the page behind it and gives the focus back`, async ({
    page,
  }) => {
    await openDevices(page);
    const button = opener(page);
    const box = (await button.boundingBox())!;
    const question = page.getByRole('alertdialog', { name: title });

    const closings = [
      () => page.keyboard.press('Escape'),
      () => question.getByRole('button', { name: devicesCopy.cancel, exact: true }).click(),
    ];
    for (const close of closings) {
      await button.click();
      await expect(question).toBeVisible();

      // What lies at the button's place is the window's layer, and the keyboard goes round inside the window.
      const behind = await button.evaluate(
        (element, { x, y }) => {
          const top = document.elementFromPoint(x, y);
          return top === element || element.contains(top);
        },
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      );
      expect(behind).toBe(false);
      for (let press = 0; press < 4; press += 1) {
        await page.keyboard.press('Tab');
        expect(
          await page.evaluate(
            () =>
              document.activeElement === document.body ||
              document.activeElement?.closest('dialog[open]') !== null,
          ),
        ).toBe(true);
      }

      await close();
      await expect(question).toHaveCount(0);
      await expect(button).toBeFocused();
    }
  });
}

// Its answer needs more than half of a narrow phone's window: there the two stand one under the other.
const LONG_ANSWER = 'account-page-devices--others-confirm';
// Every question of the member pages (Owner 2026-12-29).
const WINDOWS = [
  'account-page-devices--confirm',
  LONG_ANSWER,
  'account-page-delete--confirming',
  'auth-page-signup--exit-confirm',
  'safety-page-blocks--asking',
  'settings-page-birthyear--confirm',
  'settings-page-college--confirm',
  'settings-page-nickname--confirm',
  'settings-page-recovery-email--confirm-delete',
];

async function openQuestion(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  const question = page.getByRole('alertdialog');
  await expect(question, id).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return question;
}

for (const viewport of [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`a question stands in the middle with two answers alike at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    for (const id of WINDOWS) {
      const question = await openQuestion(page, id);
      const window = (await question.locator('> *').boundingBox())!;
      // The layer it stands on leaves the page the room of its scrollbar, where a scrollbar takes room.
      const layer = (await question.boundingBox())!;
      expect(
        Math.abs(window.x * 2 + window.width - (layer.x * 2 + layer.width)),
        id,
      ).toBeLessThanOrEqual(2);
      expect(Math.abs(window.y * 2 + window.height - viewport.height), id).toBeLessThanOrEqual(2);
      const answers = question.locator('.answer-row').getByRole('button');
      await expect(answers, id).toHaveCount(2);
      const [keep, go] = [
        (await answers.first().boundingBox())!,
        (await answers.last().boundingBox())!,
      ];
      if (viewport.width < 390 && id === LONG_ANSWER) {
        expect(go.y, id).toBeGreaterThan(keep.y + keep.height);
      } else {
        expect(Math.abs(keep.y - go.y), id).toBeLessThanOrEqual(0.5);
        expect(go.x, id).toBeGreaterThan(keep.x + keep.width);
      }
      expect(Math.abs(keep.height - go.height), id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(keep.width - go.width), id).toBeLessThanOrEqual(0.5);
      expect(keep.height, id).toBeGreaterThanOrEqual(44);
    }
  });
}

// Forced colors draw every face alike, so a window would run into the page behind it.
test('a window keeps an edge in forced colors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ forcedColors: 'active' });
  const question = await openQuestion(page, 'account-page-devices--confirm');
  const edge = () =>
    question.locator('> *').evaluate((box) => {
      const { borderTopStyle, borderTopWidth } = getComputedStyle(box);
      return `${borderTopStyle} ${borderTopWidth}`;
    });
  expect(await edge()).toBe('solid 1px');
  await page.emulateMedia({ forcedColors: 'none' });
  expect(await edge()).toBe('solid 0px');
});

// A 1280×1024 screen enlarged to 400% (WCAG 1.4.10). A second row of buttons would leave the text one line.
test('the notice window keeps its buttons in one row and half of itself for the text at 320×256', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('/iframe.html?id=notices-page-onpages--arrival-window-second&viewMode=story');
  const notice = page.getByRole('dialog');
  const text = notice.getByRole('region');
  await expect(text).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const [textHeight, windowHeight] = await text.evaluate((box) => [
    box.getBoundingClientRect().height,
    box.parentElement!.getBoundingClientRect().height,
  ]);
  expect(textHeight! / windowHeight!).toBeGreaterThanOrEqual(0.48);
  // The close control on top, then the three of the row.
  const middles = [];
  for (const button of (await notice.getByRole('button').all()).slice(1)) {
    await expect(button).toBeInViewport({ ratio: 1 });
    const own = (await button.boundingBox())!;
    middles.push(own.y + own.height / 2);
  }
  expect(middles).toHaveLength(3);
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(1);
});
