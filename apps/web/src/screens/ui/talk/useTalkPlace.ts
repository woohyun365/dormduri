'use client';

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Whether the talk scrolls in its frame. Where the page scrolls as a whole, or all of the talk is in sight, it does not. */
export const scrollsInside = (talk: HTMLElement | null): talk is HTMLElement =>
  talk !== null && talk.scrollHeight > talk.clientHeight + 1;

/** A few lines off the end is still there: a phone's own scrolling seldom ends at the last pixel. */
const NEAR_END = 48;
/** Whether the member looks at the talk's end: of what scrolls in its frame, or its last message on a page that scrolls. */
const atEnd = (talk: HTMLElement, last: HTMLElement | null) => {
  if (scrollsInside(talk))
    return talk.scrollHeight - talk.clientHeight - talk.scrollTop <= NEAR_END;
  const { bottom } = (last ?? talk).getBoundingClientRect();
  return bottom > 0 && bottom <= window.innerHeight + NEAR_END;
};

/** Whether a part of the talk is in sight from the top of what scrolls in the frame, wherever it stands now. */
const inSightFromTop = (talk: HTMLElement, part: Element) =>
  part.getBoundingClientRect().bottom - talk.getBoundingClientRect().top + talk.scrollTop <=
  talk.clientHeight;

// Where a talk stands (fe.state.talk-opens-last). It opens at its last message, as a chat does: once per talk, when its
// messages are first on the page. While it is open, a member who is at its end stays there: a message that comes shows, and
// so does the last one when the box under the talk grows. One who reads further up is never moved. The talk scrolls in its
// frame, or the page with all of it (TalkFrame). Only the scroll moves, not the focus, so a screen reader and the keyboard
// still start at the title.
export function useTalkPlace({
  talk,
  talkRef,
  lastRef,
  topFirst = false,
}: {
  /** The talk on the page, or null while it is read. */
  talk: string | null;
  /** The part that scrolls, TalkFrame's. */
  talkRef: RefObject<HTMLElement | null>;
  lastRef: RefObject<HTMLElement | null>;
  /** Something at the talk's top is to be read first. */
  topFirst?: boolean;
}) {
  // What stood at the top when the talk came onto the page decides. It may go while the talk is open, which moves no one.
  const [opened, setOpened] = useState({ talk, topFirst });
  if (opened.talk !== talk) setOpened({ talk, topFirst });
  const moved = opened.topFirst ? null : opened.talk;
  useLayoutEffect(
    () => showLast(moved, talkRef.current, lastRef.current),
    [moved, talkRef, lastRef],
  );
  // Next.js sets off for the top of a page it moves to after the layout effects of what it shows, which would undo the
  // first when the messages are there at once (fe.state.last-value-first).
  useEffect(() => showLast(moved, talkRef.current, lastRef.current), [moved, talkRef, lastRef]);

  const shown = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = talkRef.current;
    const content = box?.firstElementChild;
    if (talk === null || !box || !content) return;
    const sizeOf = () => `${box.scrollHeight} ${box.clientHeight}`;
    let end = atEnd(box, lastRef.current);
    let size = sizeOf();
    shown.current = lastRef.current;
    // The browser may tell of a scroll in the frame of a message that came, before the sizes are told: where the member was
    // is then what was noted before it.
    const note = () => {
      if (sizeOf() === size) end = atEnd(box, lastRef.current);
    };
    const follow = () => {
      const last = lastRef.current;
      const came = last !== shown.current;
      // Told once as the watching starts, with nothing changed: where the talk opened stands.
      if (!came && sizeOf() === size) return;
      shown.current = last;
      size = sizeOf();
      const writing = document.activeElement instanceof HTMLTextAreaElement;
      // What is to be read first at the top is not moved out of sight because the part got smaller, until an answer to the
      // talk is written.
      const keepsTop = opened.topFirst && !came && !writing && box.scrollTop === 0;
      if (end && last && !keepsTop) {
        const inside = scrollsInside(box);
        // A message longer than what shows of the talk is read from its start.
        const long = last.offsetHeight > (inside ? box.clientHeight : window.innerHeight);
        if (came && long) toStart(last);
        // With only the space under the talk left to scroll, as when the fonts came and made the lines fewer, the top shows
        // more. What may stand under the last message (a button and why it did not work) is not such space.
        else if (inside)
          box.scrollTop = inSightFromTop(box, content.lastElementChild ?? last)
            ? 0
            : box.scrollHeight;
        // Around a box being written in the page was moved already (drawAroundBox).
        else if (came && !writing) last.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }
      end = atEnd(box, last);
    };
    // Called before the change is drawn, so the talk is never seen at the place between.
    const sizes = new ResizeObserver(follow);
    sizes.observe(box);
    sizes.observe(content);
    box.addEventListener('scroll', note, { passive: true });
    window.addEventListener('scroll', note, { passive: true });
    return () => {
      sizes.disconnect();
      box.removeEventListener('scroll', note);
      window.removeEventListener('scroll', note);
    };
  }, [talk, talkRef, lastRef, opened.topFirst]);
}

/** Its start at the top of what scrolls, or as near as the end lets it. */
const toStart = (message: HTMLElement) =>
  message.scrollIntoView({ block: 'start', behavior: 'instant' });

function showLast(talk: string | null, box: HTMLElement | null, message: HTMLElement | null) {
  if (talk === null || !message) return;
  // Measured from the top of what scrolls, not from where it is now: that may be the place of the page before, or where the
  // first of the two calls put it before the fonts came. When the last message is in sight from there, it stands there.
  if (scrollsInside(box)) {
    box.scrollTop = 0;
    if (inSightFromTop(box, message)) return;
  } else {
    if (message.getBoundingClientRect().bottom + window.scrollY <= window.innerHeight) return;
    // A smooth scroll under way (globals.css) goes on when the page is asked for the place it is still at, so it is ended
    // first. Nothing is drawn in between.
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  toStart(message);
}
