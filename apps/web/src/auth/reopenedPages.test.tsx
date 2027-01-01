import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AUTH_ACCOUNT_RESTRICTED_CODE, AUTH_RECONSENT_REQUIRED_CODE } from '@repo/account-contract';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountApi, authApi } from '@/auth/api';
import { cutSessionCheck } from '@/auth/api/session-check';
import { dropMemory } from '@/auth/pageMemory';
import AccountDevicesPageClient from '@/auth/flows/account-devices/AccountDevicesPageClient';
import { expectDone } from '@/done/test-support/expectDone';
import NoticeDetailPageClient from '@/notices/NoticeDetailPageClient';
import NoticesPageClient from '@/notices/NoticesPageClient';
import type { NotificationFeed } from '@/notifications/feed/notificationFeed';
import { NotificationFeedContext } from '@/notifications/NotificationFeedProvider';
import NotificationsPageClient from '@/notifications/NotificationsPageClient';
import BlocksPageClient from '@/safety/BlocksPageClient';
import MeasureDetailPageClient from '@/safety/MeasureDetailPageClient';
import RecordsPageClient from '@/safety/RecordsPageClient';
import ReportDetailPageClient from '@/safety/ReportDetailPageClient';
import RestrictedPageClient from '@/safety/RestrictedPageClient';
import CorrectionPageClient from '@/settings/CorrectionPageClient';
import MePageClient from '@/settings/MePageClient';
import NicknamePageClient from '@/settings/NicknamePageClient';
import ProfilePageClient from '@/settings/ProfilePageClient';
import RecoveryEmailPageClient from '@/settings/RecoveryEmailPageClient';
import { blocksCopy } from '@/screens/safety';
import SettingsPageClient from '@/settings/SettingsPageClient';
import InquiriesPageClient from '@/support/InquiriesPageClient';
import InquiryDetailPageClient from '@/support/InquiryDetailPageClient';
import SupportHomePageClient from '@/support/SupportHomePageClient';
import { makeCurrentUser } from '@/test/current-user';
import { list, memberBff, signedIn, usual } from '@/test/member-bff';

const mockReplace = vi.fn();
const router = { replace: mockReplace, push: vi.fn(), prefetch: vi.fn() };
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => router,
}));

const SESSION = 'POST /api/auth/session/resolve';
const ME = 'GET /api/users/me';
/** The service itself failed, unlike a connection that is gone (@/connection). */
const FAILED = { status: 500, body: {} } as const;

// What a page opened again shows first (fe.state.last-value-first, Owner 2026-12-26): its last values, or its blank places
// when they may not be shown before the session is checked (AU-R76).
type Opened = {
  readonly page: ReactElement;
  readonly words: string;
  readonly blank?: true;
  /** How many failures it tells when none of its readings answers: one, unless its parts read apart. */
  readonly failures?: number;
};
const reading: Record<string, readonly Opened[]> = {
  'auth/flows/account-devices/AccountDevicesPageClient.tsx': [
    { page: <AccountDevicesPageClient />, words: 'Chrome · macOS' },
  ],
  'notices/NoticeDetailPageClient.tsx': [
    { page: <NoticeDetailPageClient id="a" mayBeSignedIn />, words: '공지 a' },
  ],
  'notices/NoticesPageClient.tsx': [
    { page: <NoticesPageClient severity={null} mayBeSignedIn />, words: '공지 a' },
  ],
  'notifications/NotificationsPageClient.tsx': [
    { page: <NotificationsPageClient />, words: '문의 t1' },
  ],
  'safety/BlocksPageClient.tsx': [{ page: <BlocksPageClient />, words: '막은 회원' }],
  'safety/MeasureDetailPageClient.tsx': [
    {
      page: <MeasureDetailPageClient id="sanction.e1" />,
      words: '기록만 남으며 이용 제한은 없습니다',
      blank: true,
    },
  ],
  // Its seasons start folded, so it reads none of their lists.
  'safety/RecordsPageClient.tsx': [{ page: <RecordsPageClient />, words: '이번 시즌' }],
  'safety/ReportDetailPageClient.tsx': [
    { page: <ReportDetailPageClient id="r1" />, words: '프로필 r1' },
  ],
  'settings/CorrectionPageClient.tsx': [
    { page: <CorrectionPageClient field="college" />, words: 'IT대' },
    { page: <CorrectionPageClient field="birthYear" />, words: '2004' },
  ],
  'settings/MePageClient.tsx': [{ page: <MePageClient />, words: '곰두리' }],
  'settings/NicknamePageClient.tsx': [{ page: <NicknamePageClient />, words: '곰두리' }],
  'settings/ProfilePageClient.tsx': [{ page: <ProfilePageClient />, words: '곰두리' }],
  'settings/RecoveryEmailPageClient.tsx': [
    { page: <RecoveryEmailPageClient />, words: 'me@example.com' },
  ],
  'settings/SettingsPageClient.tsx': [
    { page: <SettingsPageClient />, words: 'member@example.com' },
  ],
  'support/InquiriesPageClient.tsx': [{ page: <InquiriesPageClient />, words: '문의 t1' }],
  'support/InquiryDetailPageClient.tsx': [
    { page: <InquiryDetailPageClient id="t1" justSent={false} />, words: '처음 글' },
    {
      page: <InquiryDetailPageClient id="appeal" justSent={false} />,
      words: '이의 글',
      blank: true,
    },
  ],
  'support/SupportHomePageClient.tsx': [
    { page: <SupportHomePageClient mayBeSignedIn />, words: '질문 q1' },
    { page: <SupportHomePageClient category="ACCOUNT" mayBeSignedIn />, words: '질문 q1' },
    { page: <SupportHomePageClient openId="q1" mayBeSignedIn />, words: '질문 q1' },
  ],
};
// Pages with no value of a member's or of the service's to show again, and why.
const readingNone: Record<string, string> = {
  'auth/flows/account-arrival/AccountArrivalPageClient.tsx': 'draws from the session alone',
  'auth/flows/account-delete/AccountDeletePageClient.tsx': 'a form',
  'auth/flows/account-password/AccountPasswordPageClient.tsx': 'a form',
  'auth/flows/find-email/FindEmailPageClient.tsx': 'a form before a login',
  'auth/flows/login/LoginPageClient.tsx': 'a form before a login',
  'auth/flows/password-reset/PasswordResetPageClient.tsx': 'a form before a login',
  'auth/flows/reconsent/ReconsentPageClient.tsx': 'what is owed is asked anew each time',
  'auth/flows/signup/SignupPageClient.tsx': 'the documents to agree to are asked anew each time',
  'safety/RestrictedPageClient.tsx': 'the restriction never shows first (its own test below)',
  'safety/WithdrawalRequestPageClient.tsx': 'draws from the session alone',
  'support/NewInquiryPageClient.tsx': 'a form',
};

const src = path.join(process.cwd(), 'src');
const controllers = readdirSync(src, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('PageClient.tsx'))
  .map((file) => file.split(path.sep).join('/'));

const opened = Object.entries(reading).flatMap(([file, pages]) =>
  pages.map(({ failures = 1, ...page }) => ({ file, failures, ...page })),
);

/** The places left blank on the page, without a tab's that is not open. */
const blanks = () =>
  [...document.querySelectorAll('[data-skeleton]')].filter((place) => !place.closest('[hidden]'));
/** Whether the page has these words, in its text or in a field (the nickname's change holds the nickname now). */
const shows = (words: string) =>
  document.body.textContent.includes(words) ||
  [...document.querySelectorAll('input')].some(({ value }) => value.includes(words));

let bff: ReturnType<typeof memberBff>;
const settle = () => act(async () => new Promise((done) => setTimeout(done, 0)));

/** Presses the line of the season now in the records, whose list starts folded. */
const openSeason = () => fireEvent.click(screen.getByRole('button', { name: /이번 시즌/ }));

/** Opens the page, and in the records the season now, waits for what it reads, and leaves it. */
async function visit(page: ReactElement, words: string, season = false) {
  const { unmount } = render(page);
  if (season) {
    await screen.findByRole('button', { name: /이번 시즌/ });
    openSeason();
  }
  await waitFor(() => expect(shows(words)).toBe(true));
  await waitFor(() => expect(blanks()).toEqual([]));
  await settle();
  unmount();
}

/** Its page, and what the member does as soon as it is drawn: before the effects that run after the drawing. */
function AtOnce({ press, children }: { press: () => void; children: ReactNode }) {
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (pressed.current) return;
    pressed.current = true;
    press();
  });
  return children;
}

beforeEach(() => {
  bff = memberBff();
  mockReplace.mockReset();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a page opened again', () => {
  it('is decided for every page of the service', () => {
    expect(controllers.length).toBeGreaterThan(20);
    expect([...Object.keys(reading), ...Object.keys(readingNone)].sort()).toEqual(
      [...controllers].sort(),
    );
  });

  it.each(opened.filter(({ blank }) => !blank))(
    'shows its last values at once, and reads them again after the check: $file',
    async ({ page, words }) => {
      await visit(page, words);
      const before = bff.calls.length;
      const check = bff.hold(SESSION);

      render(page);
      expect(shows(words)).toBe(true);
      expect(blanks()).toEqual([]);
      await settle();
      const open = ['GET /api/notices', 'GET /api/notices/a', 'GET /api/support/faq'];
      const early = bff.calls.slice(before).filter((call) => !open.includes(call));
      expect(early).toEqual([SESSION]);

      check();
      await settle();
      const later = bff.calls.slice(before).filter((call) => call.startsWith('GET '));
      expect(later.length).toBeGreaterThan(0);
      expect(shows(words)).toBe(true);
      expect(blanks()).toEqual([]);
    },
  );

  it.each(opened.filter(({ blank }) => blank))(
    'waits for the check and the read where nothing may show first: $file',
    async ({ page, words }) => {
      await visit(page, words);
      const check = bff.hold(SESSION);
      render(page);
      await settle();
      expect(shows(words)).toBe(false);
      expect(blanks().length).toBeGreaterThan(0);
      check();
      await waitFor(() => expect(shows(words)).toBe(true));
    },
  );

  // The bar of these is the page's around them, which their route's layout draws.
  const around: Partial<Record<string, (page: ReactElement) => ReactElement>> = {
    'safety/MeasureDetailPageClient.tsx': (page) => (
      <RecordsPageClient openPath="/account/records/measures/sanction.e1">{page}</RecordsPageClient>
    ),
    'safety/ReportDetailPageClient.tsx': (page) => (
      <RecordsPageClient openPath="/account/records/reports/r1">{page}</RecordsPageClient>
    ),
    'support/InquiryDetailPageClient.tsx': (page) => (
      <InquiriesPageClient openId="t1">{page}</InquiriesPageClient>
    ),
  };
  it.each(opened)('keeps the unread count in its bar: $file', async ({ file, page: own }) => {
    const page = around[file]?.(own) ?? own;
    const bell = () => document.querySelector('a[href="/notifications"]');
    /** The page with a feed that knows this count. */
    const withCount = (count: number | null) => {
      const feed = {
        follow: () => () => undefined,
        unreadCount: () => count,
        onUnreadCount: () => () => undefined,
        markSeen: () => Promise.resolve(true),
        onArrival: () => () => undefined,
        onStale: () => () => undefined,
        onSeen: () => () => undefined,
      } as unknown as NotificationFeed;
      return (
        <NotificationFeedContext value={() => Promise.resolve(feed)}>
          {page}
        </NotificationFeedContext>
      );
    };
    const { unmount } = render(withCount(2));
    await waitFor(() => expect(bell()).toHaveTextContent('안 읽은 알림 2개'));
    unmount();

    // The next page's feed has not been told a count yet.
    render(withCount(null));
    expect(bell()).toHaveTextContent('안 읽은 알림 2개');
    await settle();
    await settle();
    expect(bell()).toHaveTextContent('안 읽은 알림 2개');
  });

  it('never shows the restriction before the check', async () => {
    const restricted = { ...signedIn(), restriction: { status: 'BANNED' } };
    bff.instead(SESSION, () => ({ status: 200, body: restricted }));
    const first = render(<RestrictedPageClient />);
    await waitFor(() => expect(blanks()).toEqual([]));
    first.unmount();
    bff.hold(SESSION);
    render(<RestrictedPageClient />);
    await settle();
    expect(blanks().length).toBeGreaterThan(0);
  });
});

const hub = <MePageClient />;
const openHub = () => visit(hub, '곰두리');
/** Opens the hub with its check held back: whether the member's last values are there. */
async function shownFirst() {
  bff.hold(SESSION);
  const { unmount } = render(hub);
  await settle();
  const shown = shows('곰두리');
  unmount();
  cutSessionCheck();
  bff.usual(SESSION);
  return shown;
}

describe('the values a tab holds', () => {
  it('are there for the next page', async () => {
    await openHub();
    expect(await shownFirst()).toBe(true);
  });

  it.each([
    ['a logout', 'POST /api/auth/logout', () => authApi.logout()],
    ['a withdrawal', 'POST /api/auth/delete-account', () => accountApi.deleteAccount('pw')],
    [
      'another login',
      'POST /api/auth/login',
      () => authApi.login('member@kangwon.ac.kr', 'password'),
    ],
  ])('are gone after %s', async (_what, call, send) => {
    await openHub();
    bff.instead(call, () => ({ status: 200, body: { success: true } }));
    await send();
    expect(await shownFirst()).toBe(false);
  });

  it.each([
    ['the login ended', { status: 'unauthenticated' }],
    ['another member is signed in', signedIn('user-2')],
    ['the account is suspended', { ...signedIn(), restriction: { status: 'BANNED' } }],
    ['a reconsent is owed', { ...signedIn(), reconsentRequired: true }],
  ])('leave the page and the tab once the check says %s', async (_what, session) => {
    await openHub();
    const answer = bff.hold(SESSION);
    bff.hold(ME);
    render(hub);
    expect(shows('곰두리')).toBe(true);
    answer({ status: 200, body: session });
    await settle();
    expect(shows('곰두리')).toBe(false);
    cleanup();
    expect(await shownFirst()).toBe(false);
  });

  it('leave the page while it is open when another tab logs in or out', async () => {
    await openHub();
    bff.hold(SESSION);
    render(hub);
    expect(shows('곰두리')).toBe(true);
    const other = new BroadcastChannel('dormduri-login');
    other.postMessage('changed');
    await waitFor(() => expect(shows('곰두리')).toBe(false));
    other.close();
    cleanup();
    expect(await shownFirst()).toBe(false);
  });

  it('are told to the other tabs to be dropped at a logout', async () => {
    const other = new BroadcastChannel('dormduri-login');
    const heard = vi.fn();
    other.onmessage = heard;
    bff.instead('POST /api/auth/logout', () => ({ status: 200, body: { success: true } }));
    await authApi.logout();
    await waitFor(() => expect(heard).toHaveBeenCalled());
    other.close();
  });

  it('are kept 15 minutes from the last check that said signed in', async () => {
    await openHub();
    const checkedAt = Date.now();
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(checkedAt + 14 * 60_000);
    expect(await shownFirst()).toBe(true);
    clock.mockReturnValue(checkedAt + 15 * 60_000 + 1_000);
    expect(await shownFirst()).toBe(false);
    // A check after that does not bring back what was read before it.
    await visit(<InquiriesPageClient />, '문의 t1');
    expect(await shownFirst()).toBe(false);
    clock.mockRestore();
  });

  it('stay when the check cannot answer', async () => {
    await openHub();
    bff.instead(SESSION, () => 'offline');
    const { unmount } = render(hub);
    await settle();
    unmount();
    bff.usual(SESSION);
    expect(await shownFirst()).toBe(true);
  });

  it('are gone after a call is refused for good', async () => {
    await openHub();
    bff.instead('GET /api/blocks', () => ({ status: 401, body: { code: 'UNAUTHENTICATED' } }));
    const { unmount } = render(<BlocksPageClient />);
    await settle();
    bff.instead(SESSION, () => ({ status: 200, body: { status: 'unauthenticated' } }));
    unmount();
    render(<BlocksPageClient />);
    await settle();
    cleanup();
    expect(await shownFirst()).toBe(false);
  });

  // The check that let the page in was answered before: the refusal alone says it.
  it.each([
    ['suspended', AUTH_ACCOUNT_RESTRICTED_CODE],
    ['waiting for a reconsent', AUTH_RECONSENT_REQUIRED_CODE],
  ])('are gone after a call is refused as %s', async (_what, code) => {
    await openHub();
    bff.instead('GET /api/blocks', () => ({ status: 403, body: { code } }));
    const { unmount } = render(<BlocksPageClient />);
    await waitFor(() => expect(bff.calls).toContain('GET /api/blocks'));
    await settle();
    unmount();
    expect(await shownFirst()).toBe(false);
  });

  it('leave what everyone may read', async () => {
    await visit(<SupportHomePageClient mayBeSignedIn />, '질문 q1');
    bff.instead('POST /api/auth/logout', () => ({ status: 200, body: { success: true } }));
    await authApi.logout();
    bff.hold(SESSION);
    render(<SupportHomePageClient mayBeSignedIn={false} />);
    expect(shows('질문 q1')).toBe(true);
  });
});

describe('a member of a computer others use too', () => {
  const everyones = /^(notices|support\/SupportHome)/;
  const members = opened.filter(({ file }) => !everyones.test(file));
  const visitAll = async () => {
    for (const { page, words } of members) await visit(page, words);
  };
  /** The pages that show one of the member's values before their check answers. */
  const showing = async () => {
    bff.hold(SESSION);
    const files: string[] = [];
    for (const { file, page, words } of members) {
      const { unmount } = render(page);
      await settle();
      if (shows(words)) files.push(file);
      unmount();
    }
    cutSessionCheck();
    return files;
  };
  /** Opens one page whose check answers this. */
  const checked = async (session: unknown) => {
    bff.instead(SESSION, () => ({ status: 200, body: session }));
    // The next member's own values do not come: they read the same here.
    bff.hold(ME);
    bff.hold('GET /api/blocks');
    const { unmount } = render(hub);
    await settle();
    unmount();
    bff.usual(ME);
    bff.usual('GET /api/blocks');
  };
  const done = () => ({ status: 200, body: { success: true } });

  it.each<[string, () => Promise<unknown>]>([
    [
      'a logout',
      () => {
        bff.instead('POST /api/auth/logout', done);
        return authApi.logout();
      },
    ],
    [
      'a withdrawal',
      () => {
        bff.instead('POST /api/auth/delete-account', done);
        return accountApi.deleteAccount('pw');
      },
    ],
    ['the end of the login', () => checked({ status: 'unauthenticated' })],
    ['another login', () => checked(signedIn('user-2'))],
    ['a suspension', () => checked({ ...signedIn(), restriction: { status: 'BANNED' } })],
  ])('leaves no value on any page after %s', async (_what, happen) => {
    await visitAll();
    const before = await showing();
    expect(before).toHaveLength(members.filter(({ blank }) => !blank).length);
    bff.usual(SESSION);
    await happen();
    expect(await showing()).toEqual([]);
  });

  it("leaves nothing in the browser's storages", async () => {
    await visitAll();
    const stored = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    for (const { words } of members) expect(stored).not.toContain(words);
    expect(stored).toBe('[{},{}]');
  });
});

describe('a press on values not checked yet', () => {
  const NICKNAME = 'POST /api/users/me/nickname/check';
  async function press() {
    await visit(<NicknamePageClient />, '곰두리');
    const answer = bff.hold(SESSION);
    bff.instead(NICKNAME, () => ({ status: 200, body: { result: 'AVAILABLE' } }));
    render(<NicknamePageClient />);
    fireEvent.change(screen.getByRole('textbox', { name: '닉네임' }), {
      target: { value: '새이름' },
    });
    fireEvent.click(screen.getByRole('button', { name: '바꾸기' }));
    await settle();
    expect(bff.calls).not.toContain(NICKNAME);
    return answer;
  }

  it('goes out once the check says it is the same member', async () => {
    const answer = await press();
    answer();
    await waitFor(() => expect(bff.calls).toContain(NICKNAME));
  });

  it('waits for the check also as soon as the page is drawn', async () => {
    const ALL_READ = 'POST /api/notifications/read-all';
    await visit(<NotificationsPageClient />, '문의 t1');
    const answer = bff.hold(SESSION);
    bff.instead(ALL_READ, () => ({ status: 200, body: { readAt: '2026-12-20T04:00:00.000Z' } }));
    const press = () => fireEvent.click(screen.getByRole('button', { name: '모두 읽음' }));
    render(
      <AtOnce press={press}>
        <NotificationsPageClient />
      </AtOnce>,
    );
    await settle();
    expect(bff.calls).not.toContain(ALL_READ);
    answer();
    await waitFor(() => expect(bff.calls).toContain(ALL_READ));
  });

  it.each([
    ['another member is signed in', signedIn('user-2')],
    ['the login ended', { status: 'unauthenticated' }],
  ])('goes nowhere when %s', async (_what, session) => {
    const answer = await press();
    answer({ status: 200, body: session });
    await settle();
    await settle();
    expect(bff.calls).not.toContain(NICKNAME);
  });
});

describe('a read again that fails', () => {
  it('keeps the last values under the failure the page already has, until it is read', async () => {
    await visit(<InquiriesPageClient />, '문의 t1');
    bff.instead('GET /api/support/tickets', () => FAILED);
    render(<InquiriesPageClient />);
    expect(await screen.findByRole('alert')).toHaveTextContent('문의를 불러오지 못했어요');
    expect(shows('문의 t1')).toBe(true);
    // Another try that fails says so again, and one that runs takes no second press.
    const retry = () => screen.getByRole('button', { name: '다시 불러오기' });
    const asked = () => bff.calls.filter((call) => call === 'GET /api/support/tickets').length;
    const answer = bff.hold('GET /api/support/tickets');
    const [told, before] = [screen.getByRole('alert'), asked()];
    fireEvent.click(retry());
    fireEvent.click(retry());
    await settle();
    // Both halves of the list, once each.
    expect(asked()).toBe(before + 2);
    expect(shows('문의 t1')).toBe(true);
    answer(FAILED);
    await waitFor(() => expect(told).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('문의를 불러오지 못했어요');
    bff.usual('GET /api/support/tickets');
    fireEvent.click(retry());
    expect(shows('문의 t1')).toBe(true);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(shows('문의 t1')).toBe(true);
  });

  // Every page the source has with a value to show again: also one written later has to be in the table above.
  const shownUnderFailure = opened.filter(
    ({ file, blank }) =>
      !blank &&
      ![
        'settings/RecoveryEmailPageClient.tsx',
        'auth/flows/account-devices/AccountDevicesPageClient.tsx',
      ].includes(file),
  );
  it.each(shownUnderFailure)(
    'stays under the last values of $file ($words) while they are read again, until they are read',
    async ({ page, words, failures }) => {
      await visit(page, words);
      const reads = [...new Set(bff.calls)].filter((call) => call.startsWith('GET '));
      reads.forEach((call) => bff.instead(call, () => FAILED));
      render(page);
      await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(failures));
      await settle();
      const stays = () => {
        expect(screen.getAllByRole('alert')).toHaveLength(failures);
        expect(shows(words)).toBe(true);
        expect(blanks()).toEqual([]);
      };
      const retryAll = () =>
        screen
          .getAllByRole('button', { name: '다시 불러오기' })
          .forEach((button) => fireEvent.click(button));
      stays();
      const answers = reads.map((call) => bff.hold(call));
      retryAll();
      await settle();
      stays();
      answers.forEach((answer) => answer(FAILED));
      await settle();
      await settle();
      await waitFor(stays);
      reads.forEach((call) => bff.usual(call));
      retryAll();
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
      expect(shows(words)).toBe(true);
    },
  );

  it.each([
    [
      'the devices',
      <AccountDevicesPageClient key="d" />,
      'Chrome · macOS',
      'GET /api/auth/sessions',
    ],
    [
      'the recovery address',
      <RecoveryEmailPageClient key="r" />,
      'me@example.com',
      'GET /api/auth/recovery-email',
    ],
  ])('takes %s off the page and out of the tab', async (_what, page, words, call) => {
    await visit(page, words);
    bff.instead(call, () => FAILED);
    const { unmount } = render(page);
    expect(shows(words)).toBe(true);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(shows(words)).toBe(false);
    unmount();
    bff.hold(SESSION);
    render(page);
    expect(shows(words)).toBe(false);
  });

  it('stays under the records of a season when more of them are asked for', async () => {
    const rows = Array.from({ length: 25 }, (_, index) => ({
      id: `e${index}`,
      targetType: 'PROFILE',
      targetNickname: `끝난 신고 ${index}`,
      targetWithdrawn: false,
      reason: 'OTHER',
      receivedAt: '2026-12-20T03:00:00.000Z',
      status: 'RESOLVED',
      reviewStartedAt: null,
      closedAt: '2026-12-20T03:00:00.000Z',
      outcome: 'NO_ACTION',
    }));
    const list = { items: rows, pageInfo: { hasNextPage: false, nextCursor: null } };
    bff.instead('GET /api/reports', () => ({ status: 200, body: list }));
    await visit(<RecordsPageClient />, '끝난 신고 0', true);
    bff.instead('GET /api/reports', () => FAILED);
    render(<RecordsPageClient />);
    openSeason();
    const line = screen.getByRole('button', { name: /이번 시즌/ });
    const season = within(document.getElementById(line.getAttribute('aria-controls') ?? '')!);
    const failure = '이 시즌 기록을 불러오지 못했어요';
    await waitFor(() => expect(season.getByText(failure)).toBeVisible());
    const shown = season.getAllByRole('listitem').length;
    fireEvent.click(season.getByRole('button', { name: '더 보기' }));
    await settle();
    await settle();
    expect(season.getByText(failure)).toBeVisible();
    expect(season.getAllByRole('listitem')).toHaveLength(shown);

    bff.instead('GET /api/reports', () => ({ status: 200, body: list }));
    fireEvent.click(season.getByRole('button', { name: '다시 불러오기' }));
    await waitFor(() => expect(season.queryByText(failure)).toBeNull());
    expect(season.queryByRole('alert')).toBeNull();
    fireEvent.click(season.getByRole('button', { name: '더 보기' }));
    await waitFor(() => expect(season.getAllByRole('listitem').length).toBeGreaterThan(shown));
  });

  it('brings more records of a season also when asked as soon as the page is drawn', async () => {
    const [record] = (
      usual('GET /api/reports', new URLSearchParams({ progress: 'RESOLVED' })) as {
        items: object[];
      }
    ).items;
    const items = Array.from({ length: 25 }, (_, index) => ({ ...record, id: `e${index}` }));
    bff.instead('GET /api/reports', () => ({ status: 200, body: list(items) }));
    await visit(<RecordsPageClient />, '프로필 r1', true);
    const season = () => {
      const line = screen.getByRole('button', { name: /이번 시즌/ });
      return within(document.getElementById(line.getAttribute('aria-controls') ?? '')!);
    };
    render(
      <AtOnce press={openSeason}>
        <RecordsPageClient />
      </AtOnce>,
    );
    const shown = season().getAllByRole('listitem').length;
    expect(shown).toBeGreaterThan(0);
    fireEvent.click(season().getByRole('button', { name: '더 보기' }));
    await waitFor(() => expect(season().getAllByRole('listitem').length).toBeGreaterThan(shown));
  });

  it('stays under the records of a season when the login changes, with the way to read them', async () => {
    await visit(<RecordsPageClient />, '프로필 r1', true);
    bff.instead('GET /api/reports', () => FAILED);
    render(<RecordsPageClient />);
    openSeason();
    const line = screen.getByRole('button', { name: /이번 시즌/ });
    const season = within(document.getElementById(line.getAttribute('aria-controls') ?? '')!);
    const failure = '이 시즌 기록을 불러오지 못했어요';
    await waitFor(() => expect(season.getByText(failure)).toBeVisible());
    act(() => dropMemory());
    // The page's own values went too, and come back with its way to read again.
    bff.usual('GET /api/reports');
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await screen.findByRole('button', { name: /이번 시즌/ });
    openSeason();
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await waitFor(() => expect(shows('프로필 r1')).toBe(true));
    await waitFor(() => expect(blanks()).toEqual([]));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the way to read a season again when the login changes after only that season failed', async () => {
    await visit(<RecordsPageClient />, '프로필 r1', true);
    bff.instead('GET /api/reports', (query) =>
      query.get('progress') === 'OPEN' ? { status: 200, body: list([]) } : FAILED,
    );
    render(<RecordsPageClient />);
    openSeason();
    const failure = '이 시즌 기록을 불러오지 못했어요';
    await waitFor(() => expect(screen.getByText(failure)).toBeVisible());
    await settle();
    act(() => dropMemory());
    expect(shows('프로필 r1')).toBe(false);
    expect(screen.getByText(failure)).toBeVisible();
    bff.usual('GET /api/reports');
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await waitFor(() => expect(shows('프로필 r1')).toBe(true));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['the help center', <SupportHomePageClient key="h" mayBeSignedIn />, '질문 q1', 0],
    ['the inquiries', <InquiriesPageClient key="i" />, '문의 t1', 2],
  ])(
    'stays in %s through checks that fail, and reads the values once one is answered',
    async (_what, page, words, own) => {
      await visit(page, words);
      const reads = () => bff.calls.filter((call) => call === 'GET /api/support/tickets').length;
      const before = reads();
      expect(before).toBe(own);
      bff.instead(SESSION, () => 'offline');
      render(page);
      await settle();
      const stays = () => shows(words) && screen.queryByRole('alert') === null;
      expect(stays()).toBe(true);

      let answer = bff.hold(SESSION);
      const again = () => act(async () => void window.dispatchEvent(new Event('online')));
      await again();
      answer(FAILED);
      await settle();
      expect(stays()).toBe(true);
      expect(reads()).toBe(before);

      answer = bff.hold(SESSION);
      await again();
      answer();
      await waitFor(() => expect(reads()).toBe(before + own));
      await settle();
      expect(stays()).toBe(true);
    },
  );

  it('takes a record that is gone out of the tab', async () => {
    const page = <InquiryDetailPageClient id="t1" justSent={false} />;
    await visit(page, '처음 글');
    bff.instead('GET /api/support/tickets/t1', () => ({
      status: 404,
      body: { code: 'NOT_FOUND' },
    }));
    const { unmount } = render(page);
    await waitFor(() => expect(shows('문의를 찾을 수 없어요')).toBe(true));
    expect(shows('처음 글')).toBe(false);
    unmount();
    bff.hold(SESSION);
    render(page);
    expect(shows('처음 글')).toBe(false);
  });
});

// The next page goes on from the list this page read itself, never from the last one the tab kept: that one's place in the
// list may be over.
describe('more of a list whose last rows are under a failure', () => {
  const next = { hasNextPage: true, nextCursor: 'c1' };
  /** The list with one row in each of its two pages. */
  function paged(call: string, key: string) {
    const asked: (string | null)[] = [];
    const reply = (query: URLSearchParams) => {
      const cursor = query.get('cursor');
      asked.push(cursor);
      const body = usual(call, query) as { items: readonly object[] };
      const rows =
        cursor === null
          ? body.items
          : body.items.map((row) => ({
              ...row,
              // Of another inquiry: the inbox has one row for all that is about the same one.
              ...('target' in row && { target: { type: 'SUPPORT_TICKET', id: 't2' } }),
              id: 'p2',
              [key]: '둘째 쪽',
            }));
      return {
        status: 200,
        body: {
          ...body,
          items: rows,
          // The half of the inquiries that has none ends with its first page.
          pageInfo: cursor === null && rows.length > 0 ? next : list([]).pageInfo,
        },
      };
    };
    return { asked, reply };
  }
  it.each([
    [
      'the inquiries',
      <InquiriesPageClient key="i" />,
      '문의 t1',
      'GET /api/support/tickets',
      'subject',
    ],
    [
      'the notices',
      <NoticesPageClient key="n" severity={null} mayBeSignedIn />,
      '공지 a',
      'GET /api/notices',
      'title',
    ],
    ['the blocks', <BlocksPageClient key="b" />, '막은 회원', 'GET /api/blocks', 'displayName'],
    [
      'the notifications',
      <NotificationsPageClient key="o" />,
      '문의 t1',
      'GET /api/notifications',
      'subject',
    ],
  ])('reads %s again before the page after them', async (_what, page, words, call, key) => {
    const { asked, reply } = paged(call, key);
    bff.instead(call, reply);
    await visit(page, words);
    bff.instead(call, (query) => {
      asked.push(query.get('cursor'));
      return FAILED;
    });
    render(page);
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
    const more = () => screen.getAllByRole('button', { name: '더 보기' })[0]!;
    const rows = screen.getAllByRole('listitem').length;

    // Still failing: nothing is put after the old rows, and the place of the button says so.
    asked.length = 0;
    fireEvent.click(more());
    await settle();
    await settle();
    expect(asked.filter((cursor) => cursor !== null)).toEqual([]);
    expect(screen.getAllByRole('listitem')).toHaveLength(rows);
    expect(screen.getAllByRole('alert')).toHaveLength(2);

    // Read again on its own, and then more of it.
    bff.instead(call, reply);
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    fireEvent.click(more());
    await waitFor(() => expect(shows('둘째 쪽')).toBe(true));
  });

  it.each([
    [
      'the inquiries',
      <InquiriesPageClient key="i" />,
      '문의 t1',
      'GET /api/support/tickets',
      'subject',
      // Both halves of the list.
      [null, null, 'c1'],
    ],
    [
      'the blocks',
      <BlocksPageClient key="b" />,
      '막은 회원',
      'GET /api/blocks',
      'displayName',
      [null, 'c1'],
    ],
  ])('goes on by itself once %s were read again', async (_what, page, words, call, key, reads) => {
    const { asked, reply } = paged(call, key);
    bff.instead(call, reply);
    await visit(page, words);
    bff.instead(call, () => FAILED);
    render(page);
    await screen.findByRole('alert');
    asked.length = 0;
    bff.instead(call, reply);
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    expect(screen.getByRole('button', { name: /불러오는 중/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await waitFor(() => expect(shows('둘째 쪽')).toBe(true));
    expect(asked).toEqual(reads);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('what the member changed or opened', () => {
  it('stays as it is when the values are read anew: what is being written, and the focus', async () => {
    await visit(<NicknamePageClient />, '곰두리');
    const check = bff.hold(SESSION);
    render(<NicknamePageClient />);
    const field = screen.getByRole('textbox', { name: '닉네임' });
    field.focus();
    fireEvent.change(field, { target: { value: '새이름' } });
    const before = bff.calls.length;
    const renamed = makeCurrentUser({ displayIdentity: { nickname: '바뀐이름' } });
    bff.instead(ME, () => ({ status: 200, body: renamed }));
    check();
    await waitFor(() => expect(bff.calls.slice(before)).toContain(ME));
    await settle();
    expect(screen.getByRole('textbox', { name: '닉네임' })).toBe(field);
    expect(field).toHaveValue('새이름');
    expect(field).toHaveFocus();
  });

  it.each([
    ['the inquiries', <InquiriesPageClient key="i" />, '문의 t1', 'GET /api/support/tickets'],
    [
      'the notices',
      <NoticesPageClient key="n" severity={null} mayBeSignedIn />,
      '공지 a',
      'GET /api/notices',
    ],
    ['the blocks', <BlocksPageClient key="b" />, '막은 회원', 'GET /api/blocks'],
    [
      'the records of a season',
      <RecordsPageClient key="r" />,
      '프로필 r1',
      'GET /api/reports',
      true,
    ],
    ['the notifications', <NotificationsPageClient key="m" />, '문의 t1', 'GET /api/notifications'],
  ])(
    'keeps the focus where it is when %s got one more',
    async (_what, page, words, call, season = false) => {
      await visit(page, words, season);
      const check = bff.hold(SESSION);
      bff.grow(call);
      render(page);
      if (season) openSeason();
      const rows = () => document.querySelectorAll('main li').length;
      const before = rows();
      const bell = document.querySelector<HTMLElement>('a[href="/notifications"]');
      bell?.focus();
      check();
      await waitFor(() => expect(rows()).toBeGreaterThan(before));
      await settle();
      expect(bell).toHaveFocus();
    },
  );

  it('is there the next time: a notification that was read', async () => {
    const page = <NotificationsPageClient />;
    const { unmount } = render(page);
    const row = await screen.findByRole('link', { name: /문의 t1/ });
    expect(row).toHaveTextContent('안 읽음');
    bff.instead('POST /api/notifications/n1/read', () => ({
      status: 200,
      body: { id: 'n1', readAt: '2026-12-20T04:00:00.000Z' },
    }));
    fireEvent.click(row);
    await settle();
    unmount();
    bff.hold(SESSION);
    render(page);
    expect(screen.getByRole('link', { name: /문의 t1/ })).not.toHaveTextContent('안 읽음');
  });

  it('is there and read again when its line opens: the records of an earlier season', async () => {
    const season = (seasonId: string, seasonLabel: string) => ({
      seasonId,
      seasonLabel,
      reportCount: 1,
      enforcementCount: 1,
    });
    bff.instead('GET /api/records/summary', () => ({
      status: 200,
      body: {
        seasons: [season('s2', '이번 시즌'), season('s1', '앞 시즌')],
        outsideSeason: { reportCount: 0, enforcementCount: 0 },
      },
    }));
    const line = () => screen.getByRole('button', { name: /앞 시즌/ });
    const list = () => document.getElementById(line().getAttribute('aria-controls') ?? '');
    const ended = () => bff.calls.filter((call) => call === 'GET /api/reports').length;

    const { unmount } = render(<RecordsPageClient />);
    await waitFor(() => expect(line()).toBeVisible());
    fireEvent.click(line());
    await waitFor(() => expect(list()).toHaveTextContent('프로필 r1'));
    unmount();

    render(<RecordsPageClient />);
    await settle();
    const before = ended();
    fireEvent.click(line());
    expect(list()).toHaveTextContent('프로필 r1');
    await settle();
    expect(ended()).toBe(before + 1);
    expect(list()).toHaveTextContent('프로필 r1');
  });
});

// The block list under a failure (#1590): unblocking there meets the read that takes the failure away.
describe('a block taken off under a failure', () => {
  const LIST = 'GET /api/blocks';
  const failure = blocksCopy.load.failed.title;
  const block = (id: string) => ({
    ...(usual(LIST) as { items: object[] }).items[0],
    id,
    blockedUserId: `u-${id}`,
    displayName: `회원 ${id}`,
  });
  const blocks = (ids: readonly string[], nextCursor: string | null = null) => ({
    status: 200,
    body: {
      ...(usual(LIST) as object),
      items: ids.map(block),
      pageInfo: { hasNextPage: nextCursor !== null, nextCursor },
    },
  });
  const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
  /** The page under a failure with these cards, unblocking a: answers that call. */
  async function unblockingFirst(ids: readonly string[], nextCursor: string | null) {
    bff.instead(LIST, () => blocks(ids, nextCursor));
    await visit(<BlocksPageClient />, '회원 a');
    bff.instead(LIST, () => FAILED);
    render(<BlocksPageClient />);
    expect(await screen.findByText(failure)).toBeVisible();
    const answer = bff.hold('DELETE /api/blocks/u-a');
    press(`${blocksCopy.unblock}: 회원 a`);
    const question = within(screen.getByRole('alertdialog'));
    fireEvent.click(question.getByRole('button', { name: `${blocksCopy.unblock}: 회원 a` }));
    await settle();
    return () =>
      answer({
        status: 200,
        body: { deleted: true, listMetadata: { serverTime: '2026-12-20T04:00:00.000Z' } },
      });
  }

  it('takes the failure off once the list is read again', async () => {
    const answer = await unblockingFirst(['a', 'b'], null);
    bff.instead(LIST, () => blocks(['b']));
    answer();
    await expectDone(blocksCopy.unblocked('회원 a'));
    await waitFor(() => expect(screen.queryByText(failure)).toBeNull());
    expect(shows('회원 b')).toBe(true);
  });

  it('never blanks the list when the last card leaves as the failure does', async () => {
    const answer = await unblockingFirst(['a'], 'c1');
    bff.instead(LIST, () => blocks(['a'], 'c1'));
    press(blocksCopy.load.failed.retry);
    await waitFor(() => expect(screen.queryByText(failure)).toBeNull());
    const read = Promise.withResolvers<void>();
    bff.instead(LIST, async () => {
      await read.promise;
      return blocks(['b']);
    });
    answer();
    await settle();
    await settle();
    await expectDone(blocksCopy.unblocked('회원 a'));
    expect(blanks()).toEqual([]);
    read.resolve();
    await waitFor(() => expect(shows('회원 b')).toBe(true));
    expect(blanks()).toEqual([]);
  });
});

// A read that draws its answer by itself is not made to say what the tab keeps of it, as usePageRead is.
describe('a read outside usePageRead', () => {
  const keepsNothing: Record<string, string> = {
    'auth/flows/reconsent/ReconsentPageClient.tsx': 'the documents to agree to are asked anew',
    'auth/flows/signup/steps/ConsentStep.tsx': 'the documents to agree to are asked anew',
    'safety/hooks/useRestrictedOnly.ts': 'the restriction never shows first',
  };

  it('keeps its last value too, or says why there is none', () => {
    const drawing = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) =>
        /import .*\b(afterSkeleton|useAfterSkeleton)\b/.test(
          readFileSync(path.join(src, file), 'utf8'),
        ),
      )
      .map((file) => file.split(path.sep).join('/'))
      .filter((file) => !/^hooks\/use(PageRead|AfterSkeleton)\.ts$/.test(file));
    const without = drawing.filter(
      (file) => !readFileSync(path.join(src, file), 'utf8').includes("from '@/auth/pageMemory'"),
    );
    expect(drawing).toContain('safety/hooks/useSeasonRecords.ts');
    expect(without.sort()).toEqual(Object.keys(keepsNothing).sort());
  });
});
