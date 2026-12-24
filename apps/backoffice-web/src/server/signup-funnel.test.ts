import { afterEach, describe, expect, it, vi } from 'vitest';
import { activeAuditor } from '@/ui/__stories__/fixtures';
import { activeCaseOperator, signupFunnels } from '@/ui/__stories__/user-fixtures';

// The home's sign-up steps with the page read faked: only a session with `admin:user:read` reads them, and a read the
// home cannot use leaves the card saying so instead of failing the whole console.
const fakes = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
}));
vi.mock('./backoffice-read', () => ({ readBackoffice: fakes.read }));

const { readSignupFunnels } = await import('./signup-funnel');
const { BackofficeUnavailableError } = await import('./session');
const reader = activeCaseOperator.session;

afterEach(() => {
  fakes.read.mockReset();
});

describe('readSignupFunnels', () => {
  it('reads nothing without the permission to read members', async () => {
    await expect(readSignupFunnels(activeAuditor.session)).resolves.toBeNull();
    expect(fakes.read).not.toHaveBeenCalled();
  });

  it('reads the last 7 and 30 days', async () => {
    fakes.read.mockImplementation(async (_path, _schema, query: URLSearchParams) => ({
      kind: 'ok',
      data: query.get('days') === '7' ? signupFunnels.week : signupFunnels.month,
    }));
    await expect(readSignupFunnels(reader)).resolves.toEqual(signupFunnels);
    expect(fakes.read.mock.calls.map(([path]) => path)).toEqual([
      '/users/signup-funnel',
      '/users/signup-funnel',
    ]);
  });

  it('says unavailable when either read is refused or cannot be used', async () => {
    fakes.read.mockResolvedValueOnce({ kind: 'ok', data: signupFunnels.week });
    fakes.read.mockResolvedValueOnce({ kind: 'forbidden' });
    await expect(readSignupFunnels(reader)).resolves.toBe('unavailable');
    fakes.read.mockResolvedValueOnce({ kind: 'ok', data: signupFunnels.week });
    fakes.read.mockRejectedValueOnce(new BackofficeUnavailableError());
    await expect(readSignupFunnels(reader)).resolves.toBe('unavailable');
  });

  it('lets an ended session go to the login as every page read does', async () => {
    fakes.read.mockRejectedValue(new Error('redirect /login?ended=expired'));
    await expect(readSignupFunnels(reader)).rejects.toThrow('redirect /login?ended=expired');
  });
});
