'use client';

import Link from 'next/link';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { passwordResetCompleteCopy } from '../../model/passwordResetCopy';
import { AuthQuestion } from '../AuthQuestion';

// Done: every session was ended, so the way on is the login. It replaces this page, so going back does not come back
// to the reset. The controller says over the login that the password changed (`onLogin`), and the login keeps what to do with
// it (mapLoginRouteStatus).
export function PasswordResetCompleteStep({
  arrived = false,
  onLogin,
}: {
  arrived?: boolean;
  onLogin?: () => void;
}) {
  const copy = passwordResetCompleteCopy;
  const titleRef = useArrivalTitle(arrived);
  return (
    <AuthQuestion titleRef={titleRef} title={copy.title} from={arrived ? 'next' : null} room="end">
      <Link href="/login?reset=success" replace onClick={onLogin} className={tallPrimaryButton}>
        {copy.login}
      </Link>
    </AuthQuestion>
  );
}
