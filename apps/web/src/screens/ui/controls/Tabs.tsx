'use client';

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { tabLine, tabLook } from './tabLine';

export type TabItem = {
  id: string;
  label: string;
  /** A count read with the label (the list's length, or the service's count when the list comes a page at a time). */
  count?: number;
  panel: ReactNode;
};

// Tabs in the WAI-ARIA APG shape with automatic activation: one tab stop for the tab list, the arrow keys move
// between tabs and show their panel, Home and End go to the first and the last. Every panel stays in the page and
// the hidden ones are hidden from everyone.
export function Tabs({
  label,
  items,
  selected: given,
  onSelect,
}: {
  label: string;
  items: readonly TabItem[];
  /** The open tab where the page keeps it, for tabs that go and come back. Without it they keep it themselves. */
  selected?: string;
  /** The tab the member chose, for a panel whose content is read once it is opened. */
  onSelect?: (id: string) => void;
}) {
  const base = useId();
  const [own, setSelected] = useState(items[0]?.id ?? '');
  const chosen = given ?? own;
  // The chosen tab, or the first one while the items do not hold it (they came after the first render, or the chosen
  // one went away), so the tab list keeps one tab stop and one panel is shown.
  const selected = items.some((item) => item.id === chosen) ? chosen : (items[0]?.id ?? '');
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  function select(id: string) {
    setSelected(id);
    onSelect?.(id);
  }

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = items.length - 1;
    const keys: Record<string, number> = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    };
    const next = keys[event.key];
    const item = next === undefined ? undefined : items[next];
    if (next === undefined || !item) return;
    event.preventDefault();
    select(item.id);
    tabs.current[next]?.focus();
  }

  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label={label} className={tabLine}>
        {items.map((item, index) => {
          const on = item.id === selected;
          return (
            <button
              key={item.id}
              ref={(element) => {
                tabs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${item.id}`}
              aria-selected={on}
              aria-controls={`${base}-panel-${item.id}`}
              tabIndex={on ? 0 : -1}
              onClick={() => select(item.id)}
              onKeyDown={(event) => move(event, index)}
              className={tabLook(on)}
            >
              {item.label}
              {item.count === undefined ? null : (
                <span className="rounded-full bg-layer-default px-1.5 text-label text-fg-muted">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {items.map((item) => (
        <div
          key={item.id}
          role="tabpanel"
          id={`${base}-panel-${item.id}`}
          aria-labelledby={`${base}-tab-${item.id}`}
          hidden={item.id !== selected}
        >
          {item.panel}
        </div>
      ))}
    </div>
  );
}
