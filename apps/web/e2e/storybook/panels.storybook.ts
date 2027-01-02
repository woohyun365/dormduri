import { expect, test, type Page } from '@playwright/test';

// A panel on the ground of a tab's page (panel-surface): what is grey is drawn lighter on a dark panel than elsewhere, and
// a row's name stays on its line beside a long value.
const colorsAt = (page: Page) =>
  page.evaluate(() => {
    const roles = ['control-fill', 'control-fill-floating', 'stroke-subtle', 'fg-subtle'];
    const read = (host: Element) =>
      roles.map((role) => {
        const probe = host.appendChild(document.createElement('i'));
        probe.style.color = `var(--color-${role})`;
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
    const panel = document.querySelector('.panel-surface')!;
    const values = (names: string[]) =>
      names.map((name) => {
        const probe = panel.appendChild(document.createElement('i'));
        probe.style.color = `var(--color-${name})`;
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      });
    return {
      inside: read(panel),
      outside: read(panel.parentElement!),
      panelRoles: values([
        'control-fill-panel',
        'control-fill-panel',
        'stroke-panel',
        'fg-subtle-panel',
      ]),
    };
  });

for (const [story, same] of [
  ['light', true],
  ['dark', false],
] as const) {
  test(`what is grey on a ${story} panel has the panel's own colors, and nothing else has`, async ({
    page,
  }) => {
    await page.goto(`/iframe.html?id=ui-panels--${story}&viewMode=story`);
    await expect(page.getByRole('button', { name: '판 안의 단추' })).toBeVisible();
    const { inside, outside, panelRoles } = await colorsAt(page);
    expect(inside).toEqual(panelRoles);
    for (const [index, color] of inside.entries()) expect(color === outside[index]).toBe(same);
  });
}

test('the name of a row on a panel stays on one line beside a value too long for it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/iframe.html?id=ui-panels--light&viewMode=story');
  const row = page.getByRole('listitem').filter({ hasText: '이름과 값이 긴 줄' });
  await expect(row).toBeVisible();
  const lines = (text: string) =>
    row.getByText(text).evaluate((part) => {
      const words = document.createRange();
      words.selectNodeContents(part);
      return new Set([...words.getClientRects()].map((rect) => Math.round(rect.top))).size;
    });
  expect(await lines('이름과 값이 긴 줄')).toBe(1);
  expect(await lines('줄 하나에 들어가지 않는')).toBeGreaterThan(1);
  // Asks the page to scroll sideways: with the gutter kept for a scrollbar the two widths differ without any overflow.
  const sideways = await page.evaluate(() => {
    window.scrollTo({ left: 10_000, behavior: 'instant' });
    return window.scrollX;
  });
  expect(sideways).toBe(0);
});
