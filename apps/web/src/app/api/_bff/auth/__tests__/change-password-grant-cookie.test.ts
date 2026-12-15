import { NextResponse } from 'next/server';
import { describe, expect, it } from 'vitest';
import {
  getVerificationGrantCookieName,
  setVerificationGrantCookie,
} from '@/app/api/_bff/auth/auth-verification-grant-cookie';
import { redactSensitiveBffJson } from '@/app/api/_bff/security';

// The account's email-code password change (VP-30, AU-R69): the change grant the code check gives stays in its own
// httpOnly cookie, host-only in production, and the grant never survives into a JSON body the BFF logs or returns.

const CHANGE_GRANT = `v1.change-password.${'g'.repeat(43)}`;

describe('change password grant cookie', () => {
  it('names the change grant cookie apart from the other grants, host-only in production', () => {
    expect(getVerificationGrantCookieName('change-password', 'production')).toBe(
      '__Host-change-password-grant',
    );
    expect(getVerificationGrantCookieName('change-password', 'development')).toBe(
      'change-password-grant',
    );

    const production = NextResponse.json({});
    setVerificationGrantCookie(production, 'change-password', CHANGE_GRANT, 900, 'production');
    expect(production.cookies.get('__Host-change-password-grant')).toMatchObject({
      value: CHANGE_GRANT,
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/',
    });
  });

  it('redacts the change grant from a JSON body', () => {
    expect(redactSensitiveBffJson({ success: true, changePasswordGrant: CHANGE_GRANT })).toEqual({
      success: true,
    });
  });
});
