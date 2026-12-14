import { describe, expect, it } from 'vitest';
import { getNextSignupStep, getPreviousSignupStep, signupStepNumber } from './signupSteps';

describe('signup steps', () => {
  it('counts the steps from one', () => {
    expect(signupStepNumber('EMAIL_VERIFICATION')).toBe(1);
    expect(signupStepNumber('LEGAL_CONSENT')).toBe(2);
    expect(signupStepNumber('COMPLETE')).toBe(5);
  });

  it('stays on the first and the last step', () => {
    expect(getNextSignupStep('EMAIL_VERIFICATION')).toBe('LEGAL_CONSENT');
    expect(getNextSignupStep('COMPLETE')).toBe('COMPLETE');
    expect(getPreviousSignupStep('COMPLETE')).toBe('ACADEMIC_IDENTITY');
    expect(getPreviousSignupStep('EMAIL_VERIFICATION')).toBe('EMAIL_VERIFICATION');
  });
});
