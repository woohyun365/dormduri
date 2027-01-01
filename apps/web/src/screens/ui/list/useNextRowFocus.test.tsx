import { fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect } from 'react';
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

  it('goes to the box of the row while rows are picked', () => {
    function Boxes({ rows, hasMore, more = 'idle' }: Parameters<typeof List>[0]) {
      const { listRef, onAsk } = useNextRowFocus(hasMore, more);
      return (
        <div ref={listRef}>
          <ul>
            {[...rows].map((row) => (
              <li key={row}>
                <label>
                  <input type="checkbox" />
                  {row}
                </label>
              </li>
            ))}
          </ul>
          {hasMore ? <button onClick={onAsk}>더 보기</button> : null}
        </div>
      );
    }
    const { rerender } = render(<Boxes rows="ab" hasMore />);
    ask();
    rerender(<Boxes rows="ab" hasMore more="pending" />);
    rerender(<Boxes rows="abc" hasMore={false} />);
    expect(screen.getByRole('checkbox', { name: 'c' })).toHaveFocus();
  });

  // The member can press between the drawing of the list and the effects that run after it.
  it('keeps a press made as soon as the list is drawn', () => {
    function PressedAtOnce(props: Parameters<typeof List>[0]) {
      useLayoutEffect(ask, []);
      return <List {...props} />;
    }
    const { rerender } = render(<PressedAtOnce rows="ab" hasMore />);
    rerender(<PressedAtOnce rows="ab" hasMore more="pending" />);
    rerender(<PressedAtOnce rows="abc" hasMore={false} />);
    expect(screen.getByText('c')).toHaveFocus();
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
