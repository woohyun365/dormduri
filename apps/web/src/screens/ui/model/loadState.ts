// What a service page that reads from the service has: the read running, the read failed, or what it read.
export type LoadState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'ready'; readonly value: T };

export type LoadPhase = Exclude<LoadState<unknown>['status'], 'ready'>;
