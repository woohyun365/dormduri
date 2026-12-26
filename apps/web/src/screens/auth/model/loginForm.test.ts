import { describe, expect, it } from 'vitest';
import { loginCopy } from './loginCopy';
import { hasLoginFieldErrors, validateLoginForm } from './loginForm';

describe('validateLoginForm', () => {
  it('empty email/password error를 반환한다', () => {
    const errors = validateLoginForm({ email: '', password: '', rememberMe: false });

    expect(errors).toEqual({
      email: '이메일을 입력해 주세요.',
      password: '비밀번호를 입력해 주세요.',
    });
    expect(hasLoginFieldErrors(errors)).toBe(true);
  });

  it.each(['student', 'student@', '@kangwon.ac.kr', 'stu dent@kangwon.ac.kr'])(
    '메일 형식이 아닌 %s는 email error를 반환한다',
    (email) => {
      expect(validateLoginForm({ email, password: 'password123', rememberMe: false })).toEqual({
        email: loginCopy.emailFormat,
      });
    },
  );

  // The school domain is signup's and the code requests' rule; login checks what the API checks (emailSchema), so an
  // account that is not a school address, the operations check account, reaches the service.
  it('학교 domain이 아닌 이메일과 앞뒤 공백은 막지 않고 password required를 검증한다', () => {
    for (const email of ['checker+label@example.com', ' Student@kangwon.ac.kr ']) {
      expect(validateLoginForm({ email, password: 'password123', rememberMe: false })).toEqual({});
    }
    expect(
      validateLoginForm({
        email: 'student@kangwon.ac.kr',
        password: 'password123',
        rememberMe: true,
      }),
    ).toEqual({});
  });
});
