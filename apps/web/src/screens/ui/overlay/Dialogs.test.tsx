import { render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { QuestionDialog } from './Dialogs';

function Pager() {
  const next = useRef<HTMLButtonElement>(null);
  return (
    <QuestionDialog
      title="점검 안내"
      eyebrow="공지 2/3"
      description="12월 24일 새벽 점검이 있어요."
      onDismiss={() => {}}
      initialFocusRef={next}
      actions={
        <>
          <button type="button">이전 공지</button>
          <button ref={next} type="button">
            다음 공지
          </button>
        </>
      }
    />
  );
}

// The question window over a screen, as several notices use it: a small line over the title says which one it is, and
// the action the window names takes the focus on opening (a pager's '다음 공지', not the first button).
describe('QuestionDialog', () => {
  it('reads the line over the title and gives the focus to the named action', () => {
    render(<Pager />);

    const dialog = screen.getByRole('alertdialog', { name: '점검 안내' });
    expect(dialog).toHaveTextContent('공지 2/3');
    expect(screen.getByRole('button', { name: '다음 공지' })).toHaveFocus();
  });
});
