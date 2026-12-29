// The browser side of the mockup tools: opens a mockup file, a story or an address in Chromium and measures it.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium } from '@playwright/test';

import { resolveArtifactPath } from '../../../../scripts/artifacts/paths.mjs';
import { measureScreen } from './measure.mjs';

export const WEB_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const TOKENS_CSS = join(WEB_ROOT, 'src/styles/tokens/tokens.generated.css');
const REPO_ROOT = resolve(WEB_ROOT, '../..');
const CONTENT_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

/** Where the tools write without --out. */
export const defaultOutput = (name) => resolveArtifactPath(REPO_ROOT, ['test', name]);

export const launch = () => chromium.launch();

/** Serves a Storybook static build on a free port of this machine. */
export async function serveDirectory(directory) {
  const root = resolve(directory);
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    const path = resolve(root, `.${decodeURIComponent(pathname)}`);
    const stats = path.startsWith(`${root}${sep}`)
      ? statSync(path, { throwIfNoEntry: false })
      : undefined;
    if (!stats?.isFile()) {
      response.writeHead(404).end();
      return;
    }
    const type = CONTENT_TYPES[extname(path)] ?? 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type });
    createReadStream(path).pipe(response);
  });
  await new Promise((done) => {
    server.listen(0, '127.0.0.1', done);
  });
  return {
    address: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

/** Runs `work` over the items, two at a time, and returns the results in the order of the items. */
export async function inPairs(items, work) {
  const results = [];
  const waiting = [...items.entries()];
  const lane = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift())
      results[next[0]] = await work(next[1]);
  };
  await Promise.all([lane(), lane()]);
  return results;
}

export async function openPage(browser, { width, height = 900, palette = 'light' }) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: palette,
    locale: 'ko-KR',
    reducedMotion: 'reduce',
    deviceScaleFactor: 1.5,
  });
  context.setDefaultTimeout(15_000);
  return context.newPage();
}

/** A mockup path may end with a query (`auth.html?solo`). */
export async function openMockup(page, path, base = process.cwd()) {
  const [, file, query] = /^([^?]*)(\?.*)?$/u.exec(path);
  await page.goto(`${pathToFileURL(resolve(base, file)).href}${query ?? ''}`);
  await settle(page, 300);
}

export async function openAddress(page, url) {
  const response = await page.goto(url);
  if (response && !response.ok()) throw new Error(`주소가 ${response.status()}로 답했습니다.`);
}

export async function openStory(page, address, id, palette) {
  const query = new URLSearchParams({ viewMode: 'story', id, args: `palette:${palette}` });
  await openAddress(page, `${address}/iframe.html?${query}`);
  await page.waitForFunction(() =>
    /sb-show-(?:main|error|nopreview)/u.test(document.body.className),
  );
  const story = page.locator('#storybook-root > *').first();
  await story.waitFor({ state: 'attached' }).catch(() => {
    throw new Error(`story를 그리지 못했습니다: ${id}`);
  });
}

export async function settle(page, wait) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(wait);
}

/** Measures the page without the ignored places. They keep their room, so the rest does not move. */
export async function measure(page, ignore = []) {
  if (ignore.length > 0)
    await page.addStyleTag({
      content: `:is(${ignore.join(', ')}), :is(${ignore.join(', ')}) * { visibility: hidden !important }`,
    });
  const items = await page.evaluate(measureScreen);
  if (!items.some(({ kind }) => kind === 'text')) throw new Error('화면에서 글을 읽지 못했습니다.');
  return items;
}
