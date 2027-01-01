import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuestionDialog } from './Dialogs';

const show = (description?: string) => {
  render(
    <QuestionDialog
      title="지울까요?"
      description={description}
      cancel="취소"
      confirm="지우기"
      running={null}
      onCancel={vi.fn()}
      onConfirm={vi.fn()}
    />,
  );
  return screen.getByRole('alertdialog', { name: '지울까요?' });
};

describe('QuestionDialog', () => {
  it('describes the question when there is more to say', () => {
    expect(show('되돌릴 수 없어요.')).toHaveAccessibleDescription('되돌릴 수 없어요.');
  });

  it('names no description that is not there when the question is all', () => {
    expect(show()).not.toHaveAttribute('aria-describedby');
  });
});
