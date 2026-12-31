import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResultNote } from '../form';
import { BottomAction } from './BottomAction';

const at = (failed: boolean) => (
  <BottomAction note={failed ? <ResultNote tone="danger" title="보내지 못했어요" /> : null}>
    <button type="submit">보내기</button>
  </BottomAction>
);

describe('BottomAction', () => {
  it('stands why the action failed right over its button, in the same bar, and says so to the styles', () => {
    const { container } = render(at(true));
    expect(screen.getByRole('alert').nextElementSibling).toBe(screen.getByRole('button'));
    expect(container.querySelector('[data-bottom-action="note"]')).not.toBeNull();
  });

  it('keeps the button, and the focus on it, when the words come and go', () => {
    const { container, rerender } = render(at(false));
    const button = screen.getByRole('button');
    button.focus();
    rerender(at(true));
    rerender(at(false));
    expect(screen.getByRole('button')).toBe(button);
    expect(button).toHaveFocus();
    expect(container.querySelector('[data-bottom-action=""]')).not.toBeNull();
  });
});
