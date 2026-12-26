'use client';

import { useEffect, useState } from 'react';
import { afterSkeleton } from './skeletonRest';

/**
 * A value the page is told without a read of its own (what the session says), held back like a read's answer: until the
 * skeleton in its place has been seen long enough. One known from the start is there at once.
 */
export function useAfterSkeleton<T>(value: T | undefined): T | undefined {
  const known = value !== undefined;
  const [drawn, setDrawn] = useState(known);
  useEffect(() => {
    if (known && !drawn) return afterSkeleton(() => setDrawn(true));
  }, [known, drawn]);
  return drawn ? value : undefined;
}
