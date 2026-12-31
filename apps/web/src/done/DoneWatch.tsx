'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { DoneNotice } from '@/screens/ui/feedback/DoneNotice';
import { endDone, lastDone, onDone, type Done } from './doneNotice';

/** How long the notice stays (Owner 2026-12-29): the longest one read slowly. */
export const DONE_STAYS_MS = 5_000;
/** A window that asked closes with the answer, and what is said while it is still open is not heard. */
export const SPOKEN_AFTER_MS = 100;

const none = () => null;

// The notice of what is done, once in the root layout, so it goes on over the page the member is sent to. It does not run
// out while a pointer rests on it or the tab is out of sight.
export function DoneWatch() {
  const done = useSyncExternalStore(onDone, lastDone, none);
  const [held, setHeld] = useState(false);
  const [spoken, setSpoken] = useState<Done | null>(null);
  // It fades out with its last words.
  const [drawn, setDrawn] = useState(done);
  if (done !== null && drawn !== done) {
    setDrawn(done);
    setHeld(false);
  }

  useEffect(() => {
    if (done === null) return;
    const speak = setTimeout(() => setSpoken(done), SPOKEN_AFTER_MS);
    return () => clearTimeout(speak);
  }, [done]);

  useEffect(() => {
    if (done === null || held) return;
    let end: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      clearTimeout(end);
      if (document.visibilityState === 'visible')
        end = setTimeout(() => endDone(done.id), DONE_STAYS_MS);
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      clearTimeout(end);
      document.removeEventListener('visibilitychange', run);
    };
  }, [done, held]);

  return (
    <DoneNotice
      words={drawn?.words ?? ''}
      spoken={done !== null && spoken === done ? done.spoken : ''}
      shown={done !== null}
      onHold={setHeld}
      onDismiss={() => done && endDone(done.id)}
    />
  );
}
