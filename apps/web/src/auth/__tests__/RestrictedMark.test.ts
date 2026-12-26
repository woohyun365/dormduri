import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_COOKIE_NAME,
  AUTH_RENEWAL_COOKIE_NAME,
  RESTRICTED_MARK_COOKIE_NAME,
} from '@/config/auth-cookie.config';
import { isMarkedRestricted } from '../RestrictedMark';

const sent = vi.hoisted(() => new Set<string>());
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => sent }));

const marked = async (...names: string[]) => {
  names.forEach((name) => sent.add(name));
  return isMarkedRestricted();
};

// AU-R164: the mark belongs to a login. Closing the browser may end the login and leave the mark, and the next person at
// that computer starts in the usual frame.
describe('isMarkedRestricted', () => {
  beforeEach(() => sent.clear());

  it.each([AUTH_COOKIE_NAME, AUTH_RENEWAL_COOKIE_NAME])(
    'counts beside a login (%s)',
    async (login) => {
      expect(await marked(RESTRICTED_MARK_COOKIE_NAME, login)).toBe(true);
    },
  );

  it('counts for nothing without a login', async () => {
    expect(await marked(RESTRICTED_MARK_COOKIE_NAME)).toBe(false);
  });

  it('is not there for a login without it', async () => {
    expect(await marked(AUTH_COOKIE_NAME)).toBe(false);
  });
});
