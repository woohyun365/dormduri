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
