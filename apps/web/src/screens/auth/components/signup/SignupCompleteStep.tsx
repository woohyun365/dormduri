'use client';

import Link from 'next/link';
import { primaryButton } from '@/screens/ui/controls';
import { FormColumn } from '@/screens/ui/frame';
import { AUTH_ARRIVAL_PATH } from '../../model/arrival';
import { signupCompleteCopy } from '../../model/signupCopy';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { SignupStepBar } from './SignupFrame';

export type SignupCompleteStepProps = { nickname: string; arrived?: boolean };

// Step 5: done, signed in already. The way on replaces this page, so going back does not come back to signup.
export function SignupCompleteStep({ nickname, arrived = false }: SignupCompleteStepProps) {
  const copy = signupCompleteCopy;
  const titleRef = useArrivalTitle(arrived);
  return (
    <FormColumn
      titleRef={titleRef}
      title={copy.title}
      description={copy.greeting(nickname)}
      step={<SignupStepBar step="COMPLETE" />}
    >
      <section className="flex flex-col gap-3">
        <h2 className="text-body font-medium">{copy.nextTitle}</h2>
        <ol className="flex flex-col gap-3">
          {copy.next.map((item, at) => (
            <li
              key={item.title}
              className="flex items-start gap-3 rounded-control border border-stroke-subtle bg-layer-default p-4"
            >
              <span
                aria-hidden="true"
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-weak text-label font-medium text-fg-brand"
              >
                {at + 1}
              </span>
              <div className="flex flex-col gap-1 text-body-sm">
                <p className="font-medium">{item.title}</p>
                <p className="text-fg-muted">{item.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <Link href={AUTH_ARRIVAL_PATH} replace className={primaryButton}>
        {copy.submit}
      </Link>
    </FormColumn>
  );
}
