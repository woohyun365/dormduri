'use client';

import { Search, X } from 'lucide-react';
import { useId, useRef } from 'react';
import { faqCopy } from '../model/supportCopy';

// The largest thing on the help center's home (Owner 2026-12-28, as Toss' help center): words on one line. It looks through
// the questions the page already has, as they are written, so there is nothing to send; the key that would sends puts the
// phone's keyboard away.
export function FaqSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        inputRef.current?.blur();
      }}
      className="flex items-center gap-3 search-line border-stroke-neutral focus-within:border-stroke-focus lg:gap-4 lg:px-1"
    >
      <Search aria-hidden="true" className="size-6 shrink-0 text-fg-subtle-large lg:size-7" />
      <label htmlFor={id} className="sr-only">
        {faqCopy.search}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        enterKeyHint="search"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={faqCopy.searchPlaceholder}
        className="min-h-control w-full min-w-0 bg-transparent text-title-3 font-medium text-fg-neutral placeholder:text-fg-subtle focus-visible:outline-hidden lg:min-h-18 lg:text-title-1 lg:placeholder:text-fg-subtle-large"
      />
      {value === '' ? null : (
        <button
          type="button"
          aria-label={faqCopy.clearSearch}
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          className="flex size-target-primary shrink-0 items-center justify-center rounded-control text-fg-subtle-large focus-visible:focus-ring"
        >
          <X aria-hidden="true" className="size-5.5" />
        </button>
      )}
    </form>
  );
}
