import { useEffect, useState, useSyncExternalStore } from 'react';

/** How a session ends: 15 minutes without activity, 8 hours after the login, or an end only the API knows (OA-R3). */
export type SessionEnd = 'idle' | 'absolute' | 'closed';

/**
 * The end the console shell shows now, kept once for the shell's notice and for a screen that must take something away or
 * open nothing. Only the shell writes it. A screen entered while the notice is up reads the same value.
 */
let shown: SessionEnd | null = null;
/** How many ends this tab has shown. */
let ends = 0;
/** For each server read a screen showed and must take away, the ends before it was first shown. It holds ids only. */
const endsBefore = new Map<string, number>();
const listeners = new Set<() => void>();

export function showSessionEnd(end: SessionEnd | null) {
  if (shown === end) return;
  if (shown === null) ends += 1;
  shown = end;
  for (const listener of listeners) listener();
}

export const shownSessionEnd = () => shown;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useSessionEnd = () => useSyncExternalStore(subscribe, shownSessionEnd, () => null);

/**
 * Whether an end took this server read off the screen. The browser's back brings a page back as it was read, with a new
 * component state, so what was taken away is kept here for the read and not in the screen. A new read shows again.
 */
export function useRemovedBySessionEnd(readId: string): boolean {
  const ended = useSessionEnd() !== null;
  const [removed, setRemoved] = useState(() => (endsBefore.get(readId) ?? ends) < ends);
  if (ended && !removed) setRemoved(true);
  useEffect(() => {
    if (!endsBefore.has(readId)) endsBefore.set(readId, shown === null ? ends : ends - 1);
  }, [readId]);
  return removed || ended;
}
