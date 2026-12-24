import { useEffect, useState, useSyncExternalStore } from 'react';

/** How a session ends: 15 minutes without activity, 8 hours after the login, or an end only the API knows (OA-R3). */
export type SessionEnd = 'idle' | 'absolute' | 'closed';

/**
 * The end the console shell shows now, kept once for the shell's notice and for a screen that must take something away or
 * open nothing. Only the shell writes it. A screen entered while the notice is up reads the same value.
 */
let shown: SessionEnd | null = null;
/** How many times this tab showed an end or left the console, whatever ended the session. */
let ends = 0;
/** For each server read a screen must take away, the ends when it last showed, or TAKEN. It holds ids only. */
const shownAt = new Map<string, number>();
const TAKEN = -1;
const listeners = new Set<() => void>();

export function showSessionEnd(end: SessionEnd | null) {
  if (shown === end) return;
  if (shown === null) ends += 1;
  shown = end;
  for (const listener of listeners) listener();
}

/**
 * The shell went away: a logout, an end only the server knew or a role revoke led to the login. What the shell showed ends
 * with it, and the login page and the next shell start without an end.
 */
export function leaveShell() {
  if (shown === null) ends += 1;
  else showSessionEnd(null);
}

export const shownSessionEnd = () => shown;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useSessionEnd = () => useSyncExternalStore(subscribe, shownSessionEnd, () => null);

/**
 * Whether this server read is off the screen for good: an end was shown or the shell it was read in went away. The
 * browser's back brings a page back as it was read, with a new component state, so this is kept here for the read and not
 * in the screen. A new read shows again.
 */
export function useRemovedBySessionEnd(readId: string): boolean {
  const ended = useSessionEnd() !== null;
  const [removed, setRemoved] = useState(() => (shownAt.get(readId) ?? ends) < ends);
  if (ended && !removed) setRemoved(true);
  useEffect(() => {
    shownAt.set(readId, removed ? TAKEN : ends);
  }, [readId, removed]);
  return removed || ended;
}
