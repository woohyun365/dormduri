import {
  BACKOFFICE_PASSWORD_MAX_LENGTH,
  BACKOFFICE_PASSWORD_MIN_LENGTH,
} from '@repo/shared/backoffice';
import { TextField } from '@/ui/fields';

/** A new password typed twice (registration, my own change and a reset code), with the shared length rule. */
export function NewPasswordFields({
  idPrefix,
  label,
}: {
  readonly idPrefix: string;
  readonly label: string;
}) {
  const field = {
    type: 'password',
    autoComplete: 'new-password',
    minLength: BACKOFFICE_PASSWORD_MIN_LENGTH,
    maxLength: BACKOFFICE_PASSWORD_MAX_LENGTH,
    required: true,
  } as const;
  return (
    <>
      <TextField
        {...field}
        id={`${idPrefix}-password`}
        name="password"
        label={label}
        hint={`${BACKOFFICE_PASSWORD_MIN_LENGTH}자 이상 ${BACKOFFICE_PASSWORD_MAX_LENGTH}자 이하입니다.`}
      />
      <TextField
        {...field}
        id={`${idPrefix}-password-confirm`}
        name="passwordConfirm"
        label={`${label} 확인`}
      />
    </>
  );
}

export const PASSWORD_MISMATCH = '두 비밀번호가 같지 않습니다.';

/** The password both fields hold, or null when they differ. */
export function typedPassword(form: FormData): string | null {
  const password = String(form.get('password') ?? '');
  return password === String(form.get('passwordConfirm') ?? '') ? password : null;
}
