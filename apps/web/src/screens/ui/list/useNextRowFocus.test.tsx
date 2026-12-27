import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useNextRowFocus } from './useNextRowFocus';

type More = Parameters<typeof useNextRowFocus>[1];
function List({ rows, hasMore, more = 'idle' }: { rows: string; hasMore: boolean; more?: More }) {
  const { listRef, onAsk } = useNextRowFocus(hasMore, more);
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
  it('goes to the first row of the page that was asked for, not to one that came meanwhile', () => {
    const { rerender } = render(<List rows="bc" hasMore />);
    ask();
    rerender(<List rows="abc" hasMore more="pending" />);
    expect(screen.getByRole('button')).toHaveFocus();
    rerender(<List rows="abcde" hasMore />);
    expect(screen.getByText('d')).toHaveFocus();
  });

  it('stays on the last row when the last page brought none', () => {
    const { rerender } = render(<List rows="ab" hasMore />);
    ask();
    rerender(<List rows="ab" hasMore more="pending" />);
    rerender(<List rows="ab" hasMore={false} />);
    expect(screen.getByText('b')).toHaveFocus();
  });

  it('forgets a page that could not be read', () => {
    const { rerender } = render(<List rows="ab" hasMore />);
    ask();
    rerender(<List rows="ab" hasMore more="pending" />);
    rerender(<List rows="ab" hasMore more="failed" />);
    rerender(<List rows="abc" hasMore={false} />);
    expect(screen.getByText('c')).not.toHaveFocus();
  });

  it('moves nothing when nobody asked', () => {
    const { rerender } = render(<List rows="b" hasMore />);
    rerender(<List rows="abc" hasMore={false} />);
    expect(document.body).toHaveFocus();
  });
});
