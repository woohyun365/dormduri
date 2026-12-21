'use client';

import { useLayoutEffect, type ComponentProps } from 'react';
import { Callout } from '@/screens/ui/form';
import { useFocusPageTitle } from '@/screens/ui/frame/pageTitle';

// What a save came to when it takes the form's place: the button the member pressed is gone with the form, so the
// keyboard goes to the page's title before the member can press anything else. A reason known before anything was
// pressed is a plain Callout and moves nothing.
export function OutcomeCallout(props: ComponentProps<typeof Callout>) {
  const focusTitle = useFocusPageTitle();
  useLayoutEffect(() => focusTitle(), [focusTitle]);
  return <Callout {...props} />;
}
