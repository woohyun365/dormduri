import { describe, expect, it } from 'vitest';
import { AUTH_ARRIVAL_PATH } from './arrival';
import { LOGIN_RETURN_PATH_ROOTS, normalizeLoginRedirectTarget } from './loginRedirect';

// A signed-out member sent to login from a protected screen, or who opened the login from the help center or a notice,
// goes back to it after login; any other `next` lands on the arrival screen.
describe('login return allow-list', () => {
  it('returns to every protected screen, the help center and the notices, and the screens under them', () => {
    for (const root of LOGIN_RETURN_PATH_ROOTS) {
      expect(normalizeLoginRedirectTarget(root)).toBe(root);
    }
    expect(normalizeLoginRedirectTarget('/account/password')).toBe('/account/password');
    expect(normalizeLoginRedirectTarget(' /support ')).toBe('/support');
    expect(normalizeLoginRedirectTarget('/support/faq/f1')).toBe('/support/faq/f1');
    expect(normalizeLoginRedirectTarget('/notices/n1')).toBe('/notices/n1');
  });

  it('keeps the writing page with its own four names, in any order', () => {
    for (const target of [
      '/support/inquiries/new?category=PRIVACY_REQUEST',
      '/support/inquiries/new?faq=f1&category=SEASON',
      '/support/inquiries/new?category=APPEAL&appeal=REPORT_RESULT&related=r-1.a_b~c&faq=f1',
    ]) {
      expect(normalizeLoginRedirectTarget(target)).toBe(target);
    }
  });

  it('refuses the whole address for one part of the query it does not know', () => {
    const form = '/support/inquiries/new';
    for (const target of [
      `${form}?`,
      `${form}?category`,
      `${form}?category=`,
      `${form}?category=BUG&`,
      `${form}?category=BUG&category=OTHER`,
      `${form}?category=BUG&next=x`,
      `${form}?related=%2Fmain`,
      `${form}?related=a=b`,
      `${form}?category=BUG?faq=f1`,
      `${form}?category=BUG#top`,
      '/support/inquiries?category=BUG',
      '/support/faq?category=BUG',
    ]) {
      expect(normalizeLoginRedirectTarget(target), target).toBe(AUTH_ARRIVAL_PATH);
    }
  });

  it('lands on the arrival screen, which is itself a protected screen', () => {
    expect(LOGIN_RETURN_PATH_ROOTS).toContain(AUTH_ARRIVAL_PATH);
    expect(normalizeLoginRedirectTarget(undefined)).toBe(AUTH_ARRIVAL_PATH);
  });

  it('sends a public, auth or unknown screen to the arrival screen', () => {
    for (const target of ['/', '/login', '/signup', '/password-reset', '/mainx', '/privacy']) {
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
