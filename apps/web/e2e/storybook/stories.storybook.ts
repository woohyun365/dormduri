import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// New screen layer and token sample stories in the Storybook static build. The existing stories
// are not checked here.
const CHECKED_IMPORT_PATHS = ['./src/screens/', './src/styles/tokens/'];
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

type IndexEntry = {
  id: string;
  title: string;
  name: string;
  importPath: string;
  type: 'story' | 'docs';
  tags?: string[];
};

const index = JSON.parse(
  readFileSync(resolve(process.cwd(), 'storybook-static/index.json'), 'utf8'),
) as { entries: Record<string, IndexEntry> };
const stories = Object.values(index.entries).filter(
  (entry) =>
    entry.type === 'story' &&
    CHECKED_IMPORT_PATHS.some((prefix) => entry.importPath.startsWith(prefix)),
);

async function openStory(page: Page, id: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  // Storybook shows the main area before it renders the story. Until then no text asks for a font and
  // document.fonts.ready is already resolved, so wait for the story first.
  await expect(page.locator('#storybook-root > *').first()).toBeAttached();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return errors;
}

test('the static build has new screen or token stories', () => {
  expect(stories.length).toBeGreaterThan(0);
});

// The preview decorator renders only knu-layer stories on the new layer background and fonts, so axe
// contrast and token values of a story without the tag would be judged on the legacy wrapper.
test('every checked story renders on the new layer', () => {
  expect(
    stories.filter((story) => !story.tags?.includes('knu-layer')).map((story) => story.id),
  ).toEqual([]);
});

for (const story of stories) {
  test.describe(`${story.title} / ${story.name}`, () => {
    test('renders without errors or axe violations', async ({ page }) => {
      const errors = await openStory(page, story.id);
      const results = await new AxeBuilder({ page })
        .include('#storybook-root')
        .withTags(AXE_TAGS)
        .analyze();
      const violations = results.violations.map(({ id, impact, nodes }) => ({
        id,
        impact,
        targets: nodes.map((node) => node.target.join(' ')),
      }));
      test.info().annotations.push({
        type: 'axe',
        description: `violations ${results.violations.length}, incomplete ${results.incomplete.length}, passes ${results.passes.map(({ id }) => id).join(' ')}`,
      });

      expect(errors).toEqual([]);
      expect(violations).toEqual([]);
    });

    // Token samples are compared by the values the browser computed, not by pixels: glyph edges move with
    // each Chromium release, so a screenshot baseline failed on every Playwright update (#1249).
    if (story.tags?.includes('token-values')) {
      test('shows the expected computed token values', async ({ page }) => {
        await openStory(page, story.id);
        const values = await page
          .locator('#storybook-root li')
          .evaluateAll((items) =>
            items.map(
              (item) =>
                `${item.querySelector('p')?.textContent ?? ''}: ${item.querySelector('code')?.textContent ?? ''}`,
            ),
          );
        expect(values.length).toBeGreaterThan(0);
        expect(`${values.join('\n')}\n`).toMatchSnapshot(`${story.id}.txt`);

        // The samples are judged in the layer font, not a fallback the font request left behind.
        const font = await page.evaluate(() => {
          const unquote = (name: string) => name.trim().replace(/^['"]|['"]$/g, '');
          const heading = document.querySelector('#storybook-root h1');
          const family = heading
            ? unquote(getComputedStyle(heading).fontFamily.split(',')[0] ?? '')
            : '';
          const loaded = [...document.fonts].some(
            (face) => unquote(face.family) === family && face.status === 'loaded',
          );
          return { family, loaded };
        });
        expect(font.loaded, `font ${font.family}`).toBe(true);
      });
    }
  });
}
