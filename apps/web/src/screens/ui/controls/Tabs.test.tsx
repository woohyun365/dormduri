import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Tabs } from './Tabs';

const items = [
  { id: 'all', label: '전체', count: 3, panel: <p>전체 목록</p> },
  { id: 'open', label: '진행 중', panel: <p>진행 중 목록</p> },
  { id: 'done', label: '끝남', panel: <p>끝난 목록</p> },
];

const tab = (name: RegExp) => screen.getByRole('tab', { name });

// Tabs in the WAI-ARIA APG shape with automatic activation: one tab stop, the arrow keys move and show the panel,
// Home and End go to the ends.
describe('Tabs', () => {
  it('keeps one tab stop on the selected tab and shows only its panel', () => {
    render(<Tabs label="문의 상태" items={items} />);

    expect(screen.getByRole('tablist', { name: '문의 상태' })).toBeInTheDocument();
    expect(tab(/전체/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/전체/)).toHaveAttribute('tabindex', '0');
    expect(tab(/진행 중/)).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel', { name: /전체/ })).toHaveTextContent('전체 목록');
    expect(screen.getByText('진행 중 목록').closest('[role="tabpanel"]')).not.toBeVisible();
  });

  it('moves with the arrow keys, wrapping at the ends, and with Home and End', () => {
    render(<Tabs label="문의 상태" items={items} />);

    fireEvent.keyDown(tab(/전체/), { key: 'ArrowLeft' });
    expect(tab(/끝남/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/끝남/)).toHaveFocus();

    fireEvent.keyDown(tab(/끝남/), { key: 'ArrowRight' });
    expect(tab(/전체/)).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(tab(/전체/), { key: 'End' });
    expect(tab(/끝남/)).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: /끝남/ })).toHaveTextContent('끝난 목록');

    fireEvent.keyDown(tab(/끝남/), { key: 'Home' });
    expect(tab(/전체/)).toHaveFocus();
  });

  it('keeps one tab stop and one shown panel when the items change under the selection', () => {
    const { rerender } = render(<Tabs label="문의 상태" items={[]} />);
    rerender(<Tabs label="문의 상태" items={items} />);
    expect(tab(/전체/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/전체/)).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tabpanel', { name: /전체/ })).toHaveTextContent('전체 목록');

    fireEvent.click(tab(/끝남/));
    rerender(<Tabs label="문의 상태" items={items.slice(0, 2)} />);
    expect(tab(/전체/)).toHaveAttribute('aria-selected', 'true');
    expect(tab(/전체/)).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('tabpanel', { name: /전체/ })).toHaveTextContent('전체 목록');
  });

  it('says which tab the member chose, by press or by key', () => {
    const onSelect = vi.fn();
    render(<Tabs label="문의 상태" items={items} onSelect={onSelect} />);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(tab(/끝남/));
    fireEvent.keyDown(tab(/끝남/), { key: 'Home' });
    expect(onSelect.mock.calls).toEqual([[items.at(-1)?.id], [items[0]?.id]]);
  });

  it('shows the tab the page keeps, also when it comes back', () => {
    const last = items.at(-1)!.id;
    const tabs = (key: string) => (
      <Tabs key={key} label="문의 상태" items={items} selected={last} />
    );
    const view = render(tabs('first'));
    view.rerender(tabs('again'));
    expect(tab(/끝남/)).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(tab(/전체/));
    expect(tab(/끝남/)).toHaveAttribute('aria-selected', 'true');
  });
});
