'use client';

import Link from 'next/link';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { passwordResetCompleteCopy } from '../../model/passwordResetCopy';
import { AuthQuestion } from '../AuthQuestion';

// Done: every session was ended, so the way on is the login. It replaces this page, so going back does not come back
// to the reset, and the login says the password changed (mapLoginRouteStatus).
export function PasswordResetCompleteStep({ arrived = false }: { arrived?: boolean }) {
  const copy = passwordResetCompleteCopy;
  const titleRef = useArrivalTitle(arrived);
  return (
    <AuthQuestion titleRef={titleRef} title={copy.title} from={arrived ? 'next' : null} room="end">
      <Link href="/login?reset=success" replace className={tallPrimaryButton}>
        {copy.login}
      </Link>
    </AuthQuestion>
  );
}
