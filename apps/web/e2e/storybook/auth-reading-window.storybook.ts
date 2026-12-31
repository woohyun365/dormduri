import { expect, test, type Page } from '@playwright/test';
import { legalDocumentWindowCopy, pickerCopy } from '@/screens/auth/model/frameCopy';
import { signupAcademicCopy, signupConsentCopy } from '@/screens/auth/model/signupCopy';

// The window a legal document is read in, over the signup's consent step and the reconsent screen (Owner 2026-12-28): the
// whole screen on a phone and a window in the middle from md. Only its text scrolls, so the close button stays in view to
// the end, the bar says the title once the one over the text is out of sight, and the keyboard reaches the text. Measured
// in a browser because jsdom has no layout. The axe check of these stories is stories.storybook.ts's.
const STORIES = [
  'auth-page-signup--consent-document',
  'auth-page-signup--consent-document-light',
  'auth-page-reconsent--read-document',
  'auth-page-reconsent--read-document-light',
];

// The part of the screen's height the window takes: all of it under md, at most this much from md.
const VIEWPORTS = [
  { width: 390, height: 844, most: 1 },
  { width: 844, height: 390, most: 0.85 },
  { width: 768, height: 1024, most: 0.85 },
  { width: 1280, height: 800, most: 0.85 },
];

// A 1280×1024 screen enlarged to 400% (WCAG 1.4.10): the text keeps at least half of the screen's height there.
const ENLARGED = { width: 320, height: 256 };
const MD = 768;

async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
}

async function expectOnlyTheTextToScroll(page: Page, most: number) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const title = dialog.getByRole('heading', { level: 2 }).first();
  const close = dialog.getByRole('button', { name: legalDocumentWindowCopy.close });
  const name = (await title.textContent()) ?? '';
  const text = dialog.getByRole('region', { name });
  await expect(close).toBeFocused();

  const screen = page.viewportSize()!;
  const window = (await dialog.locator('> *').boundingBox())!;
  expect(window.height).toBeLessThanOrEqual(screen.height * most + 1);
  if (screen.width < MD) expect(window).toEqual({ x: 0, y: 0, ...screen });
  const before = await close.boundingBox();
  const titleInBar = dialog.locator('[aria-hidden="true"]').filter({ hasText: name });
  await expect(titleInBar).toBeHidden();

  await page.keyboard.press('Tab');
  await expect(text).toBeFocused();
  // The document is longer than the window, or the checks below say nothing.
  expect(
    await text.evaluate((element) => element.scrollHeight - element.clientHeight),
  ).toBeGreaterThan(0);
  await page.keyboard.press('End');
  await expect(text.locator('> *').last()).toBeInViewport();
  await expect
    .poll(() =>
      text.evaluate(
        (element) => element.scrollHeight - element.clientHeight - Math.round(element.scrollTop),
      ),
    )
    .toBeLessThanOrEqual(1);

  await expect(title).not.toBeInViewport();
  await expect(titleInBar).toBeVisible();
  expect(await close.boundingBox()).toEqual(before);
  await expect(close).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
  expect(await text.evaluate((element) => getComputedStyle(element).overscrollBehaviorY)).toBe(
    'contain',
  );
}

for (const { most, ...viewport } of VIEWPORTS) {
  const size = `${viewport.width}×${viewport.height}`;

  for (const id of STORIES) {
    test(`${id} scrolls the document's text only at ${size}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openStory(page, id);
      await expectOnlyTheTextToScroll(page, most);
    });
  }

  // What a table keeps for screen readers only is placed absolutely: it must not lengthen the window.
  test(`the privacy policy scrolls its text only at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'auth-page-signup--consent');
    await page
      .getByRole('button', { name: new RegExp(signupConsentCopy.privacyTitle, 'u') })
      .click();
    await expect(page.getByRole('dialog').getByRole('group').first()).toBeAttached();
    await expectOnlyTheTextToScroll(page, most);
  });
}

for (const id of STORIES) {
  test(`${id} keeps half of the screen for the text at 400%`, async ({ page }) => {
    await page.setViewportSize(ENLARGED);
    await openStory(page, id);
    await expectOnlyTheTextToScroll(page, 1);
    const text = await page.getByRole('dialog').getByRole('region').first().boundingBox();
    expect(text!.height).toBeGreaterThanOrEqual(ENLARGED.height / 2);
  });
}

// The list a phone opens is a window in the middle of the screen (Owner 2026-12-29): its title and close button stay in view
// and only the choices scroll. While more follow the last row fades; at the end the last choice is whole and nothing fades.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 390, height: 480 },
  { width: 667, height: 331 },
  ENLARGED,
]) {
  const size = `${viewport.width}×${viewport.height}`;

  test(`the select window stays within the screen and shows its last choice at ${size}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'auth-components-select--dark');
    await page.getByRole('combobox').first().click();
    const dialog = page.getByRole('dialog', {
      name: pickerCopy.title(signupAcademicCopy.collegeLabel),
    });
    const window = (await dialog.locator('> *').boundingBox())!;
    expect(window.height).toBeLessThanOrEqual(viewport.height * 0.9 + 1);
    // The layer it stands on leaves the page the room of its scrollbar, where a scrollbar takes room.
    const layer = (await dialog.boundingBox())!;
    expect(Math.abs(window.x * 2 + window.width - (layer.x * 2 + layer.width))).toBeLessThanOrEqual(
      2,
    );
    expect(Math.abs(window.y * 2 + window.height - viewport.height)).toBeLessThanOrEqual(2);
    await expect(dialog.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('button')).toBeInViewport({ ratio: 1 });
    const list = dialog.getByRole('listbox');
    const fade = () => list.evaluate((element) => getComputedStyle(element).maskImage);
    expect(
      await list.evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBeGreaterThan(0);
    expect(await dialog.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
    await expect(list.getByRole('option').first()).toBeInViewport({ ratio: 1 });
    expect(await fade()).not.toBe('none');

    // By the keyboard and by scrolling alike.
    const last = list.getByRole('option').last();
    await page.keyboard.press('End');
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect.poll(fade).toBe('none');
    await page.keyboard.press('Home');
    await expect.poll(fade).not.toBe('none');
    await list.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect.poll(fade).toBe('none');
    await expect(dialog.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
  });
}

// The row the keyboard is on is read whole: it stands over the part of the list that fades while more follows.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 390, height: 480 },
  { width: 667, height: 331 },
  ENLARGED,
]) {
  test(`no row the keyboard comes to fades in the select window at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'auth-components-select--dark');
    await page.getByRole('combobox').first().click();
    const list = page.getByRole('dialog').getByRole('listbox');
    const rows = await list.getByRole('option').count();
    const place = () =>
      list.evaluate((element) => {
        const row = document.getElementById(element.getAttribute('aria-activedescendant')!)!;
        const [box, own] = [element.getBoundingClientRect(), row.getBoundingClientRect()];
        const fades = getComputedStyle(element).maskImage !== 'none';
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return {
          over: own.top - box.top,
          // The last 28px of the list.
          under: box.bottom - own.bottom - (fades ? 1.75 * rem : 0),
        };
      });
    for (const key of ['ArrowDown', 'ArrowUp']) {
      for (let step = 1; step < rows; step += 1) {
        await page.keyboard.press(key);
        // The fade follows the scroll in the next frame.
        await expect
          .poll(async () => (await place()).under, { message: `${key} ${step}` })
          .toBeGreaterThanOrEqual(-0.5);
        expect((await place()).over, `${key} ${step}`).toBeGreaterThanOrEqual(-0.5);
      }
    }
  });
}
