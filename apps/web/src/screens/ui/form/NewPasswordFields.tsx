'use client';

import { useId, type Ref } from 'react';
import { FormField, type FieldLook } from './FormField';
import { PasswordRules } from './PasswordRules';
import { passwordRuleStates } from '@/screens/ui/model/passwordRules';

export type NewPasswordField = 'password' | 'passwordConfirm';

// A new password typed twice with its rules under it (signup, password reset, the account's password change). The rules describe the first field, so
// a screen reader hears them there; paste and a password manager's suggestion are taken.
export function NewPasswordFields({
  copy,
  email,
  values,
  errors,
  disabled = false,
  onChange,
  passwordRef,
  passwordConfirmRef,
  look,
  labelsHidden = false,
}: {
  copy: Readonly<
    Record<'label' | 'placeholder' | 'confirmLabel' | 'confirmPlaceholder', string>
  > & {
    readonly hint?: string;
  };
  /** The account's address, which the password may not repeat. */
  email: string;
  values: Readonly<Record<NewPasswordField, string>>;
  errors: Partial<Record<NewPasswordField, string>>;
  disabled?: boolean;
  onChange: (field: NewPasswordField, value: string) => void;
  passwordRef: Ref<HTMLInputElement>;
  passwordConfirmRef: Ref<HTMLInputElement>;
  look?: FieldLook;
  /** The page's title and the placeholders name the fields to the eye. */
  labelsHidden?: boolean;
}) {
  const rulesId = useId();
  return (
    <>
      <FormField
        label={copy.label}
        hint={copy.hint}
        type="password"
        name="password"
        autoComplete="new-password"
        placeholder={copy.placeholder}
        value={values.password}
        onChange={(value) => onChange('password', value)}
        error={errors.password}
        describedBy={rulesId}
        disabled={disabled}
        inputRef={passwordRef}
        look={look}
        labelHidden={labelsHidden}
      />
      <div className={look === 'line' ? 'flex flex-col gap-4' : 'contents'}>
        <FormField
          label={copy.confirmLabel}
          type="password"
          name="passwordConfirm"
          autoComplete="new-password"
          placeholder={copy.confirmPlaceholder}
          value={values.passwordConfirm}
          onChange={(value) => onChange('passwordConfirm', value)}
          error={errors.passwordConfirm}
          disabled={disabled}
          inputRef={passwordConfirmRef}
          look={look}
          labelHidden={labelsHidden}
        />
        <PasswordRules
          id={rulesId}
          states={passwordRuleStates({
            password: values.password,
            email,
            confirmPassword: values.passwordConfirm,
          })}
        />
      </div>
    </>
  );
}
