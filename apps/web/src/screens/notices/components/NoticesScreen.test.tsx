import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import { frameCopy } from '@/screens/ui/model/frameCopy';
import {
  maintenanceTime,
  noticeDetailCopy,
  noticesCopy,
  noticeSeverityLabels,
} from '../model/noticeCopy';
import type { NoticeDetail, NoticeRow } from '../model/noticeRows';
import { NoticeDetailScreen } from './NoticeDetailScreen';
import { NoticesScreen } from './NoticesScreen';

const row: NoticeRow = {
  id: 'n1',
  title: '새벽 점검',
  summary: '로그인을 쓸 수 없어요.',
  severity: 'MAINTENANCE',
  publishedAt: '12월 14일',
  until: '12월 20일 오전 4:00',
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

  it('opens a notice from its row, which says the maintenance time and the end', () => {
    list();
    const link = screen.getByRole('link', { name: /새벽 점검/ });
    expect(link).toHaveAttribute('href', '/notices/n1');
    expect(link).toHaveTextContent(maintenanceTime(row.maintenance!));
    expect(link).toHaveTextContent(`${row.publishedAt} · ${noticesCopy.until(row.until!)}`);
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
    expect(article).toHaveTextContent(maintenanceTime(row.maintenance!));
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
