import { fireEvent, render, screen, within } from '@testing-library/react';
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
  it('asks over the page before unblocking, with the reason the member left', () => {
    const onOpen = vi.fn();
    const onConfirm = vi.fn();
    const rows = [row('b1', { note: '요청을 계속 보냄' }), row('b2', { displayName: null })];
    const { rerender } = render(list(rows, { onOpen, onConfirm }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByText('요청을 계속 보냄')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '차단 해제: 회원 b1' }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('b1');

    rerender(list(rows, { onOpen, onConfirm, opened: 'b1' }));
    const question = within(screen.getByRole('alertdialog', { name: '차단을 해제할까요?' }));
    expect(question.getByText('요청을 계속 보냄')).toBeInTheDocument();
    fireEvent.click(question.getByRole('button', { name: '차단 해제: 회원 b1' }));
    expect(onConfirm).toHaveBeenCalledExactlyOnceWith('b1');
  });

  it('has no line for a reason the member did not leave, and names one who cannot be seen', () => {
    render(list([row('b2', { displayName: null })], { opened: 'b2' }));
    const question = within(screen.getByRole('alertdialog'));
    expect(question.queryByText('차단 이유')).toBeNull();
    expect(
      question.getByRole('button', { name: '차단 해제: 더 이상 볼 수 없는 회원' }),
    ).toBeInTheDocument();
  });

  it('puts the question away on 취소 and on Esc', () => {
    const onClose = vi.fn();
    render(list([row('b1')], { opened: 'b1', onClose }));
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onClose).toHaveBeenCalledOnce();
    fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('takes no press on the question while the unblocking runs', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(list([row('b1')], { opened: 'b1', ending: 'b1', onConfirm, onClose }));
    const running = screen.getByRole('button', { name: /해제하는 중/ });
    fireEvent.click(running);
    fireEvent.click(screen.getByRole('button', { name: '취소' }));
    fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }));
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
