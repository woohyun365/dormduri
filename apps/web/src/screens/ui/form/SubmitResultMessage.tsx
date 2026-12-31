import type { RefObject } from 'react';
import type { SubmitResult, SubmitResultCopy } from '../model/submitResult';
import { ResultNote } from './ResultNote';

// What stands over the submit button when the submit failed as a whole: a wait as a caution, anything else in the danger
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
  return (
    <ResultNote
      id={id}
      tone={result.kind === 'capacity' || result.kind === 'throttled' ? 'caution' : 'danger'}
      focusRef={focusRef}
      title={title}
      detail={detail}
    />
  );
}
