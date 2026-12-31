import type { EntrySignalAction } from '@repo/product-metrics-contract';
import { entryPageOf, isKnownRobot, readArrival, type Arrival } from './entry-source';
import { koreanDay } from './korean-day';

/** The BFF route that keeps the entry source and passes a signal on to the count. */
const ENTRY_SIGNAL_PATH = '/api/entry';
/** How long a signal may take before the next one goes. The BFF answers sooner than this. */
export const ENTRY_SIGNAL_LIMIT_MS = 4_000;

/** What this document sends on one Korean day. A new day starts a new one, so an answer of the day before is not its. */
type EntryDay = {
  day: string;
  opening: object;
  wanted: Set<EntrySignalAction>;
  done: Set<EntrySignalAction>;
};

let today: EntryDay | null = null;
let onItsWay: AbortController | null = null;
let stopped = false;

/** The browser says it reloaded the page or went back to it: its address is that of an arrival already told. */
function isReopened(): boolean {
  const [navigation] = performance.getEntriesByType('navigation');
  return (navigation as PerformanceNavigationTiming | undefined)?.type !== 'navigate';
}

/** The visitor arrived on the day the document opened. On a day after that, where they came from is no longer known. */
function openDay(day: string): EntryDay {
  const firstDay = today === null;
  const arrival: Arrival = firstDay
    ? readArrival({
        search: window.location.search,
        referrer: document.referrer,
        userAgent: navigator.userAgent,
        ownHost: window.location.hostname,
      })
    : { channel: 'UNKNOWN' };
  return {
    day,
    opening: {
      entryPage: entryPageOf(window.location.pathname) ?? 'OTHER',
      ...('tags' in arrival ? arrival : { ...arrival, linkId: null }),
      reopened: firstDay && isReopened(),
    },
    wanted: new Set(),
    done: new Set(),
  };
}

/** Whether the BFF is done with the signal. Everything else (no answer, a refusal, a cut) leaves it to be sent again. */
async function send(action: EntrySignalAction, opening: object): Promise<boolean> {
  const cut = new AbortController();
  const limit = setTimeout(() => cut.abort(), ENTRY_SIGNAL_LIMIT_MS);
  onItsWay = cut;
  try {
    const response = await fetch(ENTRY_SIGNAL_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...opening }),
      credentials: 'same-origin',
      // Not the address of the page: an ad's click id and a link's tags are in it.
      referrerPolicy: 'strict-origin',
      keepalive: true,
      priority: 'low',
      signal: cut.signal,
    });
    const answer = (await response.json()) as { settled?: unknown } | null;
    return response.ok && answer?.settled === true;
  } catch {
    return false;
  } finally {
    clearTimeout(limit);
    onItsWay = null;
  }
}

/** One after the other, as each answer may write the cookie the next one is counted by. Each is tried once a round. */
async function sendWanted(entryDay: EntryDay): Promise<void> {
  for (const action of entryDay.wanted) {
    if (stopped || entryDay !== today) return;
    if (!entryDay.done.has(action) && (await send(action, entryDay.opening))) {
      entryDay.done.add(action);
    }
  }
}

let round: Promise<void> | null = null;

/**
 * Tells the count of a step of a visitor who is not logged in: once a Korean day for each document, and the BFF holds it
 * to once for the browser. A signal that did not get through goes again with the next one, never by itself. Nothing of
 * it reaches the page: every failure ends here.
 */
export function sendEntrySignal(action: EntrySignalAction): void {
  try {
    if (
      stopped ||
      !navigator.cookieEnabled ||
      navigator.webdriver ||
      isKnownRobot(navigator.userAgent)
    ) {
      return;
    }
    const day = koreanDay();
    if (today?.day !== day) today = openDay(day);
    today.wanted.add(action);
    const entryDay = today;
    round ??= sendWanted(entryDay).finally(() => {
      round = null;
    });
  } catch {
    // The signal never decides the page.
  }
}

/**
 * Cuts the signal on its way and sends no more from this document. The signup calls it before it goes out: an answer
 * after that would bring back the cookie the signup clears.
 */
export function stopEntrySignals(): void {
  stopped = true;
  onItsWay?.abort();
}
