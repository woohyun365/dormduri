'use client';

import type { MouseEventHandler, ReactNode } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import { signupFlowCopy } from '../../model/signupCopy';
import {
  BOTH_EMAILS_STEPS,
  SIGNUP_STEPS,
  signupStepNumber,
  type BothEmailsStepId,
  type SignupStepId,
} from '../../model/signupSteps';
import { AuthSplitFrame } from '../AuthSplitFrame';
import { useBothEmails } from '../bothEmails';
import { StepBar } from '../StepBar';

const stepLabels = SIGNUP_STEPS.map((step) => step.label);
const bothEmailsLabels = BOTH_EMAILS_STEPS.map((step) => step.label);

// What every signup question stands in: frame H, its legal links in a new tab as following one here would throw away what
// was typed, and the picture over the last screen on a phone. It stays mounted from question to question, so only the
// column changes.
export function SignupFrame({
  complete = false,
  step,
  onHomeClick,
  palette,
  bothEmails,
  children,
}: {
  /** The last screen. */
  complete?: boolean;
  /** The flow's step: a new one moves the picture again. */
  step?: string;
  /** Asks before leaving when something was typed. */
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
  palette?: AuthPalette;
  /** The signup that asks for two addresses, or a code in place of the school's. */
  bothEmails?: boolean;
  /** The question, and the one on leaving over it. */
  children: ReactNode;
}) {
  return (
    <AuthSplitFrame
      picture={complete}
      finished={complete}
      step={step}
      noticeLinksInNewTab
      onHomeClick={onHomeClick}
      palette={palette}
      bothEmails={bothEmails}
    >
      {children}
    </AuthSplitFrame>
  );
}

export function SignupStepBar({ step }: { step: SignupStepId | BothEmailsStepId }) {
  const bothEmails = useBothEmails();
  if (bothEmails || step === 'LOGIN_EMAIL') {
    const at = BOTH_EMAILS_STEPS.findIndex(({ id }) => id === step);
    return (
      <StepBar
        // The last screen is past every step.
        index={at < 0 ? BOTH_EMAILS_STEPS.length + 1 : at + 1}
        labels={bothEmailsLabels}
        name={signupFlowCopy.steps}
      />
    );
  }
  return <StepBar index={signupStepNumber(step)} labels={stepLabels} name={signupFlowCopy.steps} />;
}
