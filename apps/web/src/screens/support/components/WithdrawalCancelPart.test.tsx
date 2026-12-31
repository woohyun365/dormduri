import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WithdrawalCancelPart } from './WithdrawalCancelPart';

afterEach(async () => {
  cleanup();
  // The window gives its history entry back after it closes (useBackDismiss); a case must not end before that.
  await waitFor(() => expect(history.state ?? {}).not.toHaveProperty('dormduriWindow'));
  await waitFor(() => expect(history.scrollRestoration).not.toBe('manual'));
});

const actions = () => ({ onAsk: vi.fn(), onConfirm: vi.fn(), onDismiss: vi.fn() });

describe('WithdrawalCancelPart', () => {
  it('asks in a window before anything is taken back', () => {
    const asked = actions();
    const { rerender } = render(<WithdrawalCancelPart cancel={{ state: 'idle', ...asked }} />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '탈퇴 요청 철회하기' }));
    expect(asked.onAsk).toHaveBeenCalledOnce();

    rerender(<WithdrawalCancelPart cancel={{ state: 'asking', ...asked }} />);
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      '이 문의는 닫히고 계정은 그대로 남습니다.',
    );
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(asked.onDismiss).toHaveBeenCalledOnce();
    expect(asked.onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '철회하기' }));
    expect(asked.onConfirm).toHaveBeenCalledOnce();
  });

  it('keeps the window and takes no answer while it runs', () => {
    const asked = actions();
    render(<WithdrawalCancelPart cancel={{ state: 'pending', ...asked }} />);
    expect(screen.getByRole('status')).toHaveTextContent('철회하는 중');
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    fireEvent.click(screen.getByRole('button', { name: '철회하기' }));
    fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }));
    expect(asked.onDismiss).not.toHaveBeenCalled();
    expect(asked.onConfirm).not.toHaveBeenCalled();
  });

  it.each([
    ['executed', '탈퇴 요청을 철회할 수 없어요', '운영팀이 이미 탈퇴를 실행했어요.'],
    ['failed', '탈퇴 요청을 철회하지 못했어요', '잠시 후 다시 눌러 주세요.'],
  ] as const)('says over the button why it did not work: %s', (state, title, detail) => {
    render(<WithdrawalCancelPart cancel={{ state, ...actions() }} />);
    expect(screen.getByRole('alert')).toHaveTextContent(`${title}${detail}`);
    expect(screen.getByRole('button', { name: '탈퇴 요청 철회하기' })).toHaveAccessibleDescription(
      `${title} ${detail}`,
    );
  });
});
