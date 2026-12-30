import { render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import {
  maintenanceName,
  noticeDetailCopy,
  noticesCopy,
  noticeSeverityLabels,
} from '../model/noticeCopy';
import type { ListedNotice, NoticeDetail } from '../model/noticeRows';
import { NoticeDetailScreen } from './NoticeDetailScreen';
import { NoticesScreen } from './NoticesScreen';

const row: ListedNotice = {
  id: 'n1',
  title: '새벽 점검',
  summary: '로그인을 쓸 수 없어요.',
  severity: 'MAINTENANCE',
  publishedAt: '12월 14일',
  month: '2026년 12월',
  maintenance: '12월 20일 오전 2:00~4:00',
};
const detail: NoticeDetail = { ...row, body: '첫 문단\n\n둘째 문단', updatedAt: '12월 15일' };
const guest = { signedIn: false, returnTo: '/notices' } as const;

const list = (props: Partial<ComponentProps<typeof NoticesScreen>> = {}) =>
  render(
    <NoticesScreen
      viewer={guest}
      notices={{ status: 'ready', value: { rows: [row], hasMore: false } }}
      {...props}
    />,
  );

describe('NoticesScreen', () => {
  it('links the kinds with the shown one marked, and the logo to the landing', () => {
    list({ severity: 'WARNING' });
    const kinds = screen.getByRole('navigation', { name: noticesCopy.kindsName });
    expect(kinds).toHaveTextContent(
      [noticesCopy.all, ...Object.values(noticeSeverityLabels)].join(''),
    );
    expect(screen.getByRole('link', { name: noticesCopy.all })).toHaveAttribute('href', '/notices');
    const here = screen.getByRole('link', { name: noticeSeverityLabels.WARNING });
    expect(here).toHaveAttribute('href', '/notices?severity=WARNING');
    expect(here).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: frameCopy.home })).toHaveAttribute('href', '/');
  });

  it('opens a notice from its row, which says its kind, its day and what it is about', () => {
    list();
    const link = screen.getByRole('link', { name: /새벽 점검/ });
    expect(link).toHaveAttribute('href', '/notices/n1');
    expect(link).toHaveTextContent(noticeSeverityLabels.MAINTENANCE);
    expect(link).toHaveTextContent(row.publishedAt);
    expect(link).toHaveTextContent(row.summary);
  });

  it('puts the notices under the month they were published in', () => {
    const rows = [
      { ...row, id: 'a' },
      { ...row, id: 'b' },
      { ...row, id: 'c', publishedAt: '2025년 12월 30일', month: '2025년 12월' },
    ];
    list({ notices: { status: 'ready', value: { rows, hasMore: false } } });
    const under = (month: string) =>
      within(screen.getByRole('heading', { level: 2, name: month }).closest('section')!)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href'));
    expect(under('2026년 12월')).toEqual(['/notices/a', '/notices/b']);
    expect(under('2025년 12월')).toEqual(['/notices/c']);
  });

  it('tells an empty kind from no notice at all', () => {
    const empty = { status: 'ready', value: { rows: [], hasMore: false } } as const;
    const { unmount } = list({ notices: empty });
    expect(screen.getByText(noticesCopy.empty.title)).toBeVisible();
    unmount();
    list({ notices: empty, severity: 'CRITICAL' });
    expect(screen.getByRole('link', { name: noticesCopy.emptyKind.action })).toHaveAttribute(
      'href',
      '/notices',
    );
  });

  it('draws the announced legal versions over the bar, and nothing without one', () => {
    const { unmount } = list({
      revisionNotices: [
        {
          kind: 'TERMS_OF_SERVICE',
          versionKey: '2027-01-15',
          status: 'scheduled',
          appliesFrom: '2027-01-15',
          appliesUntil: null,
          changeSummary: '변경 요약',
          consentRequired: false,
        },
      ],
    });
    const above = screen.getByRole('complementary', { name: '개정 예고' });
    expect(above).toHaveTextContent('이용약관');
    expect(
      above.compareDocumentPosition(screen.getByRole('banner')) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    unmount();
    list();
    expect(screen.queryByRole('complementary', { name: '개정 예고' })).toBeNull();
  });
});

describe('NoticeDetailScreen', () => {
  it('shows the paragraphs, the maintenance time and the last change', () => {
    render(<NoticeDetailScreen viewer={guest} notice={{ status: 'ready', value: detail }} />);
    expect(screen.getByRole('heading', { level: 1, name: '새벽 점검' })).toBeVisible();
    const article = screen.getByRole('article');
    expect(article).toHaveTextContent(`${maintenanceName} ${row.maintenance}`);
    expect(screen.getByText('둘째 문단')).toBeVisible();
    expect(article).toHaveTextContent(noticeDetailCopy.updated(detail.updatedAt!));
    expect(screen.getByRole('link', { name: noticeDetailCopy.back })).toHaveAttribute(
      'href',
      '/notices',
    );
  });

  it('says a notice that cannot be shown and the way to the list', () => {
    render(<NoticeDetailScreen viewer={guest} notice={{ status: 'missing' }} />);
    expect(
      screen.getByRole('heading', { level: 1, name: noticeDetailCopy.missing.title }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: noticeDetailCopy.missing.action })).toHaveAttribute(
      'href',
      '/notices',
    );
  });
});
