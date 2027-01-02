'use client';

import { tallPrimaryButton } from '@/screens/ui/controls';
import { registrationCopy, resumeCopy as copy } from '../model/copy';
import { footQuiet } from './looks';
import { StepFoot, StepScreen } from './StepScreen';

// What a member who left the registration halfway comes back to: how far they were, and whether to go on from there. The
// answers stay either way.
export function ResumeStep({
  place,
  onResume,
  onRestart,
  onLeave,
}: {
  /** The question they were at. Null at a screen that is not a question. */
  place: { readonly at: number; readonly of: number } | null;
  onResume: () => void;
  onRestart: () => void;
  onLeave: () => void;
}) {
  return (
    <StepScreen
      title={copy.title}
      back={{ label: registrationCopy.leave, onClick: onLeave }}
      from={null}
    >
      {place ? (
        <p className="mt-1.5 text-body text-fg-quiet">{copy.place(place.at, place.of)}</p>
      ) : null}
      <StepFoot>
        <button type="button" onClick={onResume} className={tallPrimaryButton}>
          {copy.resume}
        </button>
        <button type="button" onClick={onRestart} className={footQuiet}>
          {copy.restart}
        </button>
      </StepFoot>
    </StepScreen>
  );
}
