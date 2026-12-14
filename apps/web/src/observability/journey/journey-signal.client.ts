import type { AuthJourneySignalStep } from '@repo/account-contract';

/** The BFF route that takes the step name and passes it on to the API journey counter. */
export const JOURNEY_SIGNAL_PATH = '/api/auth/journey';

/**
 * Tells the journey counter that the member reached or left a step only the browser sees. The body is the step name
 * alone. The page may be going away, so the browser's beacon carries it, or a request kept alive past the page when
 * there is no beacon. Nothing of it reaches the screen: every failure ends here.
 */
export function sendJourneySignal(step: AuthJourneySignalStep): void {
  try {
    const body = JSON.stringify({ step });
    // A string body goes as text/plain, which every browser lets a beacon send.
    if (
      typeof navigator.sendBeacon === 'function' &&
      navigator.sendBeacon(JOURNEY_SIGNAL_PATH, body)
    ) {
      return;
    }
    void fetch(JOURNEY_SIGNAL_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      credentials: 'omit',
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // The signal never decides the screen or the navigation.
  }
}

export type JourneyScreenSignals = {
  /** The step to send when the member is on the screen; null sends nothing. */
  entered: () => AuthJourneySignalStep | null;
  /** The step to send when the member leaves the screen; null when there is nothing to tell, such as after a submit. */
  left: () => AuthJourneySignalStep | null;
};

/**
 * Sends `entered` now and `left` once when the page goes away or the caller stops watching (its screen unmounts). A
 * page the browser brings back from its back-forward cache is on the screen again, so it sends `entered` again and is
 * watched anew. Returns the stop function, for an effect's cleanup.
 */
export function watchJourneyScreen(signals: JourneyScreenSignals): () => void {
  let leftSent = false;
  const send = (step: AuthJourneySignalStep | null) => {
    if (step) sendJourneySignal(step);
  };
  const leave = () => {
    if (leftSent) return;
    leftSent = true;
    send(signals.left());
  };
  const onPageShow = (event: PageTransitionEvent) => {
    if (!event.persisted || !leftSent) return;
    leftSent = false;
    send(signals.entered());
  };

  send(signals.entered());
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', onPageShow);
  return () => {
    window.removeEventListener('pagehide', leave);
    window.removeEventListener('pageshow', onPageShow);
    leave();
  };
}
