import { AUTH_VERIFICATION_GRANT_TTL_SECONDS } from '@repo/account-contract';
import { describe, expect, it } from 'vitest';
import {
  initialPasswordResetFlowState,
  passwordResetFlowReducer,
  type PasswordResetFlowAction,
  type PasswordResetFlowState,
} from './passwordResetFlow';

const NOW = Date.parse('2027-01-14T15:30:00Z');
const EMAIL = 'student@kangwon.ac.kr';

function reduce(actions: readonly PasswordResetFlowAction[]): PasswordResetFlowState {
  return actions.reduce(passwordResetFlowReducer, initialPasswordResetFlowState);
}

describe('passwordResetFlowReducer', () => {
  it('starts on the email step, not restarted, with nothing typed and no move yet', () => {
    expect(initialPasswordResetFlowState).toEqual({
      step: { id: 'email', restarted: false },
      email: '',
      hasMoved: false,
    });
  });

  it('keeps the typed address on the email step without counting a move', () => {
    expect(reduce([{ type: 'EMAIL_CHANGED', email: EMAIL }])).toEqual({
      step: { id: 'email', restarted: false },
      email: EMAIL,
      hasMoved: false,
    });
  });

  it('goes to the password step with the verified address and the end of the code check', () => {
    expect(
      reduce([
        { type: 'EMAIL_CHANGED', email: 'typed@kangwon.ac.kr' },
        { type: 'EMAIL_VERIFIED', email: EMAIL, now: NOW },
      ]),
    ).toEqual({
      step: {
        id: 'password',
        email: EMAIL,
        verifiedUntil: NOW + AUTH_VERIFICATION_GRANT_TTL_SECONDS * 1000,
      },
      email: EMAIL,
      hasMoved: true,
    });
  });

  it('goes back to the email step marked restarted and keeps the address when the check no longer counts', () => {
    expect(
      reduce([{ type: 'EMAIL_VERIFIED', email: EMAIL, now: NOW }, { type: 'RESTARTED' }]),
    ).toEqual({ step: { id: 'email', restarted: true }, email: EMAIL, hasMoved: true });
  });

  it('clears the restarted mark once the address is typed again', () => {
    const typed = reduce([
      { type: 'EMAIL_VERIFIED', email: EMAIL, now: NOW },
      { type: 'RESTARTED' },
      { type: 'EMAIL_CHANGED', email: 'other@kangwon.ac.kr' },
    ]);

    expect(typed.step).toEqual({ id: 'email', restarted: false });
    expect(typed.hasMoved).toBe(true);
  });

  it('ends on the complete step after the password is saved', () => {
    expect(
      reduce([{ type: 'EMAIL_VERIFIED', email: EMAIL, now: NOW }, { type: 'COMPLETED' }]),
    ).toEqual({ step: { id: 'complete' }, email: EMAIL, hasMoved: true });
  });
});
