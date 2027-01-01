import { useEffect, type RefObject } from 'react';

/** Less than this is a browser's own toolbar that came or went, in px. */
const KEYBOARD = 150;

const isHeld = (page: HTMLElement) => {
  const most = parseFloat(getComputedStyle(page).maxHeight);
  return most <= document.documentElement.clientHeight;
};

// A page that holds its frame (`holds-window`) under a phone's keyboard. The keyboard lies over the page and makes only what
// is seen of it smaller: the browser would move the page up to the box being written in and leave out what it answers. So
// while a box of several lines is written in, the page is as tall as what is seen and stands there (`data-typing`). Where
// that is too low for everything, its bar and the pages above it make room (`data-low`). Where the page scrolls as a whole,
// and while it is zoomed, the browser's own way stays.
export function useKeyboardRoom(ref: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    const page = ref.current;
    const seen = window.visualViewport;
    if (!on || !page || !seen) return;
    const clear = () => {
      page.removeAttribute('data-typing');
      page.removeAttribute('data-low');
      page.style.removeProperty('--seen-height');
      page.style.removeProperty('--seen-top');
    };
    const fit = () => {
      const box = document.activeElement;
      const writing = box instanceof HTMLTextAreaElement && page.contains(box);
      const covered =
        Math.abs(seen.scale - 1) < 0.01 &&
        document.documentElement.clientHeight - seen.height > KEYBOARD;
      // The focus leaves the box before the keyboard does, and before the press that took it: the page waits for the
      // keyboard, or the button would move away from under the finger.
      if (!covered || !(writing || page.hasAttribute('data-typing')) || !isHeld(page))
        return clear();
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      page.style.setProperty('--seen-height', `${seen.height}px`);
      page.style.setProperty('--seen-top', `${seen.pageTop}px`);
      page.toggleAttribute('data-typing', true);
      page.toggleAttribute('data-low', seen.height < 34 * rem);
    };
    fit();
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    page.addEventListener('focusin', fit);
    return () => {
      seen.removeEventListener('resize', fit);
      seen.removeEventListener('scroll', fit);
      page.removeEventListener('focusin', fit);
      clear();
    };
  }, [ref, on]);
}
