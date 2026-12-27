import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { noticeWindowCopy as copy } from '../model/noticeCopy';
import type { WindowNotice } from '../model/noticeRows';
import { NoticeWindow } from './NoticeWindow';

const row = (id: string, title: string, body: string | null = `${title} 본문`): WindowNotice => ({
  id,
  title,
  summary: `${title} 요약`,
  severity: 'CRITICAL',
  publishedAt: '12월 14일',
  until: null,
  maintenance: null,
  body,
});

const three = [row('a', '첫 공지'), row('b', '둘째 공지'), row('c', '셋째 공지')];

const heading = () => screen.getByRole('heading', { level: 2 });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function open(notices: readonly WindowNotice[]) {
  const said = { onClose: vi.fn(), onOpen: vi.fn(), onHide: vi.fn(), onDismiss: vi.fn() };
  render(<NoticeWindow notices={notices} {...said} />);
  return said;
}

// The window walks the critical notices one at a time (Owner OUX-Q18: back from the second), and each way out of it is
// its own answer, as each is remembered in its own way (Notices plan D-NC3).
describe('NoticeWindow', () => {
  it('says which of how many it is, and shows the whole text where the keyboard can scroll it', () => {
    open([row('a', '첫 공지', '첫 문단\n\n둘째 문단'), row('b', '둘째 공지')]);
    expect(
      screen.getByRole('dialog', { name: `${copy.kind} ${copy.place(1, 2)} 첫 공지` }),
    ).toBeInTheDocument();
    const text = screen.getByRole('region', { name: '첫 공지' });
    expect(text).toHaveAttribute('tabindex', '0');
    expect(text).toHaveTextContent('12월 14일 게시');
    expect(screen.getByText('첫 문단')).toBeInTheDocument();
    expect(screen.getByText('둘째 문단')).toBeInTheDocument();
    expect(text).not.toHaveTextContent('첫 공지 요약');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('does not count one notice alone, and lands the keyboard on "닫기"', () => {
    open([row('a', '첫 공지')]);
    expect(screen.getByRole('dialog', { name: `${copy.kind} 첫 공지` })).toBeInTheDocument();
    expect(screen.queryByText(copy.place(1, 1))).toBeNull();
    expect(screen.queryByRole('button', { name: copy.next })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.previous })).toBeNull();
    expect(screen.getByRole('button', { name: copy.close })).toHaveFocus();
  });

  it('answers the close control in the head as "닫기", from any notice', () => {
    const said = open(three);
    press(copy.closeWindow);
    expect(said.onClose).toHaveBeenCalledExactlyOnceWith(['a', 'b', 'c']);
    expect(said.onDismiss).not.toHaveBeenCalled();
  });

  it('goes forward and back, and "닫기" on the last says every notice of the window', () => {
    const said = open(three);
    expect(heading()).toHaveTextContent('첫 공지');
    expect(screen.queryByRole('button', { name: copy.previous })).toBeNull();
    expect(screen.getByRole('button', { name: copy.next })).toHaveFocus();

    press(copy.next);
    expect(heading()).toHaveTextContent('둘째 공지');
    expect(screen.getByText(copy.place(2, 3))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: copy.next })).toHaveFocus();

    press(copy.previous);
    expect(heading()).toHaveTextContent('첫 공지');

    press(copy.next);
    press(copy.next);
    expect(heading()).toHaveTextContent('셋째 공지');
    press(copy.close);
    expect(said.onClose).toHaveBeenCalledExactlyOnceWith(['a', 'b', 'c']);
    expect(said.onDismiss).not.toHaveBeenCalled();
  });

  it('takes a notice set aside for good out of the window and shows the next in its place', () => {
    const said = open(three);
    press(copy.next);
    press(copy.hide);
    expect(said.onHide).toHaveBeenCalledExactlyOnceWith('b');
    expect(heading()).toHaveTextContent('셋째 공지');
    expect(screen.getByText(copy.place(2, 2))).toBeInTheDocument();

    press(copy.previous);
    expect(heading()).toHaveTextContent('첫 공지');
    press(copy.next);
    press(copy.close);
    expect(said.onClose).toHaveBeenCalledExactlyOnceWith(['a', 'c']);
  });

  it('ends without the day memory when the last notice is set aside for good', () => {
    const said = open([row('a', '첫 공지')]);
    press(copy.hide);
    expect(said.onHide).toHaveBeenCalledExactlyOnceWith('a');
    expect(said.onDismiss).toHaveBeenCalledOnce();
    expect(said.onClose).not.toHaveBeenCalled();
  });

  it('says the notices passed before the last one was set aside for good, as "닫기" does (Owner 2026-12-23)', () => {
    const said = open(three);
    press(copy.next);
    press(copy.next);
    press(copy.hide);
    expect(said.onHide).toHaveBeenCalledExactlyOnceWith('c');
    expect(said.onClose).toHaveBeenCalledExactlyOnceWith(['a', 'b']);
    expect(said.onDismiss).not.toHaveBeenCalled();
  });

  it('says only the notices still in the window when several are set aside for good', () => {
    const said = open(three);
    press(copy.hide);
    press(copy.next);
    press(copy.hide);
    expect(said.onHide.mock.calls).toEqual([['a'], ['c']]);
    expect(said.onClose).toHaveBeenCalledExactlyOnceWith(['b']);
  });

  it('shows the summary and the link of a notice without its text, and says which one it opened', () => {
    const said = open([row('a', '첫 공지'), row('b', '둘째 공지', null)]);
    expect(screen.queryByRole('link')).toBeNull();
    press(copy.next);
    expect(screen.getByText('둘째 공지 요약')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: copy.open });
    expect(link).toHaveAttribute('href', '/notices/b');
    fireEvent.click(link);
    expect(said.onOpen).toHaveBeenCalledExactlyOnceWith('b');
    expect(said.onClose).not.toHaveBeenCalled();
  });

  it('is only dismissed by Esc and the back gesture', () => {
    const said = open(three);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(said.onDismiss).toHaveBeenCalledOnce();
    expect(said.onClose).not.toHaveBeenCalled();
    expect(said.onOpen).not.toHaveBeenCalled();
    expect(said.onHide).not.toHaveBeenCalled();
  });
});
