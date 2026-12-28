import { act, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import { DevicesScreen } from '@/screens/account/devices';
import { ReconsentScreen } from '@/screens/auth/reconsent';
import { SignupConsentStep } from '@/screens/auth/signup';
import { NoticeDetailScreen, NoticesScreen } from '@/screens/notices';
import { infoDetail, noticeRows } from '@/screens/notices/__stories__/fixtures';
import { NotificationsScreen, type InboxList } from '@/screens/notifications';
import {
  BlocksScreen,
  MeasureDetailScreen,
  RecordsScreen,
  ReportDetailScreen,
  RestrictedScreen,
  WithdrawalRequestScreen,
} from '@/screens/safety';
import {
  blocks,
  measureActive,
  records,
  reportActionTaken,
  reportReceived,
  restrictedSuspended,
} from '@/screens/safety/__stories__/fixtures';
import {
  CorrectionScreen,
  MeScreen,
  NicknameScreen,
  ProfileScreen,
  SettingsScreen,
  type ProfileAccount,
} from '@/screens/settings';
import { LOADING_QUIET_MS } from '@/screens/ui/model/loadState';
import {
  FaqScreen,
  InquiriesScreen,
  InquiryDetailScreen,
  SupportHomeScreen,
  type AppealedRead,
} from '@/screens/support';
import {
  faqs,
  inquiries,
  openInquiry,
  reportAppealInquiry,
} from '@/screens/support/__stories__/fixtures';

const loading = { status: 'loading' } as const;
const missing = { status: 'missing' } as const;
const failed = { status: 'unavailable' } as const;
const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
const visitor = { signedIn: false, returnTo: '/' } as const;
const bar = { logout: 'idle', onLogout: () => undefined } as const;
const summary = { kind: 'SUSPENSION', end: restrictedSuspended.end } as const;

type Read<T> =
  typeof loading | typeof missing | typeof failed | { readonly status: 'ready'; readonly value: T };
const noticePage = (notice: Read<typeof infoDetail>) => (
  <NoticeDetailScreen viewer={visitor} notice={notice} />
);
const inquiryPage = (inquiry: Read<typeof openInquiry>, appealed?: AppealedRead) => (
  <InquiryDetailScreen
    inquiry={inquiry}
    unreadCount={0}
    {...(appealed === undefined ? {} : { appealed })}
  />
);
const reportPage = (report: Read<typeof reportReceived>) => (
  <ReportDetailScreen report={report} unreadCount={0} />
);
const measurePage = (measure: Read<typeof measureActive>) => (
  <MeasureDetailScreen measure={measure} unreadCount={0} />
);
const restrictedPage = (
  restriction: Exclude<Read<typeof restrictedSuspended>, typeof missing>,
  session: typeof summary | null = summary,
) => <RestrictedScreen summary={session} restriction={restriction} bar={bar} />;
const withdrawalPage = (restriction: 'SUSPENDED' | null) => (
  <WithdrawalRequestScreen restriction={restriction} bar={bar} />
);
const inboxPage = (read: InboxList['read']) => (
  <NotificationsScreen
    all={{ read, more: 'idle' }}
    unread={{ read, more: 'idle' }}
    unreadCount={0}
  />
);

type HomeReads = Parameters<typeof SupportHomeScreen>[0]['reads'];
const helpPage = (reads: HomeReads) => (
  <SupportHomeScreen
    viewer={reads.inquiries ? { signedIn: true, unreadCount: 0 } : visitor}
    reads={reads}
  />
);
const faqPage = (read: HomeReads['faqs']) => <FaqScreen viewer={visitor} faqs={read} />;
const account: ProfileAccount = {
  nickname: '새벽의룸메',
  nicknameLock: { kind: 'open' },
  campus: '춘천',
  gender: '여성',
  college: 'IT대',
  birthYear: 2005,
  collegeBlock: 'COLLEGE_CHANGE_ALLOWANCE_EXHAUSTED',
  birthYearBlock: null,
};

/** The lines a screen reader hears now. */
const heard = () => screen.getAllByRole('status').map((line) => line.textContent);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// A live region speaks only when it was on the page before its words changed, so every page keeps the line of its read
// in one place from the first render to the end (#1528).
describe('the end of a read that took a while', () => {
  it.each<[string, ReactElement, ReactElement, string]>([
    ['a notice', noticePage(loading), noticePage(ready(infoDetail)), '공지를 불러왔어요.'],
    ['an inquiry', inquiryPage(loading), inquiryPage(ready(openInquiry)), '문의를 불러왔어요.'],
    ['a report', reportPage(loading), reportPage(ready(reportReceived)), '신고를 불러왔어요.'],
    ['a measure', measurePage(loading), measurePage(ready(measureActive)), '조치를 불러왔어요.'],
    [
      'the restriction',
      restrictedPage(loading, null),
      restrictedPage(ready(restrictedSuspended)),
      '조치 내용을 불러왔어요.',
    ],
    [
      'the withdrawal',
      withdrawalPage(null),
      withdrawalPage('SUSPENDED'),
      '조치 내용을 불러왔어요.',
    ],
    [
      'an empty inbox',
      inboxPage(loading),
      inboxPage(ready({ rows: [], hasMore: false })),
      '알림을 불러왔어요.',
    ],
    ['no notice', noticePage(loading), noticePage(missing), '공지를 찾을 수 없어요'],
    ['no inquiry', inquiryPage(loading), inquiryPage(missing), '문의를 찾을 수 없어요'],
    ['no report', reportPage(loading), reportPage(missing), '신고를 찾을 수 없어요'],
    ['no measure', measurePage(loading), measurePage(missing), '조치를 찾을 수 없어요'],
  ])('is told of %s', (_what, before, after, words) => {
    const { rerender } = render(before);
    act(() => vi.advanceTimersByTime(LOADING_QUIET_MS));
    const line = screen
      .getAllByRole('status')
      .find(({ textContent }) => textContent?.endsWith('불러오고 있어요.'));
    expect(line).toBeDefined();
    rerender(after);
    expect(line).toBeInTheDocument();
    expect(line).toHaveTextContent(words);
    expect(heard().filter((text) => text === words)).toHaveLength(1);
  });
});

// Every page that reads, in the phases of its read, and every read beside a page's own. A page whose failure shows none
// of its parts, or offers no way to read again, has nothing to keep.
type Phases = {
  loading: ReactElement;
  failed?: ReactElement;
  ready: readonly ReactElement[];
};
const nothing = () => undefined;
const chrome = { unreadCount: 0 } as const;
const settingsPage = (state: Parameters<typeof SettingsScreen>[0]['account']) => (
  <SettingsScreen account={state} />
);
const email = 'student@kangwon.ac.kr';
const mePage = (state: Parameters<typeof MeScreen>[0]['me']) => <MeScreen me={state} />;
const profilePage = (state: Parameters<typeof ProfileScreen>[0]['account']) => (
  <ProfileScreen account={state} />
);
const nicknamePage = (state: Parameters<typeof NicknameScreen>[0]['member']) => (
  <NicknameScreen
    member={state}
    value=""
    check={{ status: 'unchecked' }}
    submit={{ status: 'idle' }}
    onChange={nothing}
    onSubmit={nothing}
    onConfirm={nothing}
    onCancel={nothing}
  />
);
const collegePage = (state: Parameters<typeof CorrectionScreen>[0]['member']) => (
  <CorrectionScreen
    field="college"
    member={state}
    options={[]}
    value={null}
    submit={{ status: 'idle' }}
    onChange={nothing}
    onSubmit={nothing}
    onConfirm={nothing}
    onCancel={nothing}
  />
);
const devicesPage = (list: Parameters<typeof DevicesScreen>[0]['list']) => (
  <DevicesScreen
    list={list}
    now={new Date('2026-12-10T12:00:00+09:00')}
    confirming={null}
    ending={null}
    othersQuestion="closed"
    notice={null}
    focus={null}
    onAsk={nothing}
    onCancel={nothing}
    onConfirm={nothing}
    onRetry={nothing}
    onAskOthers={nothing}
    onConfirmOthers={nothing}
  />
);
const consentPage = (documents: Parameters<typeof SignupConsentStep>[0]['documents']) => (
  <SignupConsentStep
    documents={documents}
    checks={{ age: false, terms: false, collection: false }}
    stale={false}
    onChecksChange={nothing}
    onRetry={nothing}
    onNext={nothing}
    onBack={nothing}
  />
);
const reconsentPage = (documents: Parameters<typeof ReconsentScreen>[0]['documents']) => (
  <ReconsentScreen
    documents={documents}
    checks={{}}
    stale={false}
    result={null}
    submit="idle"
    focus={null}
    logout="idle"
    onCheck={nothing}
    onSubmit={nothing}
    onRetry={nothing}
    onLogout={nothing}
  />
);
const noticesPage = (state: Parameters<typeof NoticesScreen>[0]['notices']) => (
  <NoticesScreen viewer={visitor} notices={state} />
);
const inquiriesPage = (state: Parameters<typeof InquiriesScreen>[0]['inquiries']) => (
  <InquiriesScreen {...chrome} inquiries={state} />
);
const recordsPage = (state: Parameters<typeof RecordsScreen>[0]['records']) => (
  <RecordsScreen {...chrome} records={state} />
);
const blocksPage = (state: Parameters<typeof BlocksScreen>[0]['blocks']) => (
  <BlocksScreen {...chrome} blocks={state} />
);
const bundle = seedActiveLegalDocumentsBundle();
const owed = { kind: 'TERMS_OF_SERVICE', document: bundle.termsOfService } as const;
const members = (state: HomeReads['faqs'], own: HomeReads['inquiries']) =>
  helpPage({ faqs: state, inquiries: own });

const besideInquiry = (list: Parameters<typeof InquiryDetailScreen>[0]['list']) => (
  <InquiryDetailScreen {...chrome} inquiry={ready(openInquiry)} list={list} />
);
const besideNotice = (list: Parameters<typeof NoticeDetailScreen>[0]['list']) => (
  <NoticeDetailScreen viewer={visitor} notice={ready(infoDetail)} list={list} />
);

const pages: Record<string, Phases> = {
  settings: {
    loading: settingsPage(loading),
    failed: settingsPage(failed),
    ready: [
      settingsPage(ready({ email, recoveryEmail: { kind: 'none' } })),
      settingsPage(ready({ email })),
    ],
  },
  'settings whose recovery address is still read': {
    loading: settingsPage(ready({ email, recoveryEmail: 'loading' })),
    ready: [settingsPage(ready({ email, recoveryEmail: { kind: 'none' } }))],
  },
  'the hub': {
    loading: mePage(loading),
    failed: mePage(failed),
    ready: [mePage(ready({ nickname: '새벽의룸메', campus: '춘천', college: 'IT대' }))],
  },
  'the profile': {
    loading: profilePage(loading),
    failed: profilePage(failed),
    ready: [profilePage(ready(account))],
  },
  'the nickname': {
    loading: nicknamePage(loading),
    failed: nicknamePage(failed),
    ready: [
      nicknamePage(ready({ nickname: '새벽의룸메', lock: { kind: 'open' } })),
      nicknamePage(ready({ nickname: '새벽의룸메', lock: { kind: 'season' } })),
    ],
  },
  'the college': {
    loading: collegePage(loading),
    failed: collegePage(failed),
    ready: [collegePage(ready({ current: 'IT대', block: null }))],
  },
  'the devices': {
    loading: devicesPage(loading),
    failed: devicesPage(failed),
    ready: [devicesPage({ status: 'ready', devices: [] })],
  },
  'the consent of signup': {
    loading: consentPage(loading),
    failed: consentPage(failed),
    ready: [consentPage({ status: 'ready', bundle })],
  },
  reconsent: {
    loading: reconsentPage(loading),
    failed: reconsentPage(failed),
    ready: [reconsentPage({ status: 'ready', pending: [owed] })],
  },
  'the help center': {
    loading: members(loading, loading),
    failed: members(failed, failed),
    ready: [members(ready(faqs), ready(inquiries)), members(ready([]), ready([]))],
  },
  'the help center whose inquiries were read': {
    loading: members(loading, ready(inquiries)),
    failed: members(failed, ready(inquiries)),
    ready: [members(ready(faqs), ready(inquiries))],
  },
  'the help center of a visitor': {
    loading: helpPage({ faqs: loading }),
    failed: helpPage({ faqs: failed }),
    ready: [helpPage({ faqs: ready(faqs) })],
  },
  'the questions': {
    loading: faqPage(loading),
    failed: faqPage(failed),
    ready: [faqPage(ready(faqs)), faqPage(ready([]))],
  },
  'the inquiries': {
    loading: inquiriesPage(loading),
    failed: inquiriesPage(failed),
    ready: [inquiriesPage(ready({ rows: inquiries, hasMore: false }))],
  },
  'an inquiry': {
    loading: inquiryPage(loading),
    failed: inquiryPage(failed),
    ready: [inquiryPage(ready(openInquiry)), inquiryPage(ready(reportAppealInquiry))],
  },
  'the record of an appeal': {
    loading: inquiryPage(ready(reportAppealInquiry), 'loading'),
    ready: [
      inquiryPage(ready(reportAppealInquiry), {
        title: '프로필 · 룸메 후보 신고',
        path: '/account/records/reports/r3',
      }),
      inquiryPage(ready(reportAppealInquiry), null),
    ],
  },
  notices: {
    loading: noticesPage(loading),
    failed: noticesPage(failed),
    ready: [noticesPage(ready({ rows: noticeRows, hasMore: false }))],
  },
  'a notice': {
    loading: noticePage(loading),
    failed: noticePage(failed),
    ready: [noticePage(ready(infoDetail))],
  },
  'the inbox': {
    loading: inboxPage(loading),
    failed: inboxPage(failed),
    ready: [
      inboxPage(
        ready({
          rows: [
            { id: 'n1', kind: 'SUPPORT_TICKET_REPLIED', unread: true, at: '09:12', day: 'today' },
          ],
          hasMore: false,
        }),
      ),
    ],
  },
  'the records': {
    loading: recordsPage(loading),
    failed: recordsPage(failed),
    ready: [recordsPage(ready(records))],
  },
  'a report': {
    loading: reportPage(loading),
    failed: reportPage(failed),
    ready: [reportPage(ready(reportReceived)), reportPage(ready(reportActionTaken))],
  },
  'a measure': {
    loading: measurePage(loading),
    failed: measurePage(failed),
    ready: [measurePage(ready(measureActive))],
  },
  'the blocks': {
    loading: blocksPage(loading),
    failed: blocksPage(failed),
    ready: [blocksPage(ready({ rows: blocks, hasMore: false }))],
  },
  'the restriction': {
    loading: restrictedPage(loading),
    failed: restrictedPage(failed),
    ready: [restrictedPage(ready(restrictedSuspended))],
  },
  'the restriction before the session is checked': {
    loading: restrictedPage(loading, null),
    ready: [restrictedPage(ready(restrictedSuspended))],
  },
  'the withdrawal request': {
    loading: withdrawalPage(null),
    ready: [withdrawalPage('SUSPENDED')],
  },
  'the inquiries beside an inquiry': {
    loading: besideInquiry(loading),
    ready: [besideInquiry(ready({ rows: inquiries, hasMore: false }))],
  },
  'the notices beside a notice': {
    loading: besideNotice(loading),
    ready: [besideNotice(ready({ rows: noticeRows, hasMore: false }))],
  },
};
const phases = Object.entries(pages);

/** What a reader sees on the page: its words, without the ones for screen readers and the failure's own box. */
function wordsSeen(root: Element): string[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const words: string[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent?.trim();
    const unseen = walker.currentNode.parentElement?.closest('.sr-only, .invisible, [role=alert]');
    if (text && !unseen) words.push(text);
  }
  return words;
}

// The rule of a page that reads (fe.ds.loading-skeleton): a box with a value still being read is blank as a whole, and
// what stands outside such a box is there from the start and stays.
describe('a page while it is read', () => {
  it.each(phases)('draws no word beside a bar in one box: %s', (_name, { loading: page }) => {
    const { container } = render(page);
    const places = [...container.querySelectorAll('[data-skeleton]')];
    expect(places.length).toBeGreaterThan(0);
    for (const place of places) {
      const box = place.closest('.border, dl, ul') ?? place;
      expect(wordsSeen(box)).toEqual([]);
      expect(box.querySelector('a, button, input, svg')).toBeNull();
    }
  });

  it.each(phases)('keeps every word it shows from the start: %s', (_name, page) => {
    for (const after of page.ready) {
      const { container, rerender, unmount } = render(page.loading);
      const before = wordsSeen(container);
      expect(before.length).toBeGreaterThan(0);
      rerender(after);
      expect(wordsSeen(container)).toEqual(expect.arrayContaining(before));
      unmount();
    }
  });

  // The failure's own box gives way to the read; the names and the ways that stood with it do not.
  it.each(phases.filter(([, { failed: page }]) => page))(
    'takes away nothing when a failed read runs again: %s',
    (_name, page) => {
      const { container, rerender } = render(page.loading);
      rerender(page.failed!);
      const before = wordsSeen(container).filter((word) => word !== '다시 불러오기');
      rerender(page.loading);
      expect(wordsSeen(container)).toEqual(expect.arrayContaining(before));
    },
  );

  it.each<[string, ReactElement, string, string]>([
    ['the settings', pages.settings!.failed!, '계정', '비밀번호 변경'],
    ['the profile', pages['the profile']!.failed!, '학교 정보', '단과대'],
  ])('opens the rows of %s after a read that failed', (_what, page, section, name) => {
    render(page);
    const rows = within(screen.getByRole('region', { name: section }));
    expect(rows.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  });

  it('opens the rows of the hub after a read that failed', () => {
    render(pages['the hub']!.failed!);
    expect(screen.getByRole('link', { name: '프로필 보기' })).toBeVisible();
  });

  // The page's own read and one beside it alike: a reader who does not see the bars hears that something is read, that it
  // runs long, and how it ended. The page itself draws nothing of a long read (Owner 2026-12-26).
  it.each(phases)('tells a screen reader of the read and of its end: %s', (_name, page) => {
    const { container, rerender } = render(page.loading);
    const drawn = wordsSeen(container);
    act(() => vi.advanceTimersByTime(LOADING_QUIET_MS));
    const lines = screen
      .getAllByRole('status')
      .filter(({ textContent }) => textContent?.endsWith('불러오고 있어요.'));
    expect(lines.length).toBeGreaterThan(0);
    act(() => vi.advanceTimersByTime(4_999 - LOADING_QUIET_MS));
    for (const line of lines) expect(line).toHaveTextContent(/불러오고 있어요\.$/u);
    act(() => vi.advanceTimersByTime(1));
    for (const line of lines)
      expect(line).toHaveTextContent(/불러오는 데 시간이 걸리고 있어요\.$/u);
    expect(wordsSeen(container)).toEqual(drawn);
    rerender(page.ready[0]!);
    for (const line of lines) {
      expect(line).toBeInTheDocument();
      expect(line).toHaveTextContent(/불러왔어요\.$/u);
    }
  });

  it.each<[string, ReactElement, ReactElement, RegExp]>([
    [
      'the record of an appeal',
      inquiryPage(ready(reportAppealInquiry), 'loading'),
      inquiryPage(ready(reportAppealInquiry), null),
      /^이의 신청한 신고 결과를 불러오지 못했어요$/u,
    ],
    [
      'the list beside a page',
      besideInquiry(loading),
      besideInquiry(failed),
      /^목록을 불러오지 못했어요$/u,
    ],
  ])(
    'tells a screen reader that %s could not be read, and goes on',
    (_what, before, after, words) => {
      const { rerender } = render(before);
      act(() => vi.advanceTimersByTime(LOADING_QUIET_MS));
      rerender(after);
      expect(heard().some((text) => words.test(text ?? ''))).toBe(true);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull();
      expect(screen.getByRole('textbox', { name: '추가 문의' })).toBeVisible();
    },
  );

  it('tells of the inquiries of the help center on their own', () => {
    const { rerender } = render(helpPage({ faqs: loading, inquiries: loading }));
    act(() => vi.advanceTimersByTime(LOADING_QUIET_MS));
    const line = screen.getByText('내 문의를 불러오고 있어요.');
    rerender(helpPage({ faqs: ready(faqs), inquiries: ready(inquiries) }));
    expect(line).toBeInTheDocument();
    expect(line).toHaveTextContent('내 문의를 불러왔어요.');
  });
});
