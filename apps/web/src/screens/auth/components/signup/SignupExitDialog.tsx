'use client';

import { signupExitCopy } from '../../model/signupCopy';
import { QuestionDialog } from '@/screens/ui/overlay';

// The question on leaving signup with something typed (the logo, going back). Staying is the first answer, so it has
// the focus, and Esc answers the same.
export function SignupExitDialog({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const copy = signupExitCopy;
  return (
    <QuestionDialog
      title={copy.title}
      description={copy.description}
      cancel={copy.stay}
      confirm={copy.leave}
      danger
      onCancel={onStay}
      onConfirm={onLeave}
    />
  );
}
