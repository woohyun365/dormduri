'use client';

import { createContext, useContext, type ReactNode } from 'react';

const RestrictedMarkContext = createContext(false);

/** Hands the pages of a layout whether the server saw the restricted mark (`@/auth/RestrictedMark`). */
export function RestrictedMarkProvider({
  marked,
  children,
}: {
  readonly marked: boolean;
  readonly children: ReactNode;
}) {
  return <RestrictedMarkContext value={marked}>{children}</RestrictedMarkContext>;
}

export function useRestrictedMark(): boolean {
  return useContext(RestrictedMarkContext);
}
