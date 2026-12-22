import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
    expect(screen.queryByRole('button', { name: '이전 공지' })).toBeNull();
    expect(screen.getByRole('button', { name: '다음 공지' })).toHaveFocus();

    press('다음 공지');
    expect(heading()).toHaveTextContent('둘째 공지');
    expect(screen.getByText('중요 공지 2/3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다음 공지' })).toHaveFocus();

    press('이전 공지');
    expect(heading()).toHaveTextContent('첫 공지');

    press('다음 공지');
    press('다음 공지');
    expect(heading()).toHaveTextContent('셋째 공지');
    press('닫기');
    expect(said.onClose).toHaveBeenCalledExactlyOnceWith(['a', 'b', 'c']);
    expect(said.onDismiss).not.toHaveBeenCalled();
  });

  it('takes a notice set aside for good out of the window and shows the next in its place', () => {
    const said = open(three);
    press('다음 공지');
    press('다시 보지 않기');
    expect(said.onHide).toHaveBeenCalledExactlyOnceWith('b');
    expect(heading()).toHaveTextContent('셋째 공지');
    expect(screen.getByText('중요 공지 2/2')).toBeInTheDocument();

    press('이전 공지');
    expect(heading()).toHaveTextContent('첫 공지');
    press('다음 공지');
    press('닫기');
    expect(said.onClose).toHaveBeenCalledExactlyOnceWith(['a', 'c']);
  });

  it('ends without the day memory when the last notice is set aside for good', () => {
    const said = open([row('a', '첫 공지')]);
    expect(screen.getByText('중요 공지')).toBeInTheDocument();
    press('다시 보지 않기');
    expect(said.onHide).toHaveBeenCalledExactlyOnceWith('a');
    expect(said.onDismiss).toHaveBeenCalledOnce();
    expect(said.onClose).not.toHaveBeenCalled();
  });

  it('says which notice the link opened', () => {
    const said = open(three);
    press('다음 공지');
    const link = screen.getByRole('link', { name: '공지 보기' });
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
