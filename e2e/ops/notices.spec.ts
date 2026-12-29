import { arrivalCopy } from '@web/screens/account/model/arrivalCopy';
import {
  maintenanceTime,
  noticeBandCopy,
  noticesCopy,
  noticeWindowCopy,
} from '@web/screens/notices/model/noticeCopy';
import { activityCopy } from '@web/screens/ui/model/activityCopy';
import { servicePaths } from '@web/screens/ui/model/servicePaths';
import type { Page, Request } from '@playwright/test';
import { loginOnScreen } from '../support/auth-accounts';
import { createOpsMember } from '../support/ops-members';
import { loginOperator } from '../support/ops-operators';
import { expect, test } from '../support/ops-recording';
import { BACKOFFICE_WEB_URL, USER_WEB_URL } from '../support/ports';

const DAY_MS = 24 * 60 * 60_000;
/** The user API keeps the public notices for 30 seconds (apps/api/src/engagement/notices/cache/global-notice.cache.ts). */
const SHOWN_WITHIN_MS = 45_000;

/** A `datetime-local` value of the Korean day after tomorrow at an hour. */
const koreanTime = (hour: string) =>
  `${new Date(Date.now() + 9 * 60 * 60_000 + 2 * DAY_MS).toISOString().slice(0, 10)}T${hour}`;

const CRITICAL = { title: '중요 공지 여정', summary: '모든 회원이 먼저 읽는 공지예요.' };
/** The hours `publish` writes, as the band shows them; the notice puts a label before them. */
const MAINTENANCE_HOURS = /2:00.*4:00/u;
const MAINTENANCE_TIME = new RegExp(`${maintenanceTime('')}.*${MAINTENANCE_HOURS.source}`, 'u');
const MAINTENANCE = { title: '점검 예고 여정', summary: '점검 동안 서비스가 멈춰요.' };

/** Writes a notice and publishes it, which asks for the passkey again. */
async function publish(
  operator: Page,
  { title, summary }: { title: string; summary: string },
  severity: 'CRITICAL' | 'MAINTENANCE',
) {
  await operator.goto('/notices/new');
  await operator.getByLabel('제목', { exact: true }).fill(title);
  await operator.getByLabel('요약', { exact: true }).fill(summary);
  await operator.getByLabel('본문', { exact: true }).fill(`${title} 본문`);
  await operator.getByLabel('중요도', { exact: true }).selectOption(severity);
  if (severity === 'MAINTENANCE') {
    await operator.getByLabel('점검 시작(KST)', { exact: true }).fill(koreanTime('02:00'));
    await operator.getByLabel('점검 끝(KST)', { exact: true }).fill(koreanTime('04:00'));
  }
  await operator.getByRole('button', { name: '초안 저장', exact: true }).click();
  await expect(operator.getByRole('heading', { level: 1, name: '공지 초안' })).toBeVisible();
  await operator.getByRole('button', { name: '지금 게시', exact: true }).click();
  await operator
    .getByRole('alertdialog', { name: '지금 게시' })
    .getByRole('button', { name: '게시하기', exact: true })
    .click();
  await expect(operator.getByText(/^공지를 게시했습니다\./u)).toBeVisible();
  return operator.url();
}

async function withdraw(operator: Page, address: string) {
  await operator.goto(address);
  await operator.getByRole('button', { name: '공지 내리기', exact: true }).click();
  await operator
    .getByRole('alertdialog', { name: '공지 내리기' })
    .getByRole('button', { name: '내리기', exact: true })
    .click();
  await expect(operator.getByText(/^공지를 내렸습니다\./u)).toBeVisible();
}

const noticeWindow = (page: Page) => page.getByRole('dialog', { name: CRITICAL.title });
const band = (page: Page) => page.getByRole('region', { name: noticeBandCopy.regionName });

const isBanner = (address: string) => new URL(address).pathname === '/api/notices/banner';
const isClosedRecord = (request: Request) =>
  new URL(request.url()).pathname === '/api/notices/dismissals' && request.method() === 'GET';

/**
 * The JSON of the next read `matches` picks that came to its end. A page that is left while it reads cuts the read off
 * and reads again; the cut one may have had its status already, and has no body to give.
 */
async function nextRead<Body>(page: Page, matches: (request: Request) => boolean): Promise<Body> {
  const request = await page.waitForEvent('requestfinished', matches);
  const response = await request.response();
  if (!response) throw new Error(`${request.url()} finished without a response`);
  return (await response.json()) as Body;
}

/**
 * The band with a notice after `arrive`, and no window. A window reads the texts of its notices as the band is drawn and
 * opens after them, so none is on its way when none was asked for.
 */
async function expectBandAlone(page: Page, arrive: () => Promise<unknown>, title: string) {
  const texts: string[] = [];
  const note = (request: Request) => {
    const { pathname } = new URL(request.url());
    if (/^\/api\/notices\/(?!banner$|dismissals$)[^/]+$/u.test(pathname)) texts.push(pathname);
  };
  page.on('request', note);
  await arrive();
  await expect(band(page)).toContainText(title);
  page.off('request', note);
  expect(texts, 'no window reads its notices').toEqual([]);
  await expect(noticeWindow(page)).toBeHidden();
}

/** Holds the page's notices back until the returned function is called. */
async function holdNotices(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    ({ href }) => isBanner(href),
    async (route) => {
      await released;
      await route.continue();
    },
  );
  return async () => {
    release();
    await page.unrouteAll({ behavior: 'wait' });
  };
}

/**
 * The arrival screen after `arrive` has read the notices, `published` of them, and shows neither window nor band. It draws
 * none before the member's record of closed ones answers, so with any published this waits for that record too.
 */
async function expectNoNotice(page: Page, arrive: () => Promise<void>, published: number) {
  const notices = nextRead<{ items: unknown[] }>(page, (request) => isBanner(request.url()));
  const record = published > 0 ? nextRead<{ noticeIds: unknown[] }>(page, isClosedRecord) : null;
  await arrive();
  await expect(page.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();
  expect((await notices).items).toHaveLength(published);
  if (record) {
    const { noticeIds } = await record;
    expect(noticeIds, 'the service keeps every notice the member closed').toHaveLength(published);
  }
  await expect(noticeWindow(page)).toBeHidden();
  await expect(band(page)).toBeHidden();
}

// Without retries: the notices of a failed attempt stay published, so a second attempt would meet them.
test.describe.configure({ retries: 0 });

/**
 * A critical and a maintenance notice are shown to every member, so this runs in a project of its own after the other journeys (playwright.config.ts).
 */
test('a critical and a maintenance notice reach members and leave when withdrawn', async ({
  openRecordedContext,
}) => {
  test.setTimeout(240_000);
  const operator = await loginOperator(
    await openRecordedContext('operator', { baseURL: BACKOFFICE_WEB_URL }),
    'operator-content',
  );
  const reauthenticated = operator.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/auth/reauthentication',
  );
  const critical = await publish(operator, CRITICAL, 'CRITICAL');
  expect((await reauthenticated).ok()).toBe(true);
  const maintenance = await publish(operator, MAINTENANCE, 'MAINTENANCE');

  const member = createOpsMember('notices');
  const phone = await openRecordedContext('member-phone', { baseURL: USER_WEB_URL });
  const page = await phone.newPage();
  await loginOnScreen(page, member);
  // An earlier journey may have read the notices just before these were published.
  await expect(async () => {
    await page.reload();
    await expect(noticeWindow(page)).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: SHOWN_WITHIN_MS });

  // The window takes the keyboard and gives it back to where it was, however it is closed. Esc counts for this visit only, so the next one opens it again.
  const helpCenter = page
    .getByRole('banner')
    .getByRole('link', { name: activityCopy.support, exact: true });
  const close = noticeWindow(page).getByRole('button', {
    name: noticeWindowCopy.close,
    exact: true,
  });
  for (const leave of [() => page.keyboard.press('Escape'), () => close.click()]) {
    const showNotices = await holdNotices(page);
    await page.reload();
    await helpCenter.focus();
    await expect(helpCenter).toBeFocused();
    await showNotices();
    await expect(close).toBeFocused();
    await leave();
    await expect(noticeWindow(page)).toBeHidden();
    await expect(helpCenter).toBeFocused();
  }

  // '닫기' counts for the day on this device, and the band keeps the notice.
  await expectBandAlone(page, () => page.reload(), CRITICAL.title);

  // On a second device the window opens with the notice's whole text, and the control in its corner counts as '닫기' does.
  const tablet = await (
    await openRecordedContext('member-tablet', { baseURL: USER_WEB_URL })
  ).newPage();
  await loginOnScreen(tablet, member);
  await expect(noticeWindow(tablet)).toContainText(`${CRITICAL.title} 본문`);
  await noticeWindow(tablet)
    .getByRole('button', { name: noticeWindowCopy.closeWindow, exact: true })
    .click();
  await expect(noticeWindow(tablet)).toBeHidden();
  await expectBandAlone(tablet, () => tablet.reload(), CRITICAL.title);

  // A third device still opens it; there the member sets both notices aside for good.
  const laptop = await (
    await openRecordedContext('member-laptop', { baseURL: USER_WEB_URL })
  ).newPage();
  await loginOnScreen(laptop, member);
  await noticeWindow(laptop)
    .getByRole('button', { name: noticeWindowCopy.hide, exact: true })
    .click();
  await expect(noticeWindow(laptop)).toBeHidden();

  // The band and the notice say when the maintenance starts and ends; the list says it in the notice's summary.
  await expect(band(laptop)).toContainText(MAINTENANCE.title);
  await expect(band(laptop)).toContainText(MAINTENANCE_HOURS);
  await band(laptop).getByRole('link', { name: MAINTENANCE.title }).click();
  await expect(laptop.getByRole('main')).toContainText(`${MAINTENANCE.title} 본문`);
  await expect(laptop.getByRole('main')).toContainText(MAINTENANCE_TIME);
  await laptop.goto(servicePaths.notices);
  await expect(laptop.getByRole('heading', { level: 1, name: noticesCopy.title })).toBeVisible();
  for (const { title } of [CRITICAL, MAINTENANCE]) {
    await expect(laptop.getByRole('main').getByRole('link', { name: title })).toBeVisible();
  }
  await expect(
    laptop.getByRole('main').getByRole('link', { name: MAINTENANCE.title }),
  ).toContainText(MAINTENANCE.summary);
  // A window hidden for good stays closed.
  await expectBandAlone(laptop, () => laptop.goto('/account'), MAINTENANCE.title);
  await band(laptop).getByRole('button', { name: noticeBandCopy.close, exact: true }).click();
  await expect(band(laptop)).toBeHidden();

  // The member's record alone holds after a new login on the first device: that device never closed the band, and what it
  // kept of the window is gone.
  await page.evaluate(() => localStorage.clear());
  await phone.clearCookies();
  await expectNoNotice(page, () => loginOnScreen(page, member), 2);

  await withdraw(operator, critical);
  await withdraw(operator, maintenance);
  await expect(async () => {
    await laptop.goto(servicePaths.notices);
    await expect(laptop.getByText(noticesCopy.empty.title, { exact: true })).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: SHOWN_WITHIN_MS, intervals: [1_000] });
  const other = await (
    await openRecordedContext('new-member', { baseURL: USER_WEB_URL })
  ).newPage();
  // The API keeps the band's bundle apart from the list, so it may still hold what the list has dropped.
  await expect(async () => {
    const [bundle] = await Promise.all([
      other.waitForResponse((response) => isBanner(response.url()), { timeout: 5_000 }),
      other.goto(servicePaths.notices),
    ]);
    expect(((await bundle.json()) as { items: unknown[] }).items).toHaveLength(0);
  }).toPass({ timeout: SHOWN_WITHIN_MS, intervals: [1_000] });
  await expectNoNotice(other, () => loginOnScreen(other, createOpsMember('notices-new')), 0);
});
