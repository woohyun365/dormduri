'use client';

import { useEffect, useRef } from 'react';

const ENTRY_KEY = 'dormduriWindow';
let lastEntry = 0;

function currentEntry(): unknown {
  return (history.state as Record<string, unknown> | null)?.[ENTRY_KEY];
}

/**
 * Going back closes the opened window instead of leaving the page. While the component using it is mounted the page
 * holds one more history entry with the same address; going back to the entry before it calls `onDismiss`, and a
 * window closed another way takes its entry back.
 *
 * The entry is added in a microtask: late enough that the effect React runs twice in development adds one, and before
 * any other event. A timer is not: a browser holds it until the next frame is drawn, and going back on a busy phone
 * comes first. The entry copies `history.state`: Next.js keeps its route tree there, and the signup's own leave guard
 * its mark. The browser's scroll restoration is off only until the entry under it is back, as that return must not move
 * the page under the window. Left off, every page opened from there would start with it off too.
 */
export function useBackDismiss(onDismiss: () => void) {
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });

  useEffect(() => {
    let open = true;
    let entry: string | null = null;
    const isOnEntry = () => entry !== null && currentEntry() === entry;
    // Stays until the return: closed another way, the window is gone before the return it asked for comes.
    const onPopState = () => {
      if (isOnEntry()) return;
      window.removeEventListener('popstate', onPopState);
      // After this return, which the browser may still be finishing.
      setTimeout(() => {
        history.scrollRestoration = 'auto';
      });
      if (open) dismiss.current();
    };
    queueMicrotask(() => {
      if (!open) return;
      lastEntry += 1;
      entry = `${Date.now()}-${lastEntry}`;
      history.scrollRestoration = 'manual';
      history.pushState({ ...(history.state as object | null), [ENTRY_KEY]: entry }, '');
      window.addEventListener('popstate', onPopState);
    });
    return () => {
      open = false;
      if (isOnEntry()) history.back();
      else window.removeEventListener('popstate', onPopState);
    };
  }, []);
}
