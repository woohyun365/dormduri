import { expect, test, type Page } from '@playwright/test';

// What a page shows from the start stays where it is when its read ends (fe.ds.loading-skeleton): every word seen in the
// story that still loads and in a story of the same page after the read stands at the same height. The stories after the
// read are the ones whose data differs in what only the read tells (how many rows, which lines, how long). The names and
// the way back are what a member reads or presses meanwhile, so a word is compared, not a box. A story with a number has a
// box as long as only the read tells: the names under it may move that many pixels and no more.
type Ready = string | readonly [id: string, moves: number];
const READS: readonly { loading: string; ready: readonly Ready[] }[] = [
  {
    loading: 'support-page-home--loading',
    ready: ['support-page-home--usual-faqs'],
  },
  {
    loading: 'support-page-inquiries--loading',
    ready: ['support-page-inquiries--list', 'support-page-inquiries--empty'],
  },
  {
    loading: 'notifications-page-inbox--loading',
    ready: ['notifications-page-inbox--list', 'notifications-page-inbox--empty'],
  },
  {
    loading: 'notices-page-list--loading',
    ready: ['notices-page-list--member', 'notices-page-list--empty'],
  },
  {
    loading: 'support-page-faq--loading',
    ready: ['support-page-faq--usual'],
  },
  {
    loading: 'support-page-inquirydetail--loading',
    ready: [
      ['support-page-inquirydetail--open', 108],
      ['support-page-inquirydetail--resolved', 37],
      ['support-page-inquirydetail--appeal-revoked', 243],
      ['support-page-inquirydetail--report-appeal-sent', 264],
    ],
  },
  {
    loading: 'support-page-inquirydetail--appealed-record-reading',
    ready: ['support-page-inquirydetail--measure-appeal'],
  },
  {
    loading: 'settings-page-me--loading',
    ready: ['settings-page-me--hub', 'settings-page-me--no-unread'],
  },
  {
    loading: 'settings-page-profile--loading',
    ready: [
      'settings-page-profile--open',
      ['settings-page-profile--registered', 22],
      ['settings-page-profile--after-registration', 63],
    ],
  },
  {
    loading: 'settings-page-hub--loading',
    ready: ['settings-page-hub--default', 'settings-page-hub--no-recovery-email'],
  },
  {
    loading: 'account-page-devices--loading',
    ready: ['account-page-devices--dark', 'account-page-devices--only-this'],
  },
  {
    loading: 'notices-page-detail--loading',
    ready: ['notices-page-detail--info', 'notices-page-detail--maintenance'],
  },
  {
    loading: 'safety-page-records--loading',
    ready: ['safety-page-records--default', 'safety-page-records--empty'],
  },
  {
    loading: 'safety-page-blocks--loading',
    ready: ['safety-page-blocks--list', 'safety-page-blocks--empty'],
  },
  {
    loading: 'safety-page-reportdetail--loading',
    ready: [
      ['safety-page-reportdetail--received', 37],
      ['safety-page-reportdetail--action-taken', 390],
      'safety-page-reportdetail--bare',
    ],
  },
  {
    loading: 'safety-page-measuredetail--loading',
    ready: [
      'safety-page-measuredetail--active',
      'safety-page-measuredetail--ended',
      'safety-page-measuredetail--from-appeal',
    ],
  },
  {
    loading: 'safety-page-restricted--loading',
    ready: [
      ['safety-page-restricted--suspended', 26],
      ['safety-page-restricted--with-others', 171],
      ['safety-page-restricted--from-appeal', 65],
    ],
  },
  {
    loading: 'safety-page-restricted--checking',
    ready: [
      ['safety-page-restricted--suspended', 62],
      ['safety-page-restricted--banned', 62],
    ],
  },
  {
    loading: 'auth-page-reconsent--loading',
    ready: ['auth-page-reconsent--dark', 'auth-page-reconsent--one-owed'],
  },
  {
    loading: 'auth-page-signup--consent-loading',
    ready: ['auth-page-signup--consent'],
  },
];

/** Every word a page shows outside the places of what it reads, with the heights it stands at. */
async function wordsOf(page: Page, id: string): Promise<Record<string, number[]>> {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return page.evaluate(() => {
    const words: Record<string, number[]> = {};
    const walker = document.createTreeWalker(
      document.querySelector('#storybook-root')!,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent?.trim();
      const parent = walker.currentNode.parentElement;
      if (!text || !parent || parent.closest('.sr-only, [data-skeleton]')) continue;
      if (getComputedStyle(parent).visibility === 'hidden') continue;
      const range = document.createRange();
      range.selectNode(walker.currentNode);
      (words[text] ??= []).push(range.getBoundingClientRect().top + scrollY);
    }
    return words;
  });
}

for (const { loading, ready } of READS) {
  test(`${loading}: nothing shown from the start moves when the read ends`, async ({ page }) => {
    const before = await wordsOf(page, loading);
    expect(Object.keys(before).length).toBeGreaterThan(0);
    for (const story of ready) {
      const [id, moves] = typeof story === 'string' ? [story, 1] : story;
      const after = await wordsOf(page, id);
      const moved = Object.entries(before).flatMap(([word, tops]) => {
        const found = after[word];
        if (!found) return [];
        return tops.every((top) => found.some((at) => Math.abs(at - top) <= moves))
          ? []
          : [`${word}: ${tops.map(Math.round)} -> ${found.map(Math.round)}`];
      });
      expect.soft(moved, id).toEqual([]);
    }
  });
}
