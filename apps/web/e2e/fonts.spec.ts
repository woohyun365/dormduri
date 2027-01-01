import { expect, test } from '@playwright/test';

// The fonts are files of this app (src/styles/fonts). The root layout preloads the latin file of the layer font by an
// address it writes itself, so a real build is asked here whether that is the address the stylesheet uses: another one
// would be fetched beside it.
for (const [name, path] of [
  ['랜딩', '/'],
  ['로그인', '/login'],
  ['404', '/no-such-page'],
] as const) {
  test(`${name}: 글꼴을 이 사이트에서만 받고 latin 파일을 한 번만 받는다`, async ({
    page,
    baseURL,
  }) => {
    const fonts: URL[] = [];
    page.on('request', (request) => {
      if (request.resourceType() === 'font') fonts.push(new URL(request.url()));
    });

    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);

    expect(fonts.filter((url) => url.origin !== new URL(baseURL!).origin)).toEqual([]);
    const names = fonts.map((url) => url.pathname.split('/').at(-1) ?? '');
    expect(names.filter((file) => file.startsWith('NotoSansKR.latin.'))).toHaveLength(1);
    // Nothing draws in Geist, so no page fetches it.
    expect(names.filter((file) => file.startsWith('Geist'))).toEqual([]);
  });
}
