'use client';

import Link from 'next/link';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { AUTH_ARRIVAL_PATH } from '../../model/arrival';
import { signupCompleteCopy } from '../../model/signupCopy';
import { AuthQuestion } from '../AuthQuestion';
import { SignupStepBar } from './SignupFrame';

export type SignupCompleteStepProps = { nickname: string; arrived?: boolean };

// Step 5: done, signed in already. The way on replaces this page, so going back does not come back to signup.
export function SignupCompleteStep({ nickname, arrived = false }: SignupCompleteStepProps) {
  const copy = signupCompleteCopy;
  const titleRef = useArrivalTitle(arrived);
  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.title}
      sub={copy.greeting(nickname)}
      from={arrived ? 'next' : null}
      step={<SignupStepBar step="COMPLETE" />}
      room="end"
    >
      <Link href={AUTH_ARRIVAL_PATH} replace className={tallPrimaryButton}>
        {copy.submit}
      </Link>
    </AuthQuestion>
  );
}
