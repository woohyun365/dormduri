import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { faqArticles, inquiryStats, quietInquiryStats } from '../../ui/__stories__/faq-fixtures';
import { faqListQuery, readFaqListAddress } from './faq-list-address';
import { FaqListScreen } from './FaqListScreen';

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
afterEach(() => router.push.mockReset());

const props = { articles: faqArticles, canEdit: true, address: {}, stats: inquiryStats } as const;
const href = (name: string) => screen.getByRole('link', { name }).getAttribute('href');
const rows = (table: string) =>
  within(screen.getByRole('region', { name: table }))
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );

describe('FaqListScreen', () => {
  it('shows each article with its state and its order on each surface', async () => {
    render(<FaqListScreen {...props} />);
    expect(rows('FAQ 목록').map((cells) => cells.slice(1, 5))).toEqual([
      ['계정', '게시 중', '10', '10'],
      ['매칭', '초안', '45', '—'],
      ['시즌', '게시 중', '90', '—'],
      ['매칭', '초안', '—', '—'],
    ]);
    await userEvent.click(screen.getByRole('button', { name: '새 FAQ 쓰기' }));
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/faq/new');
  });

  it('counts the inquiries of the period by category and by article', () => {
    render(<FaqListScreen {...props} />);
    expect(rows('분류별 문의 수').map((cells) => cells[1])).toEqual(
      inquiryStats.categories.map(({ ticketCount }) => String(ticketCount)),
    );
    expect(rows('FAQ별 문의 수').map((cells) => cells[2])).toEqual(['5', '2']);
    expect(screen.getByRole('link', { name: '30일' })).toHaveAttribute('aria-current', 'page');
  });

  it('says a period without such inquiries, and leaves the counts out without the edit permission', () => {
    const { rerender } = render(<FaqListScreen {...props} stats={quietInquiryStats} />);
    expect(screen.getByText('이 기간에 FAQ를 보고 남긴 문의가 없습니다.')).toBeVisible();
    rerender(<FaqListScreen {...props} canEdit={false} stats={null} />);
    expect(screen.queryByRole('region', { name: '분류별 문의 수' })).toBeNull();
    expect(screen.queryByRole('button', { name: '새 FAQ 쓰기' })).toBeNull();
  });

  it('keeps the other filters and the period in every link', () => {
    render(
      <FaqListScreen
        {...props}
        address={{ published: 'true', surface: 'LANDING', category: 'SEASON', days: '7' }}
      />,
    );
    expect(href('초안')).toBe('/faq?published=false&category=SEASON&surface=LANDING&days=7');
    expect(href('모든 곳')).toBe('/faq?published=true&category=SEASON&days=7');
    expect(href('모든 분류')).toBe('/faq?published=true&surface=LANDING&days=7');
    expect(href('30일')).toBe('/faq?published=true&category=SEASON&surface=LANDING');
  });

  it('tells an empty filter result from an empty list', () => {
    const { rerender } = render(
      <FaqListScreen {...props} articles={[]} address={{ published: 'false', days: '90' }} />,
    );
    expect(screen.getByText('이 조건의 FAQ가 없습니다.')).toBeVisible();
    expect(href('모든 FAQ 보기')).toBe('/faq?days=90');
    rerender(<FaqListScreen {...props} articles={[]} />);
    expect(screen.getByText('FAQ가 없습니다.')).toBeVisible();
  });
});

describe('the address of the list', () => {
  it('opens the whole list for an address it does not know', () => {
    expect(readFaqListAddress({ published: 'yes' })).toEqual({});
    expect(readFaqListAddress({ days: '14' })).toEqual({});
  });

  it('asks the API for the filters and leaves the period to the counts', () => {
    expect(faqListQuery({ published: 'false', surface: 'LANDING', days: '7' })).toEqual({
      published: false,
      surface: 'LANDING',
    });
    expect(faqListQuery({})).toEqual({});
  });
});
