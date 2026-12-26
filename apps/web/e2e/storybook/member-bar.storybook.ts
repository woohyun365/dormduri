import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// The bar on top of the service's pages (fe.ds.member-bar): the logo, and each link of a member's bar, stand at one
// place on every page, whatever the page under the bar is wide, so nothing jumps when a member moves between pages. The
// pages are read from the build, one story each as the frame draws the same bar in every state, so a new page is held to it
// without a line here. The features below draw another bar: a page for someone who has not logged in, or one of its own.
const OTHER_BARS = ['Landing', 'Legal', 'Auth', 'Exception'];
// The pages only a suspended member opens: the bar holds a logout in the links' place. On every other page the first
// story is a member's, with the four links.
const WITHOUT_LINKS = ['Safety/Page/Restricted', 'Safety/Page/WithdrawalRequest'];

type IndexEntry = { id: string; title: string; type: 'story' | 'docs' };
const index = JSON.parse(
  readFileSync(resolve(process.cwd(), 'storybook-static/index.json'), 'utf8'),
) as { entries: Record<string, IndexEntry> };
const pages = new Map<string, IndexEntry>();
for (const entry of Object.values(index.entries)) {
  const [feature = '', kind] = entry.title.split('/');
  if (entry.type !== 'story' || kind !== 'Page' || OTHER_BARS.includes(feature)) continue;
  if (!pages.has(entry.title)) pages.set(entry.title, entry);
}
const features = Map.groupBy(pages.values(), ({ title }) => title.split('/')[0]!);

const WIDTHS = [390, 768, 1280, 1920];
// The page every other is held to, at each width: the member's hub, with every link in its bar.
const MEASURE = 'settings-page-me--hub';

/** Where the bar's logo and links start at each width, by the address each opens. */
async function placesOf(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.locator('#storybook-root header a').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const places: Record<number, { logo: number; links: Record<string, number> }> = {};
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    places[width] = await page.evaluate(() => {
      const [logo, ...links] = [
        ...document.querySelector('#storybook-root header')!.querySelectorAll('a'),
      ];
      const left = (link: Element) => Math.round(link.getBoundingClientRect().left);
      return {
        logo: left(logo!),
        links: Object.fromEntries(
          links
            .filter((link) => link.querySelector('svg'))
            .map((link) => [link.getAttribute('href')!, left(link)]),
        ),
      };
    });
  }
  return places;
}

// The widths are set here, so one project measures them all.
test.skip(({ isMobile }) => isMobile);

test('the build has the pages of a member', () => {
  expect([...features.keys()]).toEqual(expect.arrayContaining(['Account', 'Settings', 'Support']));
});

for (const [feature, stories] of features) {
  test(`the logo and the links of the bar stand at one place on the ${feature} pages`, async ({
    page,
  }) => {
    test.setTimeout(30_000 + stories.length * 5_000);
    const measure = await placesOf(page, MEASURE);
    for (const width of WIDTHS) expect(Object.keys(measure[width]!.links)).toHaveLength(4);
    for (const { id, title } of stories) {
      const places = await placesOf(page, id);
      for (const width of WIDTHS) {
        const { logo, links } = places[width]!;
        expect.soft(logo, `${id}: the logo at ${width}px`).toBe(measure[width]!.logo);
        expect
          .soft(links, `${id}: the links at ${width}px`)
          .toEqual(WITHOUT_LINKS.includes(title) ? {} : measure[width]!.links);
      }
    }
  });
}
