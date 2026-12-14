'use client';

import type { MouseEventHandler, ReactNode } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import { signupFlowCopy } from '../../model/signupCopy';
import { SIGNUP_STEPS, signupStepNumber, type SignupStepId } from '../../model/signupSteps';
import { AuthSplitFrame } from '../AuthSplitFrame';
import { StepBar } from '../StepBar';
import { textLink } from '../textLink';

const stepLabels = SIGNUP_STEPS.map((step) => step.label);

// What every signup step stands in: frame H with the independent-service notice, its legal links in a new tab as
// following one here would throw away what was typed. It stays mounted from step to step, so only the column changes.
export function SignupFrame({
  onHomeClick,
  palette,
  children,
}: {
  /** Asks before leaving when something was typed. */
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
  palette?: AuthPalette;
  /** The step's column, and the question on leaving over it. */
  children: ReactNode;
}) {
  return (
    <AuthSplitFrame notice noticeLinksInNewTab onHomeClick={onHomeClick} palette={palette}>
      {children}
    </AuthSplitFrame>
  );
}

export function SignupStepBar({ step }: { step: SignupStepId }) {
  return <StepBar index={signupStepNumber(step)} labels={stepLabels} name={signupFlowCopy.steps} />;
}

export function PreviousStep({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${textLink} self-center disabled:cursor-not-allowed disabled:text-fg-muted`}
    >
      {signupFlowCopy.previous}
    </button>
  );
}
