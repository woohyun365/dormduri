'use client';

import { DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH } from '@repo/account-contract';
import { useRef } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { Callout, FormField } from '@/screens/ui/form';
import { useArrivalTitle, useFocusRequest } from '@/screens/ui/form/focus';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { QuestionSide } from '../../model/question';
import { flowMoveCopy } from '../../model/frameCopy';
import { signupCredentialsCopy, signupFlowCopy } from '../../model/signupCopy';
import type { SignupNicknameValidationState } from '../../model/signupNicknameValidation';
import { AuthQuestion, questionAction, questionStack } from '../AuthQuestion';
import { SignupStepBar } from './SignupFrame';

export type SignupNicknameStepProps = {
  nickname: string;
  check: SignupNicknameValidationState;
  focus: FocusRequest<'nickname'> | null;
  onChange: (nickname: string) => void;
  /** Checks the nickname and goes on when it is free. */
  onNext: () => void;
  onBack: () => void;
  from?: QuestionSide;
};

// Step 3, the nickname. '다음' (and Enter) checks that it is free and goes on with that answer only, so there is no button
// for the check alone (Owner 2026-12-28); the button rests while the check runs.
export function SignupNicknameStep({
  nickname,
  check,
  focus,
  onChange,
  onNext,
  onBack,
  from = null,
}: SignupNicknameStepProps) {
  const copy = signupCredentialsCopy;
  const nicknameRef = useRef<HTMLInputElement>(null);
  const titleRef = useArrivalTitle(from !== null, nicknameRef);
  useFocusRequest(focus, { nickname: nicknameRef });
  const checking = check.status === 'checking';

  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.nicknameTitle}
      from={from}
      step={<SignupStepBar step="ACCOUNT_CREDENTIALS" />}
      back={{ label: flowMoveCopy.previous, onClick: onBack }}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!checking) onNext();
        }}
        aria-busy={checking ? 'true' : undefined}
        className={questionStack}
      >
        <FormField
          look="line"
          labelHidden
          label={copy.nicknameLabel}
          name="nickname"
          autoComplete="nickname"
          placeholder={copy.nicknamePlaceholder}
          maxLength={DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH}
          value={nickname}
          onChange={onChange}
          // The Enter that ends a Korean syllable still being composed is the syllable's.
          onKeyDown={(event) => {
            if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault();
          }}
          error={check.status === 'rejected' ? check.message : undefined}
          hint={
            <>
              {copy.nicknameHint}
              <span className="sr-only"> {copy.nicknameRule}</span>
            </>
          }
          inputRef={nicknameRef}
        />
        <div {...questionAction}>
          {check.status === 'unavailable' ? (
            <Callout
              tone="caution"
              role="alert"
              title={copy.nicknameUnavailable}
              detail={check.message}
            />
          ) : null}
          <button
            type="submit"
            aria-disabled={checking ? 'true' : undefined}
            className={tallPrimaryButton}
          >
            {signupFlowCopy.next}
          </button>
        </div>
        <p role="status" className="sr-only">
          {checking ? copy.nicknameChecking : ''}
        </p>
      </form>
    </AuthQuestion>
  );
}
