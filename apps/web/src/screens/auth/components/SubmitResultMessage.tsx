import type { RefObject } from 'react';
import { Callout, FormMessage } from '@/screens/ui/form';
import type { SubmitResult, SubmitResultCopy } from '../model/submitResult';

// The box over the submit button when the submit failed as a whole: a wait as a caution, anything else in the danger
// look. The time of a limit is on the button.
export function SubmitResultMessage({
  id,
  result,
  copy,
  focusRef,
}: {
  id: string;
  result: SubmitResult;
  copy: SubmitResultCopy;
  focusRef: RefObject<HTMLDivElement | null>;
}) {
  const { title, detail } = copy[result.kind];
  return result.kind === 'capacity' || result.kind === 'throttled' ? (
    <Callout
      id={id}
      tone="caution"
      role="alert"
      focusRef={focusRef}
      title={title}
      detail={detail}
    />
  ) : (
    <FormMessage id={id} focusRef={focusRef} detail={detail}>
      {title}
    </FormMessage>
  );
}
