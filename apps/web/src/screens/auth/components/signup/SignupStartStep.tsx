'use client';

import Link from 'next/link';
import { inlineLink } from '@/screens/ui/controls';
import { signupStartCopy, type SignupWay } from '../../model/bothEmailsCopy';
import { flowMoveCopy } from '../../model/frameCopy';
import { signupEmailCopy } from '../../model/signupCopy';
import { ChoiceStep, type SignupChoiceStepProps } from './SignupChoiceStep';

// The first question: a school address, or the signup code of someone who has none yet. The arrow leaves for the login.
export function SignupStartStep(props: Omit<SignupChoiceStepProps<SignupWay>, 'onBack'>) {
  const { before, login } = signupEmailCopy.existingAccount;
  return (
    <ChoiceStep
      {...props}
      title={signupStartCopy.title}
      options={signupStartCopy.options}
      step="EMAIL_VERIFICATION"
      back={{ label: flowMoveCopy.toLogin, href: '/login' }}
      under={
        <>
          {before}
          <Link href="/login" className={inlineLink}>
            {login}
          </Link>
        </>
      }
    />
  );
}
