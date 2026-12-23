import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { BlockRow } from '../model/safetyRows';
import { BlocksScreen } from './BlocksScreen';

const row = (id: string, patch: Partial<BlockRow> = {}): BlockRow => ({
  id,
  displayName: `회원 ${id}`,
  blockedAt: '2026년 12월 13일',
  note: null,
  ...patch,
});
type Props = Partial<Omit<ComponentProps<typeof BlocksScreen>, 'blocks'>>;
const list = (rows: readonly BlockRow[], props: Props = {}, hasMore = false) => (
  <BlocksScreen blocks={{ status: 'ready', value: { rows, hasMore } }} unreadCount={0} {...props} />
);

describe('BlocksScreen', () => {
  it('opens a card on its reason and asks before unblocking', () => {
    const onOpen = vi.fn();
    const onConfirm = vi.fn();
    const rows = [row('b1', { note: '요청을 계속 보냄' }), row('b2', { displayName: null })];
    const { rerender } = render(list(rows, { onOpen, onConfirm }));
    expect(screen.queryByText('요청을 계속 보냄')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /회원 b1/ }));
    expect(onOpen).toHaveBeenCalledWith('b1');

    rerender(list(rows, { onOpen, onConfirm, opened: 'b1' }));
    expect(screen.getByText('요청을 계속 보냄')).toBeVisible();
    expect(screen.getByRole('group', { name: '차단을 해제할까요?' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /차단 해제: 회원 b1/ }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('b1');

    rerender(list(rows, { opened: 'b2' }));
    expect(screen.getByRole('button', { name: /^더 이상 볼 수 없는 회원/ })).toBeVisible();
    expect(screen.getByText('남긴 이유가 없어요')).toBeVisible();
  });

  it('gives the focus back to the card on 취소, and leaves it where another card was opened', () => {
    const rows = [row('b1'), row('b2')];
    const onClose = vi.fn();
    const { rerender } = render(list(rows, { opened: 'b1', onClose }));
    const cancel = screen.getByRole('button', { name: '취소' });
    cancel.focus();
    fireEvent.click(cancel);
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: /^회원 b1/ })).toHaveFocus();

    const other = screen.getByRole('button', { name: /^회원 b2/ });
    other.focus();
    rerender(list(rows, { opened: 'b2' }));
    expect(other).toHaveFocus();
  });

  it('takes no press on the question while the unblocking runs', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(list([row('b1')], { opened: 'b1', ending: 'b1', onConfirm, onClose }));
    const running = screen.getByRole('button', { name: /해제하는 중/ });
    fireEvent.click(running);
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(running).toBeEnabled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('says there is no block only when none is left to read', () => {
    const { rerender } = render(list([]));
    expect(screen.getByText('차단한 회원이 없어요')).toBeVisible();
    rerender(list([], {}, true));
    expect(screen.queryByText('차단한 회원이 없어요')).toBeNull();
    expect(screen.getByRole('button', { name: '더 보기' })).toBeVisible();
  });
});
