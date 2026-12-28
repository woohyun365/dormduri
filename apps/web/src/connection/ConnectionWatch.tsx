'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { ConnectionNotice, type ConnectionPhase } from '@/screens/ui/connection';
import { askNow, onTrouble, troubleSince } from './untilConnected';
import { useRoomUnderNotice } from './useRoomUnderNotice';

/** How long a page waits before it says so, and before it offers '다시 시도'. */
export const NOTICE_AFTER_MS = 5_000;
export const RETRY_AFTER_MS = 30_000;
/** The notice, and what a press asks for, stay at least this long: neither flashes. */
export const STAYS_MS = 1_000;

const noTrouble = () => null;

// The connection notice of every page, once in the root layout. It tells how long the page has waited for the service
// (./untilConnected.ts), whatever on it waits; a page draws none of its own.
export function ConnectionWatch() {
  const since = useSyncExternalStore(onTrouble, troubleSince, noTrouble);
  const [phase, setPhase] = useState<ConnectionPhase>('retrying');
  const [shown, setShown] = useState(false);
  const [asking, setAsking] = useState(false);
  const { open: roomy, place, make: makeRoom, roomRef, noticeRef } = useRoomUnderNotice(shown);
  // A wait that begins anew (the member came back to the tab) is told from its beginning.
  const [told, setTold] = useState(since);
  if (told !== since) {
    setTold(since);
    if (since !== null) setPhase('retrying');
  }

  useEffect(() => {
    if (since === null) return;
    const left = (after: number) => Math.max(0, since + after - Date.now());
    const say = setTimeout(() => {
      setShown(true);
      makeRoom();
    }, left(NOTICE_AFTER_MS));
    const offer = setTimeout(() => setPhase('offered'), left(RETRY_AFTER_MS));
    return () => {
      clearTimeout(say);
      clearTimeout(offer);
    };
  }, [since, makeRoom]);

  // Connected again.
  useEffect(() => {
    if (since !== null || !shown) return;
    const hide = setTimeout(() => setShown(false), STAYS_MS);
    return () => clearTimeout(hide);
  }, [since, shown]);

  function handleRetry() {
    setAsking(true);
    const stays = new Promise((go) => setTimeout(go, STAYS_MS));
    void Promise.all([askNow(), stays]).then(() => setAsking(false));
  }

  return (
    <>
      {roomy ? <div ref={roomRef} aria-hidden="true" className="notice-room" /> : null}
      <ConnectionNotice
        phase={asking && phase === 'offered' ? 'asking' : phase}
        shown={shown}
        place={place}
        ref={noticeRef}
        onRetry={handleRetry}
      />
    </>
  );
}
