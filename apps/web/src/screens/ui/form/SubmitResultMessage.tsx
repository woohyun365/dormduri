import type { RefObject } from 'react';
import type { SubmitResult, SubmitResultCopy } from '../model/submitResult';
import { Callout } from './Callout';
import { ResultNote } from './ResultNote';

// What stands over the submit button when the submit failed as a whole: a wait as a caution, anything else in the danger
// look. The time of a limit is on the button. `note` is the words without a box (Owner 2026-12-31), which a page takes once
// its own notices follow that split.
export function SubmitResultMessage({
  id,
  result,
  copy,
  focusRef,
  look = 'box',
}: {
  id: string;
  result: SubmitResult;
  copy: SubmitResultCopy;
  focusRef: RefObject<HTMLDivElement | null>;
  look?: 'box' | 'note';
}) {
  const { title, detail } = copy[result.kind];
  const said = {
    id,
    tone: result.kind === 'capacity' || result.kind === 'throttled' ? 'caution' : 'danger',
    focusRef,
    title,
    detail,
  } as const;
  return look === 'note' ? <ResultNote {...said} /> : <Callout role="alert" {...said} />;
}
