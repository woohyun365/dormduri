'use client';

import { DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH } from '@repo/account-contract';
import { useId, useRef } from 'react';
import { primaryButton, secondaryButton } from '@/screens/ui/controls';
import { Callout, FormField, PasswordRules } from '@/screens/ui/form';
import { FormColumn, formStack } from '@/screens/ui/frame';
import { passwordRuleStates } from '@/screens/ui/model/passwordRules';
import type { FocusRequest } from '../../model/focusRequest';
import { signupCredentialsCopy, signupEmailCopy } from '../../model/signupCopy';
import type { SignupNicknameValidationState } from '../../model/signupNicknameValidation';
import { AuthValue } from '../AuthValue';
import { useArrivalTitle, useFocusRequest } from '../focus';
import { PreviousStep, SignupStepBar } from './SignupFrame';

export type SignupCredentialsField = 'nickname' | 'password' | 'passwordConfirm';
export type SignupCredentialsValues = Readonly<Record<SignupCredentialsField, string>>;

export type SignupCredentialsStepProps = {
  email: string;
  values: SignupCredentialsValues;
  nickname: SignupNicknameValidationState;
  errors: Partial<Record<SignupCredentialsField, string>>;
  focus: FocusRequest<SignupCredentialsField> | null;
  onChange: (field: SignupCredentialsField, value: string) => void;
  onNicknameCheck: () => void;
  onNext: () => void;
  onBack: () => void;
  arrived?: boolean;
};

// Step 3: the nickname, checked before going on, and the password. The button is never off (Owner 2026-12-09):
// pressed before the nickname check, the reason shows under the nickname with the focus there.
export function SignupCredentialsStep({
  email,
  values,
  nickname,
  errors,
  focus,
  onChange,
  onNicknameCheck,
  onNext,
  onBack,
  arrived = false,
}: SignupCredentialsStepProps) {
  const copy = signupCredentialsCopy;
  const titleRef = useArrivalTitle(arrived);
  const nicknameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const passwordConfirmRef = useRef<HTMLInputElement>(null);
  useFocusRequest(focus, {
    nickname: nicknameRef,
    password: passwordRef,
    passwordConfirm: passwordConfirmRef,
  });
  const rulesId = useId();
  const checking = nickname.status === 'checking';
  const available = nickname.status === 'available';
  const checkHolds = checking || available;

  return (
    <FormColumn
      titleRef={titleRef}
      title={copy.title}
      description={copy.description}
      step={<SignupStepBar step="ACCOUNT_CREDENTIALS" />}
      secondary={<PreviousStep onClick={onBack} />}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onNext();
        }}
        className={formStack}
      >
        <AuthValue
          label={signupEmailCopy.verifiedEmail}
          value={email}
          badge={signupEmailCopy.verifiedBadge}
        />
        <FormField
          label={copy.nicknameLabel}
          name="nickname"
          autoComplete="nickname"
          placeholder={copy.nicknamePlaceholder}
          maxLength={DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH}
          value={values.nickname}
          onChange={(value) => onChange('nickname', value)}
          // Enter in this field checks the nickname, the step's first action, instead of going on. A Korean
          // syllable still being composed keeps its own Enter.
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!checkHolds) onNicknameCheck();
          }}
          error={errors.nickname}
          done={available ? copy.nicknameAvailable : undefined}
          hint={copy.nicknameHint}
          inputRef={nicknameRef}
          trailing={
            <button
              type="button"
              onClick={checkHolds ? undefined : onNicknameCheck}
              aria-disabled={checkHolds ? 'true' : undefined}
              className={secondaryButton}
            >
              {available ? copy.nicknameChecked : copy.nicknameCheck}
            </button>
          }
        />
        {nickname.status === 'unavailable' ? (
          <Callout
            tone="caution"
            role="alert"
            title={copy.nicknameUnavailable}
            detail={nickname.message}
          />
        ) : null}
        <p role="status" className="sr-only">
          {checking ? copy.nicknameChecking : available ? copy.nicknameAvailable : ''}
        </p>
        <FormField
          label={copy.passwordLabel}
          type="password"
          name="password"
          autoComplete="new-password"
          placeholder={copy.passwordPlaceholder}
          value={values.password}
          onChange={(value) => onChange('password', value)}
          error={errors.password}
          describedBy={rulesId}
          inputRef={passwordRef}
        />
        <FormField
          label={copy.confirmLabel}
          type="password"
          name="passwordConfirm"
          autoComplete="new-password"
          placeholder={copy.confirmPlaceholder}
          value={values.passwordConfirm}
          onChange={(value) => onChange('passwordConfirm', value)}
          error={errors.passwordConfirm}
          inputRef={passwordConfirmRef}
        />
        <PasswordRules
          id={rulesId}
          states={passwordRuleStates({
            password: values.password,
            email,
            confirmPassword: values.passwordConfirm,
          })}
        />
        <button type="submit" className={primaryButton}>
          {copy.submit}
        </button>
      </form>
    </FormColumn>
  );
}
