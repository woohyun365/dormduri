import { expect, test, type Locator, type Page } from '@playwright/test';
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

// A question that asks something besides (Owner 2027-01-01). Its list scrolls between the title and the answers, and the end
// where more of it follows fades.
const fades = (question: Locator) =>
  question.evaluate((layer) => {
    const list = [...layer.querySelectorAll<HTMLElement>('*')].find((box) =>
      /auto|scroll/u.test(getComputedStyle(box).overflowY),
    )!;
    const look = getComputedStyle(list);
    const at = (name: string) =>
      look.maskImage === 'none' ? 0 : parseFloat(look.getPropertyValue(name));
    const box = list.getBoundingClientRect();
    return {
      above: at('--fade-above'),
      below: at('--fade-below'),
      top: box.top,
      bottom: box.bottom,
    };
  });

test('a question with a list shows all of it on a usual phone', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 });
  const question = await openQuestion(page, 'account-page-delete--confirming');
  for (const choice of await question.getByRole('radio').all()) {
    await expect(choice).toBeInViewport({ ratio: 1 });
  }
  const { above, below, top, bottom } = await fades(question);
  expect({ above, below }).toEqual({ above: 0, below: 0 });
  const last = (await question.locator('label').last().boundingBox())!;
  expect(last.y).toBeGreaterThan(top);
  expect(last.y + last.height).toBeLessThanOrEqual(bottom);
});

test('a longer list fades where it goes on, and the title and the answers stay', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 553 });
  const question = await openQuestion(page, 'account-page-delete--confirming');
  const shown = async () => {
    await expect(question.getByRole('heading')).toBeInViewport({ ratio: 1 });
    for (const answer of await question.getByRole('button').all()) {
      await expect(answer).toBeInViewport({ ratio: 1 });
    }
  };
  await shown();
  expect(await fades(question)).toMatchObject({ above: 0, below: 28 });
  await question.getByRole('radio').last().scrollIntoViewIfNeeded();
  await question.locator('fieldset').hover();
  await page.mouse.wheel(0, 1000);
  await expect.poll(async () => fades(question)).toMatchObject({ above: 28, below: 0 });
  await shown();
});

test('the field under the last choice opens in view, clear of the faded ends', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 659 });
  const question = await openQuestion(page, 'account-page-delete--note-choosing');
  await question.getByText('그 밖의 이유', { exact: true }).click();
  const field = question.getByRole('textbox');
  await expect(field).toBeVisible();
  await expect.poll(async () => (await fades(question)).above).toBe(28);
  const { below, top, bottom } = await fades(question);
  const box = (await field.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(top + 28);
  expect(box.y + box.height).toBeLessThanOrEqual(bottom - below);
});

for (const viewport of [
  { width: 393, height: 659 },
  { width: 667, height: 331 },
]) {
  test(`the line being written stands clear of the faded end at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const question = await openQuestion(page, 'account-page-delete--note-choosing');
    await question.getByText('그 밖의 이유', { exact: true }).click();
    const field = question.getByRole('textbox');
    await field.click();
    // More lines than the field shows, each a new one under the last.
    for (let line = 1; line <= 8; line += 1) {
      if (line > 1) await page.keyboard.press('Enter');
      await page.keyboard.type('가나다');
      await expect
        .poll(async () => {
          const end = await field.evaluate((area: HTMLTextAreaElement) => {
            const { paddingTop, lineHeight } = getComputedStyle(area);
            const written = area.value.split('\n').length * parseFloat(lineHeight);
            return (
              area.getBoundingClientRect().top + parseFloat(paddingTop) + written - area.scrollTop
            );
          });
          const { below, bottom } = await fades(question);
          return end <= bottom - below + 1.5;
        })
        .toBe(true);
    }
  });
}

test('the choice the keyboard moves to stands clear of the faded ends', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 553 });
  const question = await openQuestion(page, 'ui-dialogs--long-question-light');
  const choices = question.getByRole('radio');
  await choices.first().focus();
  const count = await choices.count();
  // Down to the last one and back up to the first.
  for (const key of ['ArrowDown', 'ArrowUp']) {
    for (let step = 1; step < count; step += 1) {
      await page.keyboard.press(key);
      const at = key === 'ArrowDown' ? step : count - 1 - step;
      await expect(choices.nth(at)).toBeFocused();
      await expect
        .poll(async () => {
          const { above, below, top, bottom } = await fades(question);
          const row = (await question.locator('label').nth(at).boundingBox())!;
          return row.y >= top + above - 0.5 && row.y + row.height <= bottom - below + 0.5;
        })
        .toBe(true);
    }
  }
});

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
