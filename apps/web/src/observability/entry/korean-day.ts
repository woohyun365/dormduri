const KOREA_AHEAD_MS = 9 * 60 * 60 * 1000;

/** The Korean calendar day of now, as `YYYY-MM-DD`. */
export function koreanDay(): string {
  return new Date(Date.now() + KOREA_AHEAD_MS).toISOString().slice(0, 10);
}
