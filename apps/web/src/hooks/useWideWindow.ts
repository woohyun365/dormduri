import { useSyncExternalStore } from 'react';

// Where the list beside an inquiry shows (Tailwind's 2xl, screens/ui/nav ActivityPage `listPane`).
const WIDE_WINDOW = '(min-width: 96rem)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia(WIDE_WINDOW);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** Whether the window has room for the list beside a page, so a narrow one does not read a list it never shows. */
export function useWideWindow(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE_WINDOW).matches,
    () => false,
  );
}
