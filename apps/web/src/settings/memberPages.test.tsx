import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { sessionRecoveryCopy } from '@/screens/auth/session-recovery';
import { makeCurrentUser } from '@/test/current-user';
import MePageClient from './MePageClient';
import ProfilePageClient from './ProfilePageClient';
import SignedInGate from './SignedInGate';
import { offline, ok, stubBff } from './test-support/memberPage';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn() };
});

const cancel = vi.fn();
function sessionIs(status: ReturnType<typeof useAuthSession>['status']) {
  vi.mocked(useAuthSession).mockReturnValue({
    user: null,
    status,
    isLoading: status === 'loading',
    code: undefined,
    reconsentRequired: false,
    retry: vi.fn(),
    cancel,
  });
}

const ME = 'GET /api/users/me';

// The member's hub (/me), the profile (/me/profile) and the gate alone (/settings/about and its licenses).
describe('member pages', () => {
  beforeEach(() => sessionIs('authenticated'));
  afterEach(() => vi.unstubAllGlobals());

  it('shows the profile card and only the rows whose page is there', async () => {
    stubBff({ [ME]: [ok(makeCurrentUser())] });
    render(<MePageClient />);

    const card = await screen.findByRole('link', { name: /곰두리/ });
    expect(card).toHaveAttribute('href', '/me/profile');
    expect(card).toHaveTextContent('춘천 · IT대');
    const sections = screen.getAllByRole('region').map((section) =>
      within(section)
        .getAllByRole('link')
        .map((row) => row.getAttribute('href')),
    );
    expect(sections).toEqual([
      ['/notifications', '/notices', '/support', '/support/inquiries/new?category=PRIVACY_REQUEST'],
      ['/account/records', '/account/blocks'],
    ]);
  });

  it('shows the profile values with the pages that change them', async () => {
    stubBff({ [ME]: [ok(makeCurrentUser())] });
    render(<ProfilePageClient />);

    expect(await screen.findByRole('link', { name: /닉네임/ })).toHaveAttribute(
      'href',
      '/me/nickname',
    );
    expect(screen.getByRole('link', { name: /단과대/ })).toHaveAttribute(
      'href',
      '/me/profile/college',
    );
    expect(screen.getByRole('link', { name: /출생연도/ })).toHaveAttribute(
      'href',
      '/me/profile/birth-year',
    );
    expect(screen.getByText('여성')).toBeInTheDocument();
  });

  it('says a failed read in the card place', async () => {
    stubBff({ [ME]: [offline] });
    render(<MePageClient />);

    expect(await screen.findByRole('alert')).toHaveTextContent('프로필을 불러오지 못했어요');
  });

  it('draws a page that reads nothing only for a signed-in member', () => {
    const calls = stubBff({});
    const gate = <SignedInGate path="/settings/about">서비스 정보</SignedInGate>;
    const { rerender } = render(gate);
    expect(screen.getByText('서비스 정보')).toBeInTheDocument();
    expect(calls).toEqual([]);

    sessionIs('unavailable');
    rerender(<SignedInGate path="/settings/about">서비스 정보</SignedInGate>);
    expect(screen.queryByText('서비스 정보')).toBeNull();
    expect(screen.getByRole('heading', { name: sessionRecoveryCopy.title })).toBeInTheDocument();

    sessionIs('unauthenticated');
    rerender(<SignedInGate path="/settings/about">서비스 정보</SignedInGate>);
    expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fsettings%2Fabout');
  });
});
