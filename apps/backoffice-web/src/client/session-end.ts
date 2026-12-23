import { useEffect, useState } from 'react';

/** How a session ends: 15 minutes without activity, 8 hours after the login, or an end only the API knows (OA-R3). */
export type SessionEnd = 'idle' | 'absolute' | 'closed';

/**
 * Fired by the console shell with the `SessionEnd` as detail when its ended notice comes up, so a screen can take away
 * what must not stay on it, and with null when activity takes that notice away. The shell alone decides which it is, and
 * it counts this window's activity only.
 */
export const SESSION_ENDED_EVENT = 'backoffice:session-ended';

/** The end the shell shows now, or null. */
export function useSessionEnd(): SessionEnd | null {
  const [ended, setEnded] = useState<SessionEnd | null>(null);
  useEffect(() => {
    const onEnded = (event: Event) => setEnded((event as CustomEvent<SessionEnd | null>).detail);
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
  }, []);
  return ended;
}
