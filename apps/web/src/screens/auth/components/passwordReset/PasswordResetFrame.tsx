'use client';

import type { ReactNode } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import { PASSWORD_RESET_STEPS, passwordResetEmailCopy } from '../../model/passwordResetCopy';
import { AuthSplitFrame } from '../AuthSplitFrame';
import { StepBar } from '../StepBar';

// What every question of the password reset stands in: frame H, with the picture over the last screen on a phone. It
// stays mounted from question to question, so only the column changes.
export function PasswordResetFrame({
  complete = false,
  palette,
  children,
}: {
  /** The last screen. */
  complete?: boolean;
  palette?: AuthPalette;
  children: ReactNode;
}) {
  return (
    <AuthSplitFrame picture={complete} finished={complete} palette={palette}>
      {children}
    </AuthSplitFrame>
  );
}

export function PasswordResetStepBar({ index }: { index: number }) {
  return (
    <StepBar index={index} labels={PASSWORD_RESET_STEPS} name={passwordResetEmailCopy.steps} />
  );
}
