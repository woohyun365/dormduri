import { describe, expect, it } from 'vitest';
import { AUTH_ARRIVAL_PATH } from './arrival';
import { normalizeLoginRedirectTarget } from './loginRedirect';

describe('normalizeLoginRedirectTarget', () => {
  it('보호 화면 /main을 허용한다', () => {
    expect(normalizeLoginRedirectTarget('/main')).toBe('/main');
  });

  it('absolute/protocol-relative/API/auth/empty target은 기본값으로 되돌린다', () => {
    expect(normalizeLoginRedirectTarget('https://evil.example/main')).toBe(AUTH_ARRIVAL_PATH);
    expect(normalizeLoginRedirectTarget('//evil.example/main')).toBe(AUTH_ARRIVAL_PATH);
    expect(normalizeLoginRedirectTarget('/api/auth/session')).toBe(AUTH_ARRIVAL_PATH);
    expect(normalizeLoginRedirectTarget('/auth/callback')).toBe(AUTH_ARRIVAL_PATH);
    expect(normalizeLoginRedirectTarget('')).toBe(AUTH_ARRIVAL_PATH);
    expect(normalizeLoginRedirectTarget(null)).toBe(AUTH_ARRIVAL_PATH);
  });
});
