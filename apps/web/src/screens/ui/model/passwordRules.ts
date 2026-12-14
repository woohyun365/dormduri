import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PRINTABLE_ASCII_REGEX,
  passwordMatchesEmailIdentity,
} from '@repo/account-contract';

// Where a new password stands against each rule of the policy (docs/policies/authentication.md AU-R136~R144):
// unchecked until there is something to check, then met or unmet. There is no required mix of character kinds
// (AU-R139): any allowed characters of the right length pass.
export type PasswordRule = 'length' | 'characters' | 'noSpace' | 'notEmail' | 'confirmMatch';
export type PasswordRuleState = 'unchecked' | 'met' | 'unmet';
export type PasswordRuleStates = Record<Exclude<PasswordRule, 'confirmMatch'>, PasswordRuleState> &
  Partial<Record<'confirmMatch', PasswordRuleState>>;

const whitespace = /\p{White_Space}/u;

function state(ready: boolean, met: boolean): PasswordRuleState {
  if (!ready) return 'unchecked';
  return met ? 'met' : 'unmet';
}

export function passwordRuleStates({
  password,
  email,
  confirmPassword,
}: {
  password: string;
  email: string;
  /** Leave out when the screen has no confirmation field. */
  confirmPassword?: string;
}): PasswordRuleStates {
  const entered = password.length > 0;
  const hasSpace = whitespace.test(password);
  const states: PasswordRuleStates = {
    length: state(
      entered,
      password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH,
    ),
    // A space is its own rule, so the character rule waits until there is none.
    characters: state(entered && !hasSpace, PASSWORD_PRINTABLE_ASCII_REGEX.test(password)),
    noSpace: state(entered, !hasSpace),
    notEmail: state(entered, !passwordMatchesEmailIdentity(password, email)),
  };
  if (confirmPassword !== undefined) {
    states.confirmMatch = state(
      confirmPassword.length > 0,
      entered && password === confirmPassword,
    );
  }
  return states;
}
