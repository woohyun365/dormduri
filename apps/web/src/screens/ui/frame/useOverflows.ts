'use client';

import { useCallback, useSyncExternalStore, type RefObject } from 'react';

/** Whether more stands in the element than its height shows, now and as either changes. Its first child holds all of it. */
export function useOverflows(ref: RefObject<HTMLElement | null> | null): boolean {
  const watch = useCallback(
    (look: () => void) => {
      const element = ref?.current;
      if (!element) return () => undefined;
      const sizes = new ResizeObserver(look);
      sizes.observe(element);
      if (element.firstElementChild) sizes.observe(element.firstElementChild);
      return () => sizes.disconnect();
    },
    [ref],
  );
  return useSyncExternalStore(
    watch,
    () => {
      const element = ref?.current;
      return element ? element.scrollHeight > element.clientHeight + 1 : false;
    },
    () => false,
  );
}
