import { useCallback, useEffect, useRef, useState } from 'react';

type NoticePlace = { lifted: boolean; tight: boolean; over?: number };

/**
 * Where the notice stands, so that nothing of the page stays under it.
 * - Beside a picture panel (`data-notice-column`), in the middle of the form's column.
 * - Over the foot of the screen (`data-notice-floor`: the independent-service notice and the legal links) where the page has
 *   that much empty space above it, or else over the button that stands right on that foot (`data-notice-over`).
 * - Otherwise at the bottom of the screen, with room at the end of the page, so that the last line can be scrolled out from
 *   under it. The room comes and goes below what the member sees: once the notice is gone it stays while they are in it, as
 *   taking it away would move the page. A page that fits a window with a scrollbar beside it gets none: the bar would push the
 *   page aside.
 * A page that grows under the notice (a next step, a line of error) has it come down once; it does not go up again. Where
 * neither place is free (a low window without touch), it stands over the foot in the middle of the window (`tight`).
 */
export function useRoomUnderNotice(shown: boolean) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<NoticePlace>({ lifted: false, tight: false });
  const roomRef = useRef<HTMLDivElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  /** Called as the notice comes. */
  const make = useCallback(() => {
    const { roomy, ...next } = standing(noticeRef.current);
    setPlace((was) =>
      was.lifted === next.lifted && was.tight === next.tight && was.over === next.over ? was : next,
    );
    setOpen(roomy);
  }, []);

  const { lifted } = place;
  useEffect(() => {
    if (!shown || !lifted) return;
    const page = new MutationObserver(make);
    page.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', make);
    return () => {
      page.disconnect();
      window.removeEventListener('resize', make);
    };
  }, [shown, lifted, make]);

  useEffect(() => {
    if (shown || !open) return;
    const close = () => {
      const top = roomRef.current?.getBoundingClientRect().top ?? Infinity;
      if (top >= window.innerHeight) setOpen(false);
    };
    const frame = requestAnimationFrame(close);
    window.addEventListener('scroll', close, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', close);
    };
  }, [shown, open]);

  return { open, place, make, roomRef, noticeRef };
}

function standing(notice: HTMLElement | null): NoticePlace & { roomy: boolean } {
  const { scrollHeight, clientHeight } = document.documentElement;
  const scrolls = scrollHeight > clientHeight;
  const canScroll = scrolls || window.matchMedia('(pointer: coarse)').matches;
  const floor = document.querySelector('[data-notice-floor]');
  const height = notice?.offsetHeight ?? 0;
  if (!floor || scrolls || floor.getBoundingClientRect().bottom <= window.innerHeight - height) {
    return { lifted: false, tight: false, roomy: canScroll };
  }
  const over = (line: number) => Math.round(window.innerHeight - line);
  const foot = topOf(floor.firstElementChild);
  if (foot - bottomOf(floor.previousElementSibling?.lastElementChild) >= height) {
    return { lifted: true, tight: false, over: over(foot), roomy: false };
  }
  const button = document.querySelector('[data-notice-over]');
  if (button && topOf(button) - endOfWhatIsOver(button) >= height) {
    return { lifted: true, tight: false, over: over(topOf(button)), roomy: false };
  }
  return canScroll
    ? { lifted: false, tight: false, roomy: true }
    : { lifted: true, tight: true, over: over(foot), roomy: false };
}

/** The lowest edge of everything before it: what is right before it may be a line for a screen reader only. */
function endOfWhatIsOver(button: Element) {
  let part = button.previousElementSibling;
  if (!part) return Infinity;
  let end = 0;
  for (; part; part = part.previousElementSibling) end = Math.max(end, bottomOf(part));
  return end;
}

const topOf = (element?: Element | null) => element?.getBoundingClientRect().top ?? 0;
const bottomOf = (element?: Element | null) => element?.getBoundingClientRect().bottom ?? 0;
