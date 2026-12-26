import { describe, expect, it } from 'vitest';
import {
  isSignupAdmitted,
  parseSignupAllowlist,
  parseSignupMode,
} from './auth-signup-allowlist.policy.js';

describe('beta signup allowlist policy', () => {
  it('reads the allowlist as a JSON array of addresses and normalizes each one', () => {
    expect(parseSignupAllowlist('[]').size).toBe(0);
    expect([
      ...parseSignupAllowlist('[" Invited@Kangwon.ac.kr ", "second@kangwon.ac.kr"]'),
    ]).toEqual(['invited@kangwon.ac.kr', 'second@kangwon.ac.kr']);
  });

  it.each([
    ['not JSON', 'invited@kangwon.ac.kr'],
    ['not an array', '{"invited@kangwon.ac.kr": true}'],
    ['a non-string entry', '["invited@kangwon.ac.kr", 3]'],
    ['a blank entry', '["invited@kangwon.ac.kr", "  "]'],
    ['an address outside the school domain', '["outside@example.org"]'],
  ])('rejects an allowlist with %s without echoing its value', (_label, raw) => {
    expect(() => parseSignupAllowlist(raw)).toThrowError(/^AUTH_SIGNUP_ALLOWLIST /);
    expect(() => parseSignupAllowlist(raw)).not.toThrowError(/kangwon|example/);
  });

  it('reads the signup mode as open or allowlist only', () => {
    expect(parseSignupMode('open')).toBe('open');
    expect(parseSignupMode(' allowlist ')).toBe('allowlist');
    expect(() => parseSignupMode('closed')).toThrowError(/^AUTH_SIGNUP_MODE /);
  });

  it('admits every school address when open and only listed addresses when allowlist', () => {
    const signupAllowlist = parseSignupAllowlist('["invited@kangwon.ac.kr"]');

    expect(isSignupAdmitted({ signupMode: 'open', signupAllowlist }, 'other@kangwon.ac.kr')).toBe(
      true,
    );
    expect(
      isSignupAdmitted({ signupMode: 'allowlist', signupAllowlist }, 'invited@kangwon.ac.kr'),
    ).toBe(true);
    expect(
      isSignupAdmitted({ signupMode: 'allowlist', signupAllowlist }, 'other@kangwon.ac.kr'),
    ).toBe(false);
    expect(
      isSignupAdmitted(
        { signupMode: 'allowlist', signupAllowlist: parseSignupAllowlist('[]') },
        'invited@kangwon.ac.kr',
      ),
    ).toBe(false);
  });
});
