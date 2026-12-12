'use client';

import { useEffect, useRef } from 'react';

// Where the browser paints outside the page (overscroll, the bars of a phone browser, the safe area), it uses
// the html and body background, which the app theme keeps white (globals.css). While the page root that holds
// this is on screen, html and body take its background; leaving restores what they had. Only a page root
// renders it, not a section story. Two roots on one document (a docs page, or one page leaving as the next
// arrives) share one saved value: the first to mount saves it and the last to unmount restores it. A root that
// follows the OS color setting (data-palette auto) is read again when the setting changes.
let mounted = 0;
let saved: { element: HTMLElement; value: string }[] = [];

export function DocumentBackground() {
  const markerRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = markerRef.current?.closest('[data-palette]');
    if (!root) return;
    const targets = [document.documentElement, document.body];
    if (mounted === 0) {
      saved = targets.map((element) => ({ element, value: element.style.backgroundColor }));
    }
    mounted += 1;
    const paint = () => {
      const background = getComputedStyle(root).backgroundColor;
      for (const element of targets) element.style.backgroundColor = background;
    };
    paint();
    const scheme = window.matchMedia?.('(prefers-color-scheme: dark)');
    scheme?.addEventListener('change', paint);
    return () => {
      scheme?.removeEventListener('change', paint);
      mounted -= 1;
      if (mounted > 0) return;
      for (const { element, value } of saved) element.style.backgroundColor = value;
      saved = [];
    };
  }, []);
  return <span ref={markerRef} hidden />;
}
