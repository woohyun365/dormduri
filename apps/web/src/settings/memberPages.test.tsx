import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { makeCurrentUser } from '@/test/current-user';
import MePageClient from './MePageClient';
import ProfilePageClient from './ProfilePageClient';
import SignedInGate from './SignedInGate';
import { offline, ok, refused, stubBff } from './test-support/memberPage';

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
    reconsentRequired: false,
    resume: vi.fn(),
    cancel,
  });
}

const ME = 'GET /api/users/me';
const BLOCKS = 'GET /api/blocks';
const BASICS = 'GET /api/users/me/profile-basics';
const NO_CHANCE = {
  campusBlock: 'OPERATOR_GRANT_REQUIRED',
  genderBlock: 'OPERATOR_GRANT_REQUIRED',
};

// The member's hub (/me), the profile (/me/profile) and the gate alone (/settings/about).
describe('member pages', () => {
  beforeEach(() => sessionIs('authenticated'));
  afterEach(() => vi.unstubAllGlobals());

  it('shows the member, the way to the profile and the pages with no other way in', async () => {
    stubBff({ [ME]: [ok(makeCurrentUser())] });
    render(<MePageClient />);

    expect(await screen.findByText('곰두리')).toBeVisible();
    expect(screen.getByText('춘천 · IT대')).toBeVisible();
    expect(screen.getByRole('link', { name: '프로필 보기' })).toHaveAttribute(
      'href',
      '/me/profile',
    );
    const rows = within(within(screen.getByRole('main')).getByRole('list')).getAllByRole('link');
    expect(rows.map((row) => row.getAttribute('href'))).toEqual([
      '/account/blocks',
      '/support/inquiries/new?category=PRIVACY_REQUEST',
    ]);
  });

  it.each([
    ['2명', 2, null],
    ['20명 이상', 20, 'next'],
    ['', 0, null],
  ])('says how many are blocked on their row (%s)', async (words, count, nextCursor) => {
    const items = Array.from({ length: count }, (_, at) => ({
      id: `b${at}`,
      blockedUserId: `u${at}`,
      blockedAt: '2026-12-13T03:00:00.000Z',
      note: null,
      visibility: 'VISIBLE',
      displayName: `회원 ${at}`,
    }));
    const calls = stubBff({
      [ME]: [ok(makeCurrentUser())],
      [BLOCKS]: [
        ok({
          items,
          pageInfo: { hasNextPage: nextCursor !== null, nextCursor },
          emptyState: count === 0 ? { code: 'NO_BLOCKS' } : null,
          serverTime: '2026-12-29T03:00:00.000Z',
        }),
      ],
    });
    render(<MePageClient />);
    const row = screen.getByRole('link', { name: /차단 관리/ });
    await waitFor(() => expect(row).toHaveTextContent(new RegExp(`^차단 관리${words}$`)));
    await waitFor(() => expect(calls.map(({ call }) => call)).toContain(BLOCKS));
    expect(row).toHaveAttribute('href', '/account/blocks');
  });

  it('leaves only the number out when the blocks cannot be read', async () => {
    stubBff({ [ME]: [ok(makeCurrentUser())], [BLOCKS]: [offline] });
    render(<MePageClient />);
    expect(await screen.findByText('곰두리')).toBeVisible();
    expect(screen.getByRole('link', { name: '차단 관리' })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the profile values with the pages that change them', async () => {
    stubBff({ [ME]: [ok(makeCurrentUser())], [BASICS]: [ok(NO_CHANCE)] });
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

  it('opens the correction of the campus or the gender once an operator gave the chance', async () => {
    stubBff({
      [ME]: [ok(makeCurrentUser())],
      [BASICS]: [ok({ ...NO_CHANCE, genderBlock: null })],
    });
    render(<ProfilePageClient />);

    expect(await screen.findByRole('link', { name: /성별/ })).toHaveAttribute(
      'href',
      '/me/profile/gender',
    );
    expect(screen.getByRole('button', { name: /캠퍼스/ })).toBeInTheDocument();
  });

  it('opens both pages, which read it again, when the chances cannot be read', async () => {
    stubBff({ [ME]: [ok(makeCurrentUser())], [BASICS]: [refused(500, 'X')] });
    render(<ProfilePageClient />);

    expect(await screen.findByText('여성')).toBeInTheDocument();
    for (const [name, href] of [
      [/캠퍼스/, '/me/profile/campus'],
      [/성별/, '/me/profile/gender'],
    ] as const) {
      expect(await screen.findByRole('link', { name })).toHaveAttribute('href', href);
    }
    expect(screen.queryByText(/고객센터에 문의하면/)).toBeNull();
  });

  it('says a failed read in the card place', async () => {
    stubBff({ [ME]: [refused(500, 'X')] });
    render(<MePageClient />);

    expect(await screen.findByRole('alert')).toHaveTextContent('프로필을 불러오지 못했어요');
  });

  it('draws a page that reads nothing only for a signed-in member', () => {
    const calls = stubBff({});
    const gate = <SignedInGate path="/settings/about">서비스 정보</SignedInGate>;
    const { rerender } = render(gate);
    expect(screen.getByText('서비스 정보')).toBeInTheDocument();
    expect(calls).toEqual([]);

    sessionIs('loading');
    rerender(<SignedInGate path="/settings/about">서비스 정보</SignedInGate>);
    expect(screen.getByText('서비스 정보')).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();

    sessionIs('unauthenticated');
    rerender(<SignedInGate path="/settings/about">서비스 정보</SignedInGate>);
    expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fsettings%2Fabout');
  });
});
