'use client';

import { useEffect, useRef, type RefObject } from 'react';
import type { FocusRequest } from '../model/focusRequest';

/**
 * The title of a flow's step. A member who arrives from another step starts at the top of the page with the focus on
 * the title, so a screen reader reads the new step; the first step of a fresh page takes no focus.
 */
export function useArrivalTitle(arrived: boolean): RefObject<HTMLHeadingElement | null> {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const arrivedOnMount = useRef(arrived);
  useEffect(() => {
    if (!arrivedOnMount.current) return;
    window.scrollTo(0, 0);
    titleRef.current?.focus({ preventScroll: true });
  }, []);
  return titleRef;
}

/**
 * Moves the focus to the part the controller asks for, once per request. Call it after `useArrivalTitle`, so a step
 * the member is sent back to lands on the field to fix instead of the title.
 */
export function useFocusRequest<Target extends string>(
  request: FocusRequest<Target> | null,
  refs: Readonly<Record<Target, RefObject<HTMLElement | null>>>,
) {
  const latestRefs = useRef(refs);
  useEffect(() => {
    latestRefs.current = refs;
  });
  const id = request?.id;
  const target = request?.target;
  useEffect(() => {
    if (id === undefined || target === undefined) return;
    latestRefs.current[target].current?.focus();
  }, [id, target]);
}
