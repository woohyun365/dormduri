'use client';

import { useLayoutEffect } from 'react';
import { useFocusPageTitle } from './pageTitle';

// Puts the keyboard on the page's title once what the member pressed is gone with what it did (a form whose value was
// saved, the row of a device logged out), before they can press anything else. It does so when it is drawn, or for each
// `request` where the page stays: none is no request yet.
export function TitleFocus({ request = 0 }: { request?: number | null }) {
  const focusTitle = useFocusPageTitle();
  useLayoutEffect(() => {
    if (request !== null) focusTitle();
  }, [focusTitle, request]);
  return null;
}
