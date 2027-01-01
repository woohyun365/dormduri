'use client';

import { useRef, type ReactNode } from 'react';
import { pictures, type PictureName } from '../feedback/pictures';
import { useOverflows } from './useOverflows';

const box = 'panes:rounded-sheet panes:border panes:border-stroke-subtle';

// What a list opened that is read from its start (a record): the page itself until the list stands beside it, and a box that
// scrolls in itself from there. While it does, the keyboard can stand on it: Safari does not let it into a scrolled box by
// itself, and a record may hold nothing else that takes the focus.
export function RecordPane({ name, children }: { name: string; children: ReactNode }) {
  const pane = useRef<HTMLDivElement>(null);
  const scrolls = useOverflows(pane);
  return (
    <div
      ref={pane}
      {...(scrolls ? { role: 'region', 'aria-label': name, tabIndex: 0 } : {})}
      className={`relative flex min-h-0 flex-1 flex-col focus-visible:focus-ring-inset lg:overflow-y-auto lg:overscroll-contain ${box}`}
    >
      <div className="flex flex-1 shrink-0 flex-col gap-6 panes:gap-5 panes:p-6">{children}</div>
    </div>
  );
}

/** The box beside the list while nothing of it is open (Owner 2027-01-01): a picture and one line. */
export function NothingOpen({ picture, children }: { picture: PictureName; children: ReactNode }) {
  return (
    <div
      className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-3.5 p-6 text-center ${box}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={pictures[picture].src}
        alt=""
        width={72}
        height={72}
        decoding="sync"
        className="size-18"
      />
      <p className="text-body text-fg-quiet">{children}</p>
    </div>
  );
}
