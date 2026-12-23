import { useSyncExternalStore } from 'react';

/** How a session ends: 15 minutes without activity, 8 hours after the login, or an end only the API knows (OA-R3). */
export type SessionEnd = 'idle' | 'absolute' | 'closed';

/**
 * The end the console shell shows now, kept once for the shell's notice and for a screen that must take something away or
 * open nothing. Only the shell writes it. A screen entered while the notice is up reads the same value.
 */
let shown: SessionEnd | null = null;
const listeners = new Set<() => void>();

export function showSessionEnd(end: SessionEnd | null) {
  if (shown === end) return;
  shown = end;
  for (const listener of listeners) listener();
}

export const shownSessionEnd = () => shown;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useSessionEnd = () => useSyncExternalStore(subscribe, shownSessionEnd, () => null);
