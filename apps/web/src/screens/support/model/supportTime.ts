import { formatDayAndTime } from '../../ui/model/seoulTime';

export { formatDay, formatDayAndTime, formatSince } from '../../ui/model/seoulTime';

const MINUTE_MS = 60_000;

/** The time a wait ends, rounded up to the minute so the shown time is never early. */
export function formatWaitEnd(iso: string, now: Date): string {
  const end = Math.ceil(new Date(iso).getTime() / MINUTE_MS) * MINUTE_MS;
  return formatDayAndTime(new Date(end).toISOString(), now);
}
