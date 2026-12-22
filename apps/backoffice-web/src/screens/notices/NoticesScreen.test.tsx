import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notices, NOTICES_DRAWN_AT } from '../../ui/__stories__/notice-fixtures';
import { NoticesScreen } from './NoticesScreen';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  router.push.mockReset();
});

const props = {
  notices,
  canEdit: true,
  status: null,
  severity: null,
  nextCursor: null,
  renderedAt: NOTICES_DRAWN_AT,
} as const;

describe('NoticesScreen', () => {
  it('shows each notice in its stage and opens a new draft', async () => {
    render(<NoticesScreen {...props} />);
    const stages = within(screen.getByRole('table'))
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[2]!.textContent);
    expect(stages).toEqual(['초안', '예약', '게시 중', '게시 끝', '내림']);
    await userEvent.click(screen.getByRole('button', { name: '새 공지 쓰기' }));
    expect(router.push).toHaveBeenCalledExactlyOnceWith('/notices/new');
  });

  it('keeps the other filter in every link and carries both to the next page', () => {
    render(<NoticesScreen {...props} status="PUBLISHED" severity="WARNING" nextCursor="next" />);
    expect(screen.getByRole('link', { name: '내림' })).toHaveAttribute(
      'href',
      '/notices?status=WITHDRAWN&severity=WARNING',
    );
    expect(screen.getByRole('link', { name: '모든 중요도' })).toHaveAttribute(
      'href',
      '/notices?status=PUBLISHED',
    );
    expect(screen.getByRole('link', { name: '다음 공지 보기' })).toHaveAttribute(
      'href',
      '/notices?status=PUBLISHED&severity=WARNING&cursor=next',
    );
  });

  it('offers no new draft without the edit permission', () => {
    render(<NoticesScreen {...props} canEdit={false} />);
    expect(screen.queryByRole('button', { name: '새 공지 쓰기' })).toBeNull();
  });

  it('tells an empty filter result from an empty list', () => {
    const { rerender } = render(<NoticesScreen {...props} notices={[]} status="DRAFT" />);
    expect(screen.getByText('이 조건의 공지가 없습니다.')).toBeVisible();
    expect(screen.getByRole('link', { name: '모든 공지 보기' })).toHaveAttribute(
      'href',
      '/notices',
    );
    rerender(<NoticesScreen {...props} notices={[]} />);
    expect(screen.getByText('공지가 없습니다.')).toBeVisible();
  });
});
