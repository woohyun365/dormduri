import { useEffect, useState, type RefObject } from 'react';

/** What a scrolled box hides at its two ends now: content over the part in view, and more of it below. */
export type ScrollEdges = { readonly above: boolean; readonly below: boolean };

// Read on every scroll and whenever the box or the one element in it changes its size (a field that opens under a choice,
// the keyboard of a phone, larger text).
export function useScrollEdges(box: RefObject<HTMLElement | null>): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>({ above: false, below: false });
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const read = () => {
      const above = element.scrollTop > 1;
      const below = element.scrollTop + element.clientHeight < element.scrollHeight - 1;
      setEdges((last) => (last.above === above && last.below === below ? last : { above, below }));
    };
    read();
    element.addEventListener('scroll', read, { passive: true });
    // jsdom has no layout and no ResizeObserver.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    sizes?.observe(element);
    if (element.firstElementChild) sizes?.observe(element.firstElementChild);
    return () => {
      element.removeEventListener('scroll', read);
      sizes?.disconnect();
    };
  }, [box]);
  return edges;
}
