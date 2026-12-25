import { act, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoticeDetailScreen } from '@/screens/notices';
import { infoDetail } from '@/screens/notices/__stories__/fixtures';
import { NotificationsScreen, type InboxList } from '@/screens/notifications';
import {
  MeasureDetailScreen,
  ReportDetailScreen,
  RestrictedScreen,
  WithdrawalRequestScreen,
} from '@/screens/safety';
import {
  measureActive,
  reportReceived,
  restrictedSuspended,
} from '@/screens/safety/__stories__/fixtures';
import { InquiryDetailScreen } from '@/screens/support';
import { openInquiry } from '@/screens/support/__stories__/fixtures';

const loading = { status: 'loading' } as const;
const missing = { status: 'missing' } as const;
const ready = <T,>(value: T) => ({ status: 'ready', value }) as const;
const visitor = { signedIn: false, returnTo: '/' } as const;
const bar = { logout: 'idle', onLogout: () => undefined } as const;
const summary = { kind: 'SUSPENSION', end: restrictedSuspended.end } as const;

type Read<T> = typeof loading | typeof missing | { readonly status: 'ready'; readonly value: T };
const noticePage = (notice: Read<typeof infoDetail>) => (
  <NoticeDetailScreen viewer={visitor} notice={notice} />
);
const inquiryPage = (inquiry: Read<typeof openInquiry>) => (
  <InquiryDetailScreen inquiry={inquiry} unreadCount={0} />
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
    act(() => vi.advanceTimersByTime(300));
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

// What stands under a part that only some records have, or under words of any length, would move when the read is done, so
// its name waits.
describe('the names of a page while it is read', () => {
  it.each<[string, ReactElement, string, ReactElement]>([
    ['the thread', inquiryPage(loading), '주고받은 내용', inquiryPage(ready(openInquiry))],
    ['the steps', reportPage(loading), '처리 단계', reportPage(ready(reportReceived))],
    ['what was sent', reportPage(loading), '내가 보낸 신고', reportPage(ready(reportReceived))],
    [
      'the appeal against a restriction',
      restrictedPage(loading),
      '이의 신청',
      restrictedPage(ready(restrictedSuspended)),
    ],
    ['the reason', measurePage(loading), '사유', measurePage(ready(measureActive))],
    [
      'the ways that stay open',
      restrictedPage(loading),
      '지금 할 수 있는 일',
      restrictedPage(ready(restrictedSuspended)),
    ],
    [
      'the measure of a member not checked yet',
      restrictedPage(loading, null),
      '조치 내용',
      restrictedPage(loading),
    ],
  ])('leave out the one that could move: %s', (_what, before, name, after) => {
    const { rerender } = render(before);
    expect(screen.queryByText(name)).toBeNull();
    rerender(after);
    expect(screen.getAllByText(name)[0]).toBeVisible();
  });
});
