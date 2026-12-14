'use client';

import { useCallback, useReducer } from 'react';
import {
  initialPasswordResetFlowState,
  passwordResetFlowReducer,
} from '@/screens/auth/password-reset';

/**
 * Runs the password reset steps (`@/screens/auth` `passwordResetFlowReducer`) for the page: the reducer owns the steps
 * and their order, this hook gives it the clock when the address is verified.
 */
export function usePasswordResetFlow() {
  const [state, dispatch] = useReducer(passwordResetFlowReducer, initialPasswordResetFlowState);

  return {
    step: state.step,
    email: state.email,
    hasMoved: state.hasMoved,
    changeEmail: useCallback((email: string) => dispatch({ type: 'EMAIL_CHANGED', email }), []),
    verifyEmail: useCallback(
      (email: string) => dispatch({ type: 'EMAIL_VERIFIED', email, now: Date.now() }),
      [],
    ),
    /** The code check no longer counts: the address has to be verified again. */
    restart: useCallback(() => dispatch({ type: 'RESTARTED' }), []),
    complete: useCallback(() => dispatch({ type: 'COMPLETED' }), []),
  };
}

export type PasswordResetFlow = ReturnType<typeof usePasswordResetFlow>;
