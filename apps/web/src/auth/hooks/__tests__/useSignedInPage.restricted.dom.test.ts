import type { AccountRestriction } from '@repo/account-contract';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { useAuthSession } from '../useAuthSession';
import { useSignedInPage } from '../useSignedInPage';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }));

const sessionIs = (restriction: AccountRestriction | undefined, reconsentRequired: boolean) =>
  ({
    status: 'authenticated',
    reconsentRequired,
    ...(restriction ? { restriction } : {}),
    resume: vi.fn(),
  }) as unknown as ReturnType<typeof useAuthSession>;
const banned = { status: 'BANNED' } as const;

// AU-R164: the gate of every signed-in page. A restriction comes before the reconsent the member may owe, which the
// member meets once it is over.
describe('useSignedInPage of a restricted member', () => {
  beforeEach(() => mockReplace.mockReset());

  it.each([
    ['closed to them', '/settings', false],
    ['closed to them while they owe reconsent', '/account', true],
  ])('sends them to the restriction from a page %s', (_name, path, reconsentRequired) => {
    const { result } = renderHook(() =>
      useSignedInPage(sessionIs(banned, reconsentRequired), { path }),
    );
    expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/restricted');
    expect(result.current).toMatchObject({ view: 'none', signedIn: false });
  });

  it.each(['/restricted', '/support/inquiries', '/account/records/measures/sanction.e1'])(
    'leaves them on %s, a reconsent owed or not',
    (path) => {
      const { result } = renderHook(() => useSignedInPage(sessionIs(banned, true), { path }));
      expect(mockReplace).not.toHaveBeenCalled();
      expect(result.current).toMatchObject({ view: 'screen', signedIn: true });
    },
  );

  it('asks a member whose restriction is over for the reconsent they owe', () => {
    renderHook(() => useSignedInPage(sessionIs(undefined, true), { path: '/support/inquiries' }));
    expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/reconsent?next=%2Fsupport%2Finquiries');
  });
});
