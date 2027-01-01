import { useSyncExternalStore } from 'react';

// From where a list shows beside what it opened: Tailwind's 2xl for a notice's page (screens/ui/nav ActivityPage `listPane`),
// its lg for the inquiries and the records (ListDetailPage).
const WIDE_WINDOWS = { '2xl': '(min-width: 96rem)', lg: '(min-width: 64rem)' } as const;

const watchers = {
  '2xl': watch(WIDE_WINDOWS['2xl']),
  lg: watch(WIDE_WINDOWS.lg),
};

function watch(media: string) {
  return {
    subscribe: (onChange: () => void) => {
      const query = window.matchMedia(media);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    matches: () => window.matchMedia(media).matches,
  };
}

/** Whether the window has room for the list beside a page, so a narrow one does not read a list it never shows. */
export function useWideWindow(from: keyof typeof WIDE_WINDOWS): boolean {
  const { subscribe, matches } = watchers[from];
  return useSyncExternalStore(subscribe, matches, () => false);
}
