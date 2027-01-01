import { expect, test, type Page } from '@playwright/test';
import { accountMenuCopy } from '@/screens/account/model/accountCopy';
import { deleteCopy } from '@/screens/account/model/deleteCopy';
import { recordsCopy } from '@/screens/safety/model/safetyCopy';
import { nicknameCopy } from '@/screens/settings/model/settingsCopy';
import { inquiriesCopy } from '@/screens/support/model/supportCopy';
import { revisionNoticeCopy } from '@/screens/ui/model/revisionNotices';

// The account frame's layout across the screens a signed-in member moves between (Owner 2026-12-14 visual
// review): the logo of the bar on top stays where it is from the arrival screen and the screen after leaving to the
// account pages and the exception screens at every width, the settings' menu and the title stand still from page to page
// (Owner 2026-12-28), the arrival screen's revision band keeps each line on one line from lg, and on a
// laptop's short screen the leave button, off in the season, is on the first screen. No class name or markup inside a
// line is pinned: a line is a link of the band, and one line tall holds all its words together.
async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

const BAR_STORIES = [
  'account-page-arrival--revision-notice',
  'account-page-delete--done',
  'account-page-password-change--dark',
  'account-page-delete--dark',
  'exception-page-not-found--dark',
  'exception-page-route-error--dark',
];

for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`the bar's logo stands at one place on the account screens at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const lefts: Record<string, number> = {};
    for (const id of BAR_STORIES) {
      await openStory(page, id);
      const box = await page
        .locator('#storybook-root header')
        .getByRole('link')
        .first()
        .boundingBox();
      expect(box, id).not.toBeNull();
      lefts[id] = Math.round(box!.x);
    }
    const accountPage = lefts['account-page-password-change--dark'];
    for (const id of BAR_STORIES)
      expect(lefts[id], `${id} at ${viewport.width}px`).toBe(accountPage);
  });
}

// The settings' pages beside the menu from lg, and the same pages under the way up below it. The hub has no way up.
const MENU_STORIES = [
  'account-page-password-change--dark',
  'settings-page-recovery-email--registered',
  'account-page-devices--dark',
  'settings-page-about--default',
  'account-page-delete--dark',
];

for (const width of [390, 768, 1024, 1280]) {
  test(`the menu and the title stand at one place on the settings' pages at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const beside = width >= 1024;
    const placeOf = async (id: string) => {
      await openStory(page, id);
      const title = await page.getByRole('heading', { level: 1 }).boundingBox();
      const menu = page.getByRole('navigation', { name: accountMenuCopy.name });
      await expect(menu).toHaveCount(beside ? 1 : 0);
      const list = beside ? await menu.boundingBox() : null;
      return [title!.x, title!.y, list?.x, list?.y].map((at) => at && Math.round(at));
    };
    const place = await placeOf(MENU_STORIES[0]!);
    for (const id of [...MENU_STORIES, ...(beside ? ['settings-page-hub--default'] : [])])
      expect(await placeOf(id), id).toEqual(place);
  });
}

// The help center's lists stand at the left end of the page with what they open beside them (Owner 2027-01-01). What stands
// in place of the whole list has nothing beside it, so it is in the middle of the page, and so is the ring that waits for it
// (Owner 2026-12-31).
for (const width of [1024, 1280, 1440]) {
  test(`what stands in place of a help center list is in the middle of the page at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const list of ['safety-page-records', 'support-page-inquiries'])
      for (const state of ['empty', 'unavailable', 'loading']) {
        await openStory(page, `${list}--${state}`);
        const main = (await page.getByRole('main').boundingBox())!;
        const mark = page.getByRole('main').locator('img, [data-skeleton="ring"]').first();
        await expect(mark).toBeAttached();
        const box = (await mark.boundingBox())!;
        expect(
          Math.abs(box.x + box.width / 2 - (main.x + main.width / 2)),
          `${list}--${state}`,
        ).toBeLessThanOrEqual(1);
      }
  });

  test(`a help center list with rows keeps its place at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const [id, unchosen] of [
      ['safety-page-records--default', recordsCopy.unchosen],
      ['support-page-inquiries--list', inquiriesCopy.unchosen],
    ] as const) {
      await openStory(page, id);
      const main = (await page.getByRole('main').boundingBox())!;
      const list = (await page.getByRole('main').getByRole('list').last().boundingBox())!;
      expect(Math.round(list.x - main.x), id).toBe(0);
      const beside = (await page.getByText(unchosen).locator('..').boundingBox())!;
      expect(Math.round(beside.x - main.x), id).toBe(348);
    }
  });
}

for (const viewport of [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`each revision band line fits on one line at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'account-page-arrival--revision-notice');
    const lines = page
      .getByRole('complementary', { name: revisionNoticeCopy.regionLabel })
      .getByRole('link');
    await expect(lines).not.toHaveCount(0);
    for (const [index, line] of (await lines.all()).entries()) {
      // The label and the sentence side by side, neither broken, fit the least height of a line.
      const box = await line.boundingBox();
      expect(box?.height, `line ${index + 1}: one line`).toBe(44);
    }
  });
}

for (const viewport of [
  { width: 1024, height: 768 },
  { width: 1366, height: 768 },
]) {
  test(`the leave button, off in the season, is on the first screen at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'account-page-delete--season-blocked');
    const button = page.getByRole('button', { name: deleteCopy.submit });
    await expect(button).toBeDisabled();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  });
}

// Why the member leaves is a list of eight in the question before leaving: on a low phone the list scrolls and the two
// answers stay on the screen (Owner 2026-12-27).
for (const viewport of [
  { width: 390, height: 664 },
  { width: 360, height: 560 },
]) {
  test(`both answers of the question before leaving are on the screen at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/iframe.html?id=account-page-delete--reason-chosen&viewMode=story');
    const dialog = page.getByRole('alertdialog', { name: deleteCopy.confirm.title });
    for (const name of [deleteCopy.confirm.cancel, deleteCopy.confirm.submit])
      await expect(dialog.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    // The last reason is reached by scrolling the list, and the answers are still there.
    const last = dialog.getByText(deleteCopy.reason.options.OTHER);
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    for (const name of [deleteCopy.confirm.cancel, deleteCopy.confirm.submit])
      await expect(dialog.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  });
}

// The field under the last reason (Owner 2026-12-31): it comes into view as the reason is chosen, with what it says under
// it, and the answers stay on the screen.
for (const viewport of [
  { width: 390, height: 664 },
  { width: 360, height: 560 },
  { width: 667, height: 331 },
]) {
  test(`the field for the last reason is on the screen once it is chosen at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/iframe.html?id=account-page-delete--note-choosing&viewMode=story');
    const dialog = page.getByRole('alertdialog', { name: deleteCopy.confirm.title });
    await dialog.getByRole('radio', { name: deleteCopy.reason.options.OTHER }).check();
    const field = dialog.getByRole('textbox', { name: deleteCopy.note.label });
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByText(deleteCopy.note.hint)).toBeInViewport({ ratio: 1 });
    for (const name of [deleteCopy.confirm.cancel, deleteCopy.confirm.submit])
      await expect(dialog.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
    await field.fill('직접 쓴 글\n'.repeat(20).trim());
    for (const name of [deleteCopy.confirm.cancel, deleteCopy.confirm.submit])
      await expect(dialog.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  });
}

// A phone on its side: the reasons stand two by two and the answers side by side, so four reasons are read without
// scrolling and the rest are reached under them (Owner 2026-12-27). The smallest phones keep both answers under the
// browser's bars too, with a row of reasons above them (all but its last line at 232).
for (const { width, height, whole, seen = 1 } of [
  { width: 667, height: 331, whole: 4 },
  { width: 750, height: 342, whole: 4 },
  { width: 844, height: 340, whole: 4 },
  { width: 667, height: 290, whole: 4 },
  { width: 640, height: 256, whole: 2 },
  { width: 568, height: 232, whole: 2, seen: 0.9 },
]) {
  test(`reasons and both answers of the question before leaving are on the screen at ${width}×${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/iframe.html?id=account-page-delete--reason-chosen&viewMode=story');
    const dialog = page.getByRole('alertdialog', { name: deleteCopy.confirm.title });
    const answersStay = async () => {
      for (const name of [deleteCopy.confirm.cancel, deleteCopy.confirm.submit]) {
        const answer = dialog.getByRole('button', { name });
        await expect(answer).toBeInViewport({ ratio: 1 });
        expect((await answer.boundingBox())?.height, name).toBeGreaterThanOrEqual(44);
        // Nothing lies over it: a list that does not keep to its own place would.
        await answer.click({ trial: true });
      }
    };
    const reasons = Object.values(deleteCopy.reason.options);
    await expect(dialog.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
    for (const reason of reasons.slice(0, whole))
      await expect(dialog.locator('label', { hasText: reason }), reason).toBeInViewport({
        ratio: seen,
      });
    await answersStay();
    const last = dialog.locator('label', { hasText: reasons.at(-1)! });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await answersStay();
  });
}

// A desktop screen enlarged to 400%: the title and the answers fill it, so the whole question scrolls and the list is
// not pressed to nothing between them.
test('each reason and answer of the question before leaving can be read at 320×256', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto('/iframe.html?id=account-page-delete--reason-chosen&viewMode=story');
  const dialog = page.getByRole('alertdialog', { name: deleteCopy.confirm.title });
  for (const reason of Object.values(deleteCopy.reason.options)) {
    const line = dialog.getByText(reason);
    await line.scrollIntoViewIfNeeded();
    await expect(line, reason).toBeInViewport({ ratio: 1 });
  }
  for (const name of [deleteCopy.confirm.cancel, deleteCopy.confirm.submit]) {
    const answer = dialog.getByRole('button', { name });
    await answer.scrollIntoViewIfNeeded();
    await expect(answer).toBeInViewport({ ratio: 1 });
  }
  // The wheel over the reasons moves the question back to its title: the list keeps no scroll of its own there.
  await dialog.getByText(deleteCopy.reason.options.OTHER).hover();
  await page.mouse.wheel(0, -1000);
  await expect(dialog.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 1 });
});

// The large words on a line have no box to ring: the line's color says the focus. A line in the danger color stays as it
// is, thin and red alone (Owner 2026-12-29), and the text cursor says it. In forced colors every edge has one color, so
// there an outline says it.
for (const id of ['settings-page-nickname--typed', 'settings-page-nickname--taken']) {
  test(`the keyboard's place shows on the line of ${id}`, async ({ page }) => {
    await openStory(page, id);
    const field = page.getByRole('textbox', { name: nicknameCopy.label });
    const look = () =>
      field.evaluate((element) => {
        const { outlineStyle, outlineWidth, borderBottomColor, borderBottomWidth, boxShadow } =
          getComputedStyle(element);
        return { outlineStyle, outlineWidth, borderBottomColor, borderBottomWidth, boxShadow };
      });
    const idle = await look();
    await field.focus();
    if (id.endsWith('--taken')) {
      await expect(field).toBeFocused();
      await expect(field).not.toHaveCSS('caret-color', /, 0\)$|transparent/);
      const { outlineStyle, borderBottomColor, borderBottomWidth, boxShadow } = idle;
      expect(outlineStyle).toBe('none');
      expect(await look()).toMatchObject({
        outlineStyle,
        borderBottomColor,
        borderBottomWidth,
        boxShadow,
      });
    } else {
      await expect.poll(look).not.toEqual(idle);
    }

    await page.emulateMedia({ forcedColors: 'active' });
    const { outlineStyle, outlineWidth } = await look();
    expect(outlineStyle).toBe('solid');
    expect(parseFloat(outlineWidth)).toBeGreaterThanOrEqual(2);
  });
}
