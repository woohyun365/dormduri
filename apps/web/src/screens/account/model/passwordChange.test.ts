import { describe, expect, it } from 'vitest';
import { AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE } from '@repo/account-contract';
import { mapPasswordChangeRefusal, maskAccountEmail } from './passwordChange';

describe('maskAccountEmail', () => {
  it.each([
    ['student@kangwon.ac.kr', 'st****@kangwon.ac.kr'],
    ['abcd@kangwon.ac.kr', 'ab****@kangwon.ac.kr'],
    ['abc@kangwon.ac.kr', 'a****@kangwon.ac.kr'],
    ['a@kangwon.ac.kr', 'a****@kangwon.ac.kr'],
    ['', '****'],
    ['no-at-sign', '****'],
    ['@kangwon.ac.kr', '****'],
  ])('shows %s as %s, never the whole name before @', (email, shown) => {
    expect(maskAccountEmail(email)).toBe(shown);
  });
});

describe('mapPasswordChangeRefusal for the email-code change', () => {
  it('starts again at the code when the proof is gone', () => {
    expect(
      mapPasswordChangeRefusal({ status: 200, code: AUTH_CHANGE_PASSWORD_RESTART_REQUIRED_CODE }),
    ).toEqual({ kind: 'restart' });
  });
});
