'use client';

import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export type Tab<Key extends string> = { readonly key: Key; readonly label: string };

/**
 * The tabs of a detail (design guide ④). The screen keeps which one is open. Arrow keys, Home and End move between the
 * tabs and open them; Tab goes on to the open tab's content.
 */
export function Tabs<Key extends string>({
  id,
  label,
  tabs,
  current,
  onSelect,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly tabs: readonly Tab<Key>[];
  readonly current: Key;
  readonly onSelect: (key: Key) => void;
  readonly children: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const at = tabs.findIndex((tab) => tab.key === current);
    const to = {
      ArrowRight: (at + 1) % tabs.length,
      ArrowLeft: (at - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    const next = to === undefined ? undefined : tabs[to];
    if (to === undefined || !next) return;
    event.preventDefault();
    onSelect(next.key);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to]?.focus();
  }

  return (
    <div className="flex min-w-0 flex-col gap-stack">
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        className="flex gap-4 border-b border-stroke-subtle"
        onKeyDown={onKeyDown}
      >
        {tabs.map((tab) => {
          const selected = tab.key === current;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              id={`${id}-tab-${tab.key}`}
              aria-selected={selected}
              aria-controls={selected ? `${id}-panel` : undefined}
              tabIndex={selected ? 0 : -1}
              className={`-mb-px min-h-8 border-b-2 px-1 py-2 text-body font-semibold whitespace-nowrap focus-ring ${
                selected
                  ? 'border-stroke-selected text-fg-brand'
                  : 'border-transparent text-fg-muted hover:text-fg-neutral'
              }`}
              onClick={() => onSelect(tab.key)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-${current}`}
        className="flex min-w-0 flex-col gap-stack"
      >
        {children}
      </div>
    </div>
  );
}
