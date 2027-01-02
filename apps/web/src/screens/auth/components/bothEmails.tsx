'use client';

import { createContext, useContext, type ReactNode } from 'react';

// Whether a screen speaks of two addresses (the school's and the one in daily use) instead of the school's alone. The
// frame sets it; the signup's bar and the words beside the panel read it.
const BothEmails = createContext(false);

export function BothEmailsProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <BothEmails value={on}>{children}</BothEmails>;
}

export const useBothEmails = () => useContext(BothEmails);
