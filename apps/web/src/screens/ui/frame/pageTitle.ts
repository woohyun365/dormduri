'use client';

import { createContext, useContext } from 'react';

// Moves the keyboard to the page's title: what a part of the page calls when the control the member pressed goes
// away (the retry button while the list loads again, the row of a member just unblocked). The service page gives it.
const FocusPageTitle = createContext<() => void>(() => {});

export const PageTitleFocus = FocusPageTitle.Provider;

export function useFocusPageTitle() {
  return useContext(FocusPageTitle);
}
