import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { ServicePage } from '@/screens/ui/frame';
import type { NoticeRow } from '../model/noticeRows';
import { NoticeBand } from './NoticeBand';

const row = (id: string, title: string, over: Partial<NoticeRow> = {}): NoticeRow => ({
  id,
  title,
  summary: `${title} 요약`,
  severity: 'WARNING',
  publishedAt: '12월 14일',
  until: null,
  maintenance: null,
  ...over,
});

function Page({ rows }: { rows: readonly NoticeRow[] }) {
  const [notices, setNotices] = useState(rows);
  return (
    <ServicePage
      layout="single"
      title="고객센터"
      homeHref="/"
      topNotice={(inner) => (
        <NoticeBand
          notices={notices}
          inner={inner}
          onClose={(id) => setNotices((current) => current.filter((notice) => notice.id !== id))}
        />
      )}
    >
      본문
    </ServicePage>
  );
}

const close = () => screen.getByRole('button', { name: '이 공지 닫기' });

describe('NoticeBand', () => {
  it('shows one notice with its kind, its time and the ways on', () => {
    render(
      <NoticeBand
        inner="max-w-110"
        notices={[
          row('a', '새벽 점검', {
            severity: 'MAINTENANCE',
            maintenance: '12월 20일 오전 2:00~4:00',
          }),
          row('b', '신청 마감'),
          row('c', '학교 메일'),
        ]}
      />,
    );
    const band = screen.getByRole('region', { name: '공지' });
    expect(band).toHaveTextContent('점검·새벽 점검');
    expect(band).toHaveTextContent('점검 시간 12월 20일 오전 2:00~4:00');
    expect(band).not.toHaveTextContent('신청 마감');
    expect(screen.getByRole('link', { name: '자세히 보기' })).toHaveAttribute('href', '/notices/a');
    expect(screen.getByRole('link', { name: '공지 2개 더 보기' })).toHaveAttribute(
      'href',
      '/notices',
    );
  });

  it('draws nothing without a notice', () => {
    const { container } = render(<NoticeBand inner="max-w-110" notices={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the keyboard on the next band, then on the page title once no band is left', () => {
    render(<Page rows={[row('a', '첫 공지'), row('b', '둘째 공지')]} />);
    close().focus();
    fireEvent.click(close());
    expect(screen.getByRole('region', { name: '공지' })).toHaveTextContent('둘째 공지');
    expect(close()).toHaveFocus();

    fireEvent.click(close());
    expect(screen.queryByRole('region', { name: '공지' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: '고객센터' })).toHaveFocus();
  });
});
