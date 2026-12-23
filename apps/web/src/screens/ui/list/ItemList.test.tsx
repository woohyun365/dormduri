import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StatusBadge } from '../feedback';
import { ItemList, ItemRow } from './ItemList';

// A row that opens a page is one link and holds no control; a row that opens nothing may carry an action under its
// lines.
describe('ItemRow', () => {
  it('draws a row that opens a page as one link with its status inside', () => {
    render(
      <ItemList label="알림">
        <ItemRow
          href="/notices"
          title="12월 24일 새벽 점검"
          trailing={<StatusBadge tone="brand">새 글</StatusBadge>}
        />
      </ItemList>,
    );

    const link = screen.getByRole('link', { name: /12월 24일 새벽 점검/ });
    expect(link).toHaveAttribute('href', '/notices');
    expect(within(link).getByText('새 글')).toBeInTheDocument();
  });

  it('keeps the action of a row that opens nothing outside any link', () => {
    render(
      <ItemList label="신고">
        <ItemRow title="채팅 신고" below={<a href="#appeal">결과에 이의 신청하기</a>} />
      </ItemList>,
    );

    const action = screen.getByRole('link', { name: '결과에 이의 신청하기' });
    expect(action.parentElement?.closest('a')).toBeNull();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('does not take an action under the lines of a row that opens a page', () => {
    const rowWithNestedAction = (
      // @ts-expect-error -- the row is one link, so an action below its lines would be nested in it
      <ItemRow href="/notices" title="공지" below={<a href="#appeal">이의 신청</a>} />
    );
    expect(rowWithNestedAction.props).toMatchObject({ href: '/notices' });
  });

  it('draws a row that acts in place as one button, which stays when nothing is left to do', () => {
    const onPress = vi.fn();
    const { rerender } = render(
      <ItemRow title="신고가 접수됐어요" pressLabel="읽음으로 표시" onPress={onPress} unread />,
    );
    const button = screen.getByRole('button', { name: /신고가 접수됐어요.*읽음으로 표시/ });
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledOnce();

    rerender(<ItemRow title="신고가 접수됐어요" pressLabel="읽음으로 표시" />);
    expect(screen.getByRole('button', { name: '신고가 접수됐어요' })).toBe(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });
});
