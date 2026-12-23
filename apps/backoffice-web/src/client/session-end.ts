import { useEffect, useState } from 'react';
import { SESSION_ACTIVITY_EVENT } from './bff-client';

/** How a session ends: 15 minutes without activity, 8 hours after the login, or an end only the API knows (OA-R3). */
export type SessionEnd = 'idle' | 'absolute' | 'closed';

/**
 * Fired by the console shell when its ended notice comes up, with the `SessionEnd` as detail, so a screen can take away
 * what must not stay on it. The shell counts this window's activity only.
 */
export const SESSION_ENDED_EVENT = 'backoffice:session-ended';

/** The end the shell shows now, or null. Activity clears an idle notice that came too early; a closed session stays. */
export function useSessionEnd(): SessionEnd | null {
  const [ended, setEnded] = useState<SessionEnd | null>(null);
  useEffect(() => {
    const onEnded = (event: Event) => setEnded((event as CustomEvent<SessionEnd>).detail);
    const onActivity = () => setEnded((shown) => (shown === 'closed' ? shown : null));
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    window.addEventListener(SESSION_ACTIVITY_EVENT, onActivity);
    return () => {
      window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
      window.removeEventListener(SESSION_ACTIVITY_EVENT, onActivity);
    };
  }, []);
  return ended;
}
