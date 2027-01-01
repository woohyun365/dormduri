'use client';

import type { ReactNode, RefObject } from 'react';

// The frame of a talk (Owner 2027-01-01): what it is about stays on top, the box to write in stays at the bottom, and only the
// talk scrolls between them. On a phone it takes the whole screen under the bar; from md the talk and its foot are a box
// under the head, and beside a list (PanesPage) the head is in the box too. Where the window is too low or the text too large
// to hold the frame, the page scrolls as a whole (`holds-window`, utilities.css). It knows nothing of what is talked about:
// any talk of two sides can use it, with useTalkPlace for where it opens and what it follows.
export function TalkFrame({
  name,
  head,
  foot,
  over,
  talkRef,
  children,
}: {
  /** The talk's, for a screen reader that comes to the part that scrolls. */
  name: string;
  /** A PaneTitle. */
  head: ReactNode;
  foot?: ReactNode;
  /** What floats over the talk (the way to a new message). */
  over?: ReactNode;
  /** The part that scrolls. Its one child holds everything in it. */
  talkRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col panes:overflow-clip panes:rounded-sheet panes:border panes:border-stroke-subtle">
      <div className="shrink-0 border-b border-stroke-subtle px-gutter pt-2.5 pb-3.5 md:border-b-0 md:px-0 md:pt-0 md:pb-4.5 panes:border-b panes:px-6 panes:pt-4 panes:pb-3.5">
        {head}
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:overflow-clip md:rounded-sheet md:border md:border-stroke-subtle panes:rounded-none panes:border-0">
        <div className="relative flex min-h-0 flex-1 flex-col">
          {/* relative: what is drawn for screen readers only stays in its scroll. */}
          <div
            ref={talkRef}
            role="region"
            aria-label={name}
            // Safari does not let the keyboard into a scrolled box by itself.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
            className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain focus-visible:focus-ring-inset"
          >
            <div className="flex flex-col gap-5 px-gutter pt-5 pb-6 md:px-6 md:pt-6 md:pb-7">
              {children}
            </div>
          </div>
          {over}
        </div>
        {foot ? (
          // The notice of a poor connection stands over it (utilities.css).
          <div
            data-bottom-action="talk"
            className="talk-foot relative shrink-0 overflow-y-auto border-t border-stroke-subtle px-gutter pt-3 pb-3.5 md:px-6 md:pt-3.5 md:pb-4"
          >
            {foot}
          </div>
        ) : null}
      </div>
    </div>
  );
}
