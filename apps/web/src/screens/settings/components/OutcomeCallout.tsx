import type { ComponentProps } from 'react';
import { Callout } from '@/screens/ui/form';
import { TitleFocus } from '@/screens/ui/frame';

// Why a save did not happen when that takes the form's place. A reason known before anything was pressed is a plain
// Callout and moves nothing.
export function OutcomeCallout(props: ComponentProps<typeof Callout>) {
  return (
    <>
      <TitleFocus />
      <Callout {...props} />
    </>
  );
}
