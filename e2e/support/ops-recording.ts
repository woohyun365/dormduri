import { renameSync } from 'node:fs';
import {
  test as base,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';

type OpenRecordedContext = (
  name: string,
  options?: Omit<BrowserContextOptions, 'recordVideo'>,
) => Promise<BrowserContext>;

/**
 * The operations journeys' `test`. Playwright's `video` setting records only the context of its own `page` fixture, and
 * a journey needs one per person, so `openRecordedContext` opens each with a recording. When the test ends it closes
 * them, which finishes the files, and names every page's video `<name>-<n>.webm` in the test's output directory.
 */
export const test = base.extend<{ openRecordedContext: OpenRecordedContext }>({
  openRecordedContext: async ({ browser }, use, testInfo) => {
    const opened: { name: string; context: BrowserContext; pages: Page[] }[] = [];
    await use(async (name, options) => {
      const context = await browser.newContext({
        ...options,
        recordVideo: { dir: testInfo.outputPath('recording') },
      });
      const pages: Page[] = [];
      context.on('page', (page) => pages.push(page));
      opened.push({ name, context, pages });
      return context;
    });
    for (const { name, context, pages } of opened) {
      await context.close();
      for (const [index, page] of pages.entries()) {
        const file = await page.video()!.path();
        renameSync(file, testInfo.outputPath(`${name}-${index + 1}.webm`));
      }
    }
  },
});
export { expect } from '@playwright/test';
