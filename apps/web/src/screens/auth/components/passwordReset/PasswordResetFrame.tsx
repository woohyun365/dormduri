'use client';

import type { ReactNode } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import { PASSWORD_RESET_STEPS, passwordResetEmailCopy } from '../../model/passwordResetCopy';
import { AuthSplitFrame } from '../AuthSplitFrame';
import { StepBar } from '../StepBar';

// What every step of the password reset stands in: frame H without the independent-service notice, which the login
// and signup screens carry. It stays mounted from step to step, so only the column changes.
export function PasswordResetFrame({
  palette,
  children,
}: {
  palette?: AuthPalette;
  children: ReactNode;
}) {
  return <AuthSplitFrame palette={palette}>{children}</AuthSplitFrame>;
}

export function PasswordResetStepBar({ index }: { index: number }) {
  return (
    <StepBar index={index} labels={PASSWORD_RESET_STEPS} name={passwordResetEmailCopy.steps} />
  );
}
