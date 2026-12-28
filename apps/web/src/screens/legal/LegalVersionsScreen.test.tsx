import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import {
  STORY_CHECKED_AT,
  privacyManyVersionsPage,
  privacyPage,
  privacyWithScheduledPage,
} from './__stories__/storyDocuments';
import { LegalVersionsScreen } from './index';
import { toLegalChangeSummaryView } from './model/legalDocumentModel';
import { legalScreenCopy } from './model/legalScreenCopy';

const published = { kind: 'published' } as const;
describe('the page of all versions (/privacy/versions)', () => {
  it('says of every version when it applies and what it changed, and opens it with one link', () => {
    const page = privacyManyVersionsPage();
    render(<LegalVersionsScreen page={page} source={published} />);
    expect(screen.getByRole('heading', { level: 1, name: '판 목록' })).toBeVisible();
    const rows = within(screen.getByRole('main')).getAllByRole('listitem');
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent('2026년 12월 26일 시행6판 · 지금 적용하는 판');
    expect(rows[1]).toHaveTextContent('2026년 12월 24일 시행5판 · 2026년 12월 25일까지');
    expect(rows[5]).toHaveTextContent('2026년 6월 22일 시행1판 · 2026년 11월 19일까지');

    // Its own address, the one in force too: only there does a version say what it changed (LB-R10).
    expect(rows.map((row) => within(row).getByRole('link').getAttribute('href'))).toEqual(
      page.versions.map(({ versionKey }) => `/privacy?version=${versionKey}`),
    );
    expect(within(rows[1] as HTMLElement).getByRole('link')).toHaveAccessibleName(
      '2026년 12월 24일 시행',
    );
    const { majorChanges } = toLegalChangeSummaryView(page.versions[0]?.changeSummary ?? '');
    expect(majorChanges.length).toBeGreaterThan(2);
    for (const change of majorChanges.slice(0, 2)) expect(rows[0]).toHaveTextContent(change);
    expect(rows[0]).not.toHaveTextContent(majorChanges[2] as string);
    expect(rows[0]).toHaveTextContent(`외 ${majorChanges.length - 2}가지`);
    expect(rows[5]).toHaveTextContent(page.versions[5]?.changeSummary ?? '(none)');
  });

  it('tells an announced version from the one that applies until the day before', () => {
    render(<LegalVersionsScreen page={privacyWithScheduledPage} source={published} />);
    const [scheduled, current] = within(screen.getByRole('main')).getAllByRole('listitem');
    const until = formatLegalDate(privacyWithScheduledPage.viewing.appliesUntil ?? '');
    expect(scheduled).toHaveTextContent('3판 · 시행 예정 판');
    expect(current).toHaveTextContent(`2판 · 지금 적용하는 판 · ${until}까지`);
  });

  it('leads up to its document, which the header marks as the place it belongs to', () => {
    render(<LegalVersionsScreen page={privacyPage} source={published} />);
    const trail = screen.getByRole('navigation', { name: '현재 위치' });
    expect(within(trail).getByRole('link', { name: '개인정보 처리방침' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    const documents = screen.getByRole('navigation', { name: legalScreenCopy.documentNavLabel });
    expect(within(documents).getByRole('link', { current: true })).toHaveAttribute(
      'href',
      '/privacy',
    );
  });

  it('says when the list is the one this server last kept', () => {
    render(
      <LegalVersionsScreen
        page={privacyManyVersionsPage()}
        source={{ kind: 'last-success', checkedAt: STORY_CHECKED_AT }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('2026년 11월 25일 18:30');
    expect(within(screen.getByRole('main')).getAllByRole('listitem')).toHaveLength(6);
  });
});
