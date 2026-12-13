'use client';

import Link from 'next/link';
import { primaryButton } from '@/screens/ui/controls';
import { FormColumn } from '@/screens/ui/frame';
import { passwordResetCompleteCopy } from '../../model/passwordResetCopy';
import { useArrivalTitle } from '@/screens/ui/form/focus';

// Done: every session was ended, so the way on is the login. It replaces this page, so going back does not come back
// to the reset, and the login says the password changed (mapLoginRouteStatus).
export function PasswordResetCompleteStep({ arrived = false }: { arrived?: boolean }) {
  const copy = passwordResetCompleteCopy;
  const titleRef = useArrivalTitle(arrived);
  return (
    <FormColumn titleRef={titleRef} title={copy.title} description={copy.description}>
      <Link href="/login?reset=success" replace className={primaryButton}>
        {copy.login}
      </Link>
    </FormColumn>
  );
}
