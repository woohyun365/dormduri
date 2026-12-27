// KST times by where they show (design guide ⑦). Lists show minutes (`2026-11-24 09:58`); the audit table shows seconds
// (`2026-11-24 09:58:12`) because rows of one minute are read in order. The column header `(KST)` or a trailing word says
// KST. Details use seconds with the KST suffix (`2026-11-24 09:58:12 KST`), so a list row and its detail read alike.
const PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function kstParts(iso: string): Record<string, string> {
  return Object.fromEntries(
    PARTS.formatToParts(new Date(iso)).map((part) => [part.type, part.value]),
  );
}

export function formatKstShort(iso: string | null): string {
  if (!iso) return '—';
  const parts = kstParts(iso);
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/** The time of day a list was read (`09:58`), beside its count. */
export function formatKstClock(iso: string): string {
  const parts = kstParts(iso);
  return `${parts.hour}:${parts.minute}`;
}

export function formatKstSeconds(iso: string | null): string {
  if (!iso) return '—';
  const parts = kstParts(iso);
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function formatKstDetail(iso: string | null): string {
  return iso ? `${formatKstSeconds(iso)} KST` : '—';
}

export function shortId(id: string | null): string {
  return id ? id.slice(0, 8) : '—';
}

/**
 * A wait in seconds in its two largest units, rounded down (`3시간 20분`, `2일 4시간`); under a minute reads `1분 미만`
 * and no wait reads `—`.
 */
export function formatWait(seconds: number | null): string {
  if (seconds === null) return '—';
  if (seconds < 60) return '1분 미만';
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (hours === 0) return `${minutes}분`;
  if (days === 0) return minutes % 60 ? `${hours}시간 ${minutes % 60}분` : `${hours}시간`;
  return hours % 24 ? `${days}일 ${hours % 24}시간` : `${days}일`;
}

/** A threshold in whole hours (`24시간`, `4시간`), as the alert rules and the policy name them. */
export function formatThreshold(seconds: number): string {
  return seconds % 3_600 === 0 ? `${seconds / 3_600}시간` : formatWait(seconds);
}
