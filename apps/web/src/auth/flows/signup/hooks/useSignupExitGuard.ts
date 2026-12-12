'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';

const MARK = 'dormduriSignupGuard';

/** Where leaving goes: `back` to the page before signup, `home` when signup is the tab's first page. */
type Way = 'back' | 'home';

function markOf(state: unknown): Way | null {
  return (state as Record<string, Way> | null)?.[MARK] ?? null;
}

interface UseSignupExitGuardInput {
  /** Something was typed or agreed to that leaving would throw away. */
  shouldWarn: boolean;
  goHome: () => void;
}

/**
 * Asks before leaving signup with something typed, on every way out the page can see: the logo and the browser's back
 * (a question on the page) and a reload, a closed tab or another address (the browser's own question).
 *
 * For back the page adds one history entry with the same address while there is something to lose. Going back then lands
 * on the entry under it, still on this page, and the question opens there: staying adds the entry again, leaving goes
 * one further back. The entry copies `history.state`, where Next.js keeps its route tree; a window opened over the page
 * adds its own entry with the mark copied (useBackDismiss), so closing it by going back is not a way out.
 */
export function useSignupExitGuard({ shouldWarn, goHome }: UseSignupExitGuardInput) {
  const [asking, setAsking] = useState<Way | null>(null);
  // The page stands on the added entry, or on a window's over it.
  const armedRef = useRef(false);
  const wayBackRef = useRef<Way>('home');
  const warnedRef = useRef(false);
  const leavingRef = useRef(false);
  // The entry is taken back because nothing is left to lose: the return it causes asks nothing.
  const retiringRef = useRef(false);

  useEffect(() => {
    const mark = markOf(history.state);
    armedRef.current = mark !== null;
    wayBackRef.current = mark ?? (history.length > 1 ? 'back' : 'home');
  }, []);

  useEffect(() => {
    if (shouldWarn) {
      warnedRef.current = true;
      if (!armedRef.current) addEntry(armedRef, wayBackRef.current);
      return;
    }
    if (!warnedRef.current) return;
    warnedRef.current = false;
    if (!armedRef.current || retiringRef.current || leavingRef.current) return;
    retiringRef.current = true;
    history.back();
  }, [shouldWarn]);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const marked = markOf(event.state) !== null;
      const wasArmed = armedRef.current;
      const retiring = retiringRef.current;
      armedRef.current = marked;
      retiringRef.current = false;
      if (marked) {
        setAsking(null);
        return;
      }
      if (!wasArmed || leavingRef.current) return;
      if (retiring) {
        // Something was typed again before this return came: there is something to lose, so the entry is needed.
        if (shouldWarn) addEntry(armedRef, wayBackRef.current);
        return;
      }
      if (shouldWarn) setAsking('back');
      // Back on an entry left from an earlier visit, with nothing typed: the member means the page before.
      else if (wayBackRef.current === 'back') history.back();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [shouldWarn]);

  useEffect(() => {
    if (!shouldWarn) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!leavingRef.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [shouldWarn]);

  return {
    isAsking: shouldWarn && asking !== null,
    onHomeClick: (event: MouseEvent<HTMLAnchorElement>) => {
      // A click that opens another tab leaves this page as it is.
      if (!shouldWarn || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      setAsking('home');
    },
    stay: () => {
      setAsking(null);
      if (!armedRef.current) addEntry(armedRef, wayBackRef.current);
    },
    leave: () => {
      leavingRef.current = true;
      setAsking(null);
      if (asking === 'back' && wayBackRef.current === 'back') history.back();
      else goHome();
    },
  };
}

function addEntry(armedRef: { current: boolean }, way: Way) {
  armedRef.current = true;
  history.pushState({ ...(history.state as object | null), [MARK]: way }, '');
}
