'use client';

import { dangerButton, secondaryButton } from '@/screens/ui/controls';
import { signupExitCopy } from '../../model/signupCopy';
import { AuthQuestionDialog } from '../AuthDialog';

// The question on leaving signup with something typed (the logo, going back). Staying is the first answer, so it has
// the focus, and Esc answers the same.
export function SignupExitDialog({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const copy = signupExitCopy;
  return (
    <AuthQuestionDialog
      title={copy.title}
      description={copy.description}
      onDismiss={onStay}
      actions={
        <>
          <button type="button" onClick={onStay} className={`${secondaryButton} md:flex-1`}>
            {copy.stay}
          </button>
          <button type="button" onClick={onLeave} className={`${dangerButton} md:flex-1`}>
            {copy.leave}
          </button>
        </>
      }
    />
  );
}
