// What a service page that reads from the service has: the read running, the read running long (a slow connection),
// the read failed, or what it read. The route moves `loading` to `slow` when the read outlasts its wait.
export type LoadState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'slow' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'ready'; readonly value: T };

export type LoadPhase = Exclude<LoadState<unknown>['status'], 'ready'>;

/** The read has not answered yet: the page keeps the places of what it will give. */
export function isReading(status: string): status is 'loading' | 'slow' {
  return status === 'loading' || status === 'slow';
}
