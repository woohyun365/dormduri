// What a service page that reads from the service has: the read running, the read failed, or what it read.
export type LoadState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'ready'; readonly value: T };

/** What counts as a quick read (Owner 2026-12-26): nothing on the page tells that it runs. The bars and the dimming take it
 *  from `--loading-quiet` (styles/tokens/utilities.css); hooks/__tests__/loadingQuiet.test.ts keeps the two the same. */
export const LOADING_QUIET_MS = 500;

export type LoadPhase = Exclude<LoadState<unknown>['status'], 'ready'>;
