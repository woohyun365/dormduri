import { describe, expect, it } from 'vitest';
import { AUTH_ARRIVAL_PATH } from './arrival';
import { LOGIN_RETURN_PATH_ROOTS, normalizeLoginRedirectTarget } from './loginRedirect';

// VL-21: a signed-out member sent to login from a protected screen goes back to it after login; any other
// `next` lands on the arrival screen.
describe('login return allow-list', () => {
  it('returns to every protected screen and the screens under it', () => {
    for (const root of LOGIN_RETURN_PATH_ROOTS) {
      expect(normalizeLoginRedirectTarget(root)).toBe(root);
    }
    expect(normalizeLoginRedirectTarget('/account/password')).toBe('/account/password');
    expect(normalizeLoginRedirectTarget(' /support ')).toBe('/support');
  });

  it('lands on the arrival screen, which is itself a protected screen', () => {
    expect(LOGIN_RETURN_PATH_ROOTS).toContain(AUTH_ARRIVAL_PATH);
    expect(normalizeLoginRedirectTarget(undefined)).toBe(AUTH_ARRIVAL_PATH);
  });

  it('sends a public, auth or unknown screen to the arrival screen', () => {
    for (const target of [
      '/',
      '/login',
      '/signup',
      '/password-reset',
      '/notices',
      '/mainx',
      '/privacy',
    ]) {
      expect(normalizeLoginRedirectTarget(target)).toBe(AUTH_ARRIVAL_PATH);
    }
  });

  it('sends a path a browser could resolve elsewhere to the arrival screen', () => {
    for (const target of [
      'main',
      'javascript:alert(1)',
      '/\\evil.example',
      '/main\\..\\api',
      '/main/../api/auth/logout',
      '/main/./notifications',
      '/%2e%2e/api',
      '/main?tab=chat',
      '/main#top',
      '/main/',
      '/main//x',
    ]) {
      expect(normalizeLoginRedirectTarget(target)).toBe(AUTH_ARRIVAL_PATH);
    }
  });
});
