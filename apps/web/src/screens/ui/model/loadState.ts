// What a service page that reads from the service has: the read running, the read failed, or what it read.
export type LoadState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | {
      readonly status: 'ready';
      readonly value: T;
      /** The value is what was read last: reading it anew failed. */
      readonly failed?: true;
      /** That value is being read again after the failure. */
      readonly retrying?: true;
    };

/** The phase a page's LoadStatus tells: a last value whose read failed (`outdated`) is shown under that failure, also while
 *  it is read again. */
export const phaseOf = <S extends { readonly status: string }>(
  read: S & { readonly failed?: true; readonly retrying?: true },
): S['status'] | 'outdated' | 'retrying' =>
  read.failed ? (read.retrying ? 'retrying' : 'outdated') : read.status;

/** What counts as a quick read (Owner 2026-12-26): nothing on the page tells that it runs. The bars and the dimming take it
 *  from `--loading-quiet` (styles/tokens/utilities.css); hooks/__tests__/loadingQuiet.test.ts keeps the two the same. */
export const LOADING_QUIET_MS = 500;

export type LoadPhase = Exclude<LoadState<unknown>['status'], 'ready'>;
