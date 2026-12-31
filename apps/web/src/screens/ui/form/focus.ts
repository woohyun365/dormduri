'use client';

import { useEffect, useRef, type RefObject } from 'react';
import type { FocusRequest } from '../model/focusRequest';

/**
 * The title of a flow's step. A member who arrives from another step starts at the top of the page with the focus on
 * the title, so a screen reader reads the new step; the first step of a fresh page takes no focus. A step that asks for
 * one thing to type gives its field: with a mouse the focus goes there, ready to type. On a touch screen it stays on the
 * title, as a focused field would open the keyboard over the question.
 */
export function useArrivalTitle(
  arrived: boolean,
  fieldRef?: RefObject<HTMLElement | null>,
): RefObject<HTMLHeadingElement | null> {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const onMount = useRef({ arrived, fieldRef });
  useEffect(() => {
    if (!onMount.current.arrived) return;
    // At once: the page's own smooth scrolling would slide the new step up from where the last one was left.
    window.scrollTo({ top: 0, behavior: 'instant' });
    const field = onMount.current.fieldRef?.current;
    const types = field && window.matchMedia?.('(pointer: fine)').matches;
    (types ? field : titleRef.current)?.focus({ preventScroll: true });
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

/**
 * Gives the submit button the focus when the words over it leave with the focus on them, as when a limit ends by itself.
 * While a submit runs its result takes the focus, and a focus the member has put elsewhere stays there.
 */
export function useFocusAfterResult(
  shown: boolean,
  pending: boolean,
  submitRef: RefObject<HTMLElement | null>,
) {
  const wasShown = useRef(false);
  useEffect(() => {
    if (wasShown.current && !shown && !pending && document.activeElement === document.body) {
      submitRef.current?.focus({ preventScroll: true });
    }
    wasShown.current = shown;
  }, [shown, pending, submitRef]);
}
