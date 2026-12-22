'use client';

import { createContext, useContext, type ReactNode } from 'react';

// The band every page of a layout stands under its bar (the service notices): the layout's provider gives it once, so
// no page passes it on. A page that gives its own `topNotice` shows that one, and a page without a provider (a story, a
// test) shows none.
const Standing = createContext<((width: string) => ReactNode) | undefined>(undefined);

export const StandingNotice = Standing.Provider;

export function useStandingNotice() {
  return useContext(Standing);
}
