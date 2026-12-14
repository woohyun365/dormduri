import { AUTH_VERIFICATION_GRANT_TTL_SECONDS } from '@repo/account-contract';

/**
 * Where the password reset stands. The address is kept from step to step; the code and the new password live in their
 * own step and go with it. The proof of the code check is an HttpOnly cookie the page never sees, so the flow keeps
 * only when it ends. The controller hook (src/auth/flows/password-reset) runs this reducer and gives it the clock.
 */
export type PasswordResetStep =
  | { readonly id: 'email'; readonly restarted: boolean }
  | { readonly id: 'password'; readonly email: string; readonly verifiedUntil: number }
  | { readonly id: 'complete' };

export interface PasswordResetFlowState {
  readonly step: PasswordResetStep;
  readonly email: string;
  /** A step was left at least once, so the shown step is one the member arrived at and its title takes the focus. */
  readonly hasMoved: boolean;
}

export type PasswordResetFlowAction =
  | { readonly type: 'EMAIL_CHANGED'; readonly email: string }
  | { readonly type: 'EMAIL_VERIFIED'; readonly email: string; readonly now: number }
  /** The code check no longer counts: the address has to be verified again. */
  | { readonly type: 'RESTARTED' }
  | { readonly type: 'COMPLETED' };

export const initialPasswordResetFlowState: PasswordResetFlowState = {
  step: { id: 'email', restarted: false },
  email: '',
  hasMoved: false,
};

export function passwordResetFlowReducer(
  state: PasswordResetFlowState,
  action: PasswordResetFlowAction,
): PasswordResetFlowState {
  switch (action.type) {
    case 'EMAIL_CHANGED':
      return { ...state, email: action.email, step: { id: 'email', restarted: false } };
    case 'EMAIL_VERIFIED':
      return {
        email: action.email,
        hasMoved: true,
        step: {
          id: 'password',
          email: action.email,
          verifiedUntil: action.now + AUTH_VERIFICATION_GRANT_TTL_SECONDS * 1000,
        },
      };
    case 'RESTARTED':
      return { ...state, hasMoved: true, step: { id: 'email', restarted: true } };
    case 'COMPLETED':
      return { ...state, hasMoved: true, step: { id: 'complete' } };
  }
}
