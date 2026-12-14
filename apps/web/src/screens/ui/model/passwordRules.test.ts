import { describe, expect, it } from 'vitest';
import { passwordRuleStates } from './passwordRules';

const email = 'student@kangwon.ac.kr';

describe('passwordRuleStates', () => {
  it('checks nothing before a password is entered', () => {
    expect(passwordRuleStates({ password: '', email, confirmPassword: '' })).toEqual({
      length: 'unchecked',
      characters: 'unchecked',
      noSpace: 'unchecked',
      notEmail: 'unchecked',
      confirmMatch: 'unchecked',
    });
  });

  // Decision kept from the old PasswordRequirementList test: there is no required mix of character kinds
  // (docs/policies/authentication.md AU-R139 필수 조합 "두지 않음", AU-R140·R141).
  it('passes ten allowed characters of one kind', () => {
    expect(passwordRuleStates({ password: 'abcdefghijk', email })).toEqual({
      length: 'met',
      characters: 'met',
      noSpace: 'met',
      notEmail: 'met',
    });
  });

  it('fails a short password, a non-ASCII character, a space and the email identity', () => {
    expect(passwordRuleStates({ password: 'short', email }).length).toBe('unmet');
    expect(passwordRuleStates({ password: 'Password한글2026', email }).characters).toBe('unmet');
    const spaced = passwordRuleStates({ password: 'Password 2026', email });
    expect(spaced.noSpace).toBe('unmet');
    expect(spaced.characters).toBe('unchecked');
    expect(passwordRuleStates({ password: 'Student', email }).notEmail).toBe('unmet');
    expect(passwordRuleStates({ password: email, email }).notEmail).toBe('unmet');
  });

  it('matches the confirmation exactly', () => {
    const password = 'SafePassword123';
    expect(
      passwordRuleStates({ password, email, confirmPassword: 'SafePassword12' }).confirmMatch,
    ).toBe('unmet');
    expect(passwordRuleStates({ password, email, confirmPassword: password }).confirmMatch).toBe(
      'met',
    );
  });
});
