import { useSyncExternalStore } from 'react';

function subscribe() {
  return () => undefined;
}

/** False in the server's HTML and the first paint that takes it over, true once this page's script runs. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
