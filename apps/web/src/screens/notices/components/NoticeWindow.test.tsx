import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { noticeWindowCopy as copy } from '../model/noticeCopy';
import type { NoticeRow } from '../model/noticeRows';
import { NoticeWindow } from './NoticeWindow';

const row = (id: string, title: string): NoticeRow => ({
  id,
  title,
  summary: `${title} 요약`,
  severity: 'CRITICAL',
  publishedAt: '12월 14일',
  until: null,
  maintenance: null,
});

const three = [row('a', '첫 공지'), row('b', '둘째 공지'), row('c', '셋째 공지')];

const heading = () => screen.getByRole('heading', { level: 2 });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function open(notices: readonly NoticeRow[]) {
  const said = { onClose: vi.fn(), onOpen: vi.fn(), onHide: vi.fn(), onDismiss: vi.fn() };
  render(<NoticeWindow notices={notices} {...said} />);
  return said;
}

// The window walks the critical notices one at a time (Owner OUX-Q18: back from the second), and each way out of it is
// its own answer, as each is remembered in its own way (Notices plan D-NC3).
describe('NoticeWindow', () => {
  it('goes forward and back, and "닫기" on the last says every notice of the window', () => {
    const said = open(three);
    expect(heading()).toHaveTextContent('첫 공지');
    expect(screen.queryByRole('button', { name: copy.previous })).toBeNull();
    expect(screen.getByRole('button', { name: copy.next })).toHaveFocus();

    press(copy.next);
    expect(heading()).toHaveTextContent('둘째 공지');
    expect(screen.getByText(copy.eyebrow(2, 3))).toBeInTheDocument();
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
    expect(screen.getByText(copy.eyebrow(2, 2))).toBeInTheDocument();

    press(copy.previous);
    expect(heading()).toHaveTextContent('첫 공지');
    press(copy.next);
    press(copy.close);
    expect(said.onClose).toHaveBeenCalledExactlyOnceWith(['a', 'c']);
  });

  it('ends without the day memory when the last notice is set aside for good', () => {
    const said = open([row('a', '첫 공지')]);
    expect(screen.getByText(copy.eyebrow(1, 1))).toBeInTheDocument();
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

  it('says which notice the link opened', () => {
    const said = open(three);
    press(copy.next);
    const link = screen.getByRole('link', { name: copy.open });
    expect(link).toHaveAttribute('href', '/notices/b');
    fireEvent.click(link);
    expect(said.onOpen).toHaveBeenCalledExactlyOnceWith('b');
    expect(said.onClose).not.toHaveBeenCalled();
  });

  it('is only dismissed by Esc and the back gesture', () => {
    const said = open(three);
    fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }));
    expect(said.onDismiss).toHaveBeenCalledOnce();
    expect(said.onClose).not.toHaveBeenCalled();
    expect(said.onOpen).not.toHaveBeenCalled();
    expect(said.onHide).not.toHaveBeenCalled();
  });
});
