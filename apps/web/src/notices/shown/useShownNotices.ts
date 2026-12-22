'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createShownNotices, nothingShown } from './shownNotices';

/** The notices a layout's pages or the arrival screen show, read again whenever `place` (the page) changes. */
export function useShownNotices(options: Parameters<typeof createShownNotices>[0], place: string) {
  const [notices] = useState(() => createShownNotices(options));
  const shown = useSyncExternalStore(notices.subscribe, notices.shown, () => nothingShown);

  useEffect(() => {
    notices.start();
    return notices.stop;
  }, [notices]);
  useEffect(() => notices.visit(), [notices, place]);

  return { notices, shown };
}
