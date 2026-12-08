import { NextResponse } from 'next/server';
import { describe, expect, it } from 'vitest';
import { clearAuthCookie, setAuthTransportCookies } from '@/app/api/_bff/auth';

const ACCESS_TOKEN = `v1.session-access.${'a'.repeat(43)}`;
const RENEWAL_TOKEN = `v1.session-renewal.${'b'.repeat(43)}`;

function setCookie(response: Response, name: string): string | undefined {
  return response.headers.getSetCookie().find((line) => line.startsWith(`${name}=`));
}

function cookieAttributes(line: string | undefined): string[] {
  return (line ?? '')
    .split(';')
    .slice(1)
    .map((attribute) => attribute.trim().toLowerCase());
}

// 운영 이름·속성은 helper 단위로 잰다. 개발 이름의 route 단위 속성은 app/api/auth/__tests__/auth-bff-transport.test.ts가 잰다.
describe('운영 auth cookie(AU-R89·AU-R90)', () => {
  it.each([
    { name: '로그인 유지 켬', rememberMe: true },
    { name: '로그인 유지 끔', rememberMe: false },
    { name: '삭제', rememberMe: undefined },
  ])(
    '운영 cookie($name)는 __Host- 이름에 Secure·HttpOnly·SameSite=Lax·Path=/이고 Domain이 없다',
    ({ rememberMe }) => {
      const response = new NextResponse(null);
      if (rememberMe === undefined) {
        clearAuthCookie(response, 'production');
      } else {
        setAuthTransportCookies(
          response,
          { accessToken: ACCESS_TOKEN, renewalToken: RENEWAL_TOKEN, rememberMe },
          'production',
        );
      }

      for (const name of ['__Host-auth-token', '__Host-auth-renewal-token']) {
        const attributes = cookieAttributes(setCookie(response, name));
        expect(attributes, name).toEqual(
          expect.arrayContaining(['secure', 'httponly', 'samesite=lax', 'path=/']),
        );
        expect(
          attributes.some((attribute) => attribute.startsWith('domain=')),
          name,
        ).toBe(false);
      }
    },
  );
});
