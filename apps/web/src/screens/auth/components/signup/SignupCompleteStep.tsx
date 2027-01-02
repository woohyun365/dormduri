'use client';

import Link from 'next/link';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { AUTH_ARRIVAL_PATH } from '../../model/arrival';
import { schoolEmailDue } from '../../model/bothEmailsCopy';
import { signupCompleteCopy } from '../../model/signupCopy';
import { AuthQuestion } from '../AuthQuestion';
import { SignupStepBar } from './SignupFrame';

export type SignupCompleteStepProps = {
  nickname: string;
  /** The last day to confirm the school address ('2027-03-30'), for a member who came by a signup code. */
  confirmBy?: string;
  arrived?: boolean;
};

// Step 5: done, signed in already. The way on replaces this page, so going back does not come back to signup.
export function SignupCompleteStep({
  nickname,
  confirmBy,
  arrived = false,
}: SignupCompleteStepProps) {
  const copy = signupCompleteCopy;
  const titleRef = useArrivalTitle(arrived);
  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.title}
      sub={
        confirmBy ? (
          <>
            <p>{copy.greeting(nickname)}</p>
            <p className="mt-2 text-body-sm font-semibold text-fg-neutral">
              {schoolEmailDue(confirmBy)}
            </p>
          </>
        ) : (
          copy.greeting(nickname)
        )
      }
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
