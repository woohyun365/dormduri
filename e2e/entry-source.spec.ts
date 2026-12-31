import { expect, test, type Page } from '@playwright/test';
import { uniqueAuthE2eEmail, uniqueAuthE2eNickname } from './support/auth-accounts';
import {
  countsOfChannel,
  signupSourceOf,
  waitForCounting,
  writeCountingRows,
} from './support/entry-counting';
import { signUp } from './support/signup';

/**
 * Where a visitor came from, across the user Web, its API and the database: nothing is kept while the privacy policy in
 * effect does not say so; once it does, each step is counted once and the signup keeps the channel; and a signal that
 * does not get through leaves the signup as it was.
 */
const SIGNAL = '**/api/entry';

/** The Web sends no signal from a browser a program drives, which is every other journey here. */
async function browseAsAPerson(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
  });
}

const entryCookie = async (page: Page) =>
  (await page.context().cookies()).find(({ name }) => name.endsWith('entry-channel'));

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Entry source journeys', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });
  // The journeys change what the whole run counts, and their screens do not differ by width.
  test.skip(({ isMobile }) => isMobile, 'one run is enough');
  test.afterAll(() => writeCountingRows(false));

  test('keeps nothing in the browser while the privacy policy does not say that it counts', async ({
    page,
  }) => {
    await browseAsAPerson(page);
    const signal = page.waitForResponse(SIGNAL);
    await page.goto('/?gclid=journey');

    expect(await (await signal).json()).toEqual({ settled: true });
    expect(await entryCookie(page)).toBeUndefined();
    expect(countsOfChannel('AD')).toEqual({});
  });

  test('counts each step once, keeps the channel through the signup and then drops the cookie', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    writeCountingRows(true);
    await waitForCounting();
    await browseAsAPerson(page);
    const email = uniqueAuthE2eEmail('entry');

    let answered = 0;
    page.on('response', (response) => {
      if (new URL(response.url()).pathname === '/api/entry') answered += 1;
    });
    await page.goto('/signup?gclid=journey');
    await expect
      .poll(async () => (await entryCookie(page))?.value)
      .toMatch(/^AD\.SIGNUP\..*\.visited~signup_opened$/u);
    expect(await entryCookie(page)).toMatchObject({ httpOnly: true, sameSite: 'Lax' });

    // The cookie is there before the page hears of the answer that set it: one heard only after the reload would pass for
    // an answer to the page opened again.
    await expect.poll(() => answered).toBe(2);

    // Opened again, the page tells both steps again and neither is counted twice.
    await page.reload();
    await expect.poll(() => answered).toBe(4);
    expect(countsOfChannel('AD')).toEqual({ visited: 1, signup_opened: 1 });

    await signUp(page, { email, nickname: uniqueAuthE2eNickname() });
    expect(countsOfChannel('AD')).toEqual({
      visited: 1,
      signup_opened: 1,
      school_email_verified: 1,
    });
    expect(await entryCookie(page)).toBeUndefined();
    await expect.poll(() => signupSourceOf(email)).toEqual({ channel: 'AD', entryPage: 'SIGNUP' });
  });

  test('signs up the same when every signal is slow and then fails', async ({ page }) => {
    test.setTimeout(90_000);
    await browseAsAPerson(page);
    await page.route(SIGNAL, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      // The page may have given up on it, or be gone.
      await route.abort().catch(() => undefined);
    });
    const email = uniqueAuthE2eEmail('entry-blocked');

    await page.goto('/signup');
    await signUp(page, { email, nickname: uniqueAuthE2eNickname() });
    expect(await entryCookie(page)).toBeUndefined();
    await expect.poll(() => signupSourceOf(email)).toMatchObject({ channel: 'UNKNOWN' });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
});
