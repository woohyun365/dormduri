/**
 * The requests this tab opened. The screen does not read the page again after an opening, so the browser's back and
 * forward could bring back a page that still offers it. It holds ids only, and a reload empties it.
 */
const openedIds = new Set<string>();

export function noteOpened(requestId: string): void {
  openedIds.add(requestId);
}

export function wasOpened(requestId: string): boolean {
  return openedIds.has(requestId);
}
