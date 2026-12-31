import { useSyncExternalStore } from 'react';

const never = () => () => undefined;

/** The server's HTML has no chart: its inline sizes would break the page's content security policy. */
export const useInBrowser = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
