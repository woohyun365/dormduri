import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useNextRowFocus } from './useNextRowFocus';

function List({ rows, hasMore }: { rows: string; hasMore: boolean }) {
  const { listRef, onAsk } = useNextRowFocus(hasMore);
  return (
    <div ref={listRef}>
      <ul>
        {[...rows].map((row) => (
          <li key={row}>
            <a href={`#${row}`}>{row}</a>
          </li>
        ))}
      </ul>
      {hasMore ? <button onClick={onAsk}>더 보기</button> : null}
    </div>
  );
}
const ask = () => {
  screen.getByRole('button').focus();
  fireEvent.click(screen.getByRole('button'));
};

describe('useNextRowFocus', () => {
  it('goes to the first row of the page that was asked for, not to one that came on top meanwhile', () => {
    const { rerender } = render(<List rows="bc" hasMore />);
    ask();
    rerender(<List rows="abc" hasMore />);
    expect(screen.getByRole('button')).toHaveFocus();
    rerender(<List rows="abcde" hasMore />);
    expect(screen.getByText('d')).toHaveFocus();
  });

  it('stays on the last row when the last page brought none', () => {
    const { rerender } = render(<List rows="ab" hasMore />);
    ask();
    rerender(<List rows="ab" hasMore={false} />);
    expect(screen.getByText('b')).toHaveFocus();
  });

  it('moves nothing when nobody asked', () => {
    const { rerender } = render(<List rows="b" hasMore />);
    rerender(<List rows="abc" hasMore={false} />);
    expect(document.body).toHaveFocus();
  });
});
