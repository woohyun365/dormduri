// What the device remembers of the notices (Notices plan D-NC3): the notices whose window was closed for the Korean day,
// and the bands someone not logged in closed. A value of another shape reads as nothing, and a device that keeps nothing
// (storage turned off) forgets without an error, so the page then remembers for the visit only.
const SET_ASIDE_TODAY = 'dormduri:notice-window-today';
const CLOSED_BANDS = 'dormduri:closed-notice-bands';

const koreanDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The page's own memory holds it for the visit.
  }
}

const idsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) && value.every((id) => typeof id === 'string') ? value : [];

/** The notices whose window was closed today, in Korean time. */
export function setAsideToday(now: Date): ReadonlySet<string> {
  const stored = read(SET_ASIDE_TODAY);
  if (typeof stored !== 'object' || stored === null || !('day' in stored) || !('ids' in stored)) {
    return new Set();
  }
  return new Set(stored.day === koreanDay.format(now) ? idsOf(stored.ids) : []);
}

/** Adds them to today's; those of another day go. */
export function setAsideForToday(ids: readonly string[], now: Date) {
  const day = koreanDay.format(now);
  write(SET_ASIDE_TODAY, { day, ids: [...new Set([...setAsideToday(now), ...ids])] });
}

/** The bands closed on this device without a login. */
export function closedOnDevice(): ReadonlySet<string> {
  return new Set(idsOf(read(CLOSED_BANDS)));
}

export function closeOnDevice(id: string) {
  write(CLOSED_BANDS, [...new Set([...closedOnDevice(), id])]);
}

/** Drops the closed bands whose notice is over. */
export function keepClosedOnDevice(live: ReadonlySet<string>) {
  const closed = [...closedOnDevice()];
  const kept = closed.filter((id) => live.has(id));
  if (kept.length < closed.length) write(CLOSED_BANDS, kept);
}
