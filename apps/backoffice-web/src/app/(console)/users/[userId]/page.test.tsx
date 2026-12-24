import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackofficePermission } from '@repo/shared/backoffice';
import { showSessionEnd } from '@/client/session-end';
import {
  activeCaseOperator,
  member,
  MEMBER_ID,
  REVIEW_ITEM_ID,
} from '@/ui/__stories__/user-fixtures';

// Each read of a member is recorded as a view with its purpose (operator-access.md OA-R12), so the page reads one only
// with a purpose the contract knows, once, and never without the permission.

const fakes = vi.hoisted(() => ({ read: vi.fn(), session: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('@/server/backoffice-read', () => ({ readBackofficeTarget: fakes.read }));
vi.mock('@/server/session', () => ({
  requireFullSession: fakes.session,
  hasPermission: (
    session: { permissions: readonly BackofficePermission[] },
    permission: BackofficePermission,
  ) => session.permissions.includes(permission),
}));
const { default: MemberPage } = await import('./page');

async function open(
  query: Record<string, string>,
  { userId = MEMBER_ID, without = [] as readonly BackofficePermission[] } = {},
) {
  const { session } = activeCaseOperator;
  fakes.session.mockResolvedValue({
    ...activeCaseOperator,
    session: {
      ...session,
      permissions: session.permissions.filter((permission) => !without.includes(permission)),
    },
  });
  fakes.read.mockResolvedValue({ kind: 'ok', data: member });
  render(
    await MemberPage({ params: Promise.resolve({ userId }), searchParams: Promise.resolve(query) }),
  );
}

afterEach(() => {
  fakes.read.mockReset();
});

describe('/users/:id', () => {
  it.each<Record<string, string>>([{}, { purpose: 'CURIOSITY' }])(
    'asks why first and reads nothing for %j',
    async (query) => {
      await open(query);
      expect(screen.getByRole('form', { name: '열람 목적' })).toBeInTheDocument();
      expect(fakes.read).not.toHaveBeenCalled();
    },
  );

  it('reads the member once with the purpose', async () => {
    await open({ purpose: 'SUPPORT_HANDLING' });
    expect(fakes.read).toHaveBeenCalledTimes(1);
    const [path, , query] = fakes.read.mock.calls[0]!;
    expect(path).toBe(`/users/${MEMBER_ID}`);
    expect(String(query)).toBe('purpose=SUPPORT_HANDLING');
    expect(screen.getByRole('region', { name: '푸른고래' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '닉네임 검토' })).toBeNull();
  });

  it('shows a member read again after an end took the last read away', async () => {
    await open({ purpose: 'SUPPORT_HANDLING' });
    act(() => showSessionEnd('idle'));
    act(() => showSessionEnd(null));
    expect(screen.queryByRole('region', { name: '푸른고래' })).toBeNull();
    cleanup();
    await open({ purpose: 'SUPPORT_HANDLING' });
    expect(screen.getByRole('region', { name: '푸른고래' })).toBeInTheDocument();
  });

  it('offers each action only with its permission', async () => {
    await open({ purpose: 'SUPPORT_HANDLING' }, { without: ['admin:user:academic-grant'] });
    expect(screen.getByRole('button', { name: '모든 접속 끝내기' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '학업 변경 기회 열기' })).toBeNull();
    cleanup();
    await open({ purpose: 'SUPPORT_HANDLING' }, { without: ['admin:user:session-end'] });
    expect(screen.queryByRole('button', { name: '모든 접속 끝내기' })).toBeNull();
    expect(screen.getByRole('button', { name: '학업 변경 기회 열기' })).toBeInTheDocument();
  });

  it('offers to close the review only from a review, with its permission', async () => {
    await open({ purpose: 'NICKNAME_REVIEW', review: REVIEW_ITEM_ID });
    expect(screen.getByRole('button', { name: '문제 없음으로 닫기' })).toBeInTheDocument();
  });

  it.each([
    [{ purpose: 'SUPPORT_HANDLING', review: REVIEW_ITEM_ID }, []],
    [{ purpose: 'NICKNAME_REVIEW', review: 'x' }, []],
    [
      { purpose: 'NICKNAME_REVIEW', review: REVIEW_ITEM_ID },
      ['admin:moderation:nickname-review'] as const,
    ],
  ])('does not offer it for %j without %j', async (query, without) => {
    await open(query as Record<string, string>, { without });
    expect(screen.queryByRole('button', { name: '문제 없음으로 닫기' })).toBeNull();
  });

  it('reads nothing without the permission or for an id that is not one', async () => {
    await open({ purpose: 'SUPPORT_HANDLING' }, { without: ['admin:user:read'] });
    expect(screen.queryByRole('region', { name: '푸른고래' })).toBeNull();
    await expect(open({ purpose: 'SUPPORT_HANDLING' }, { userId: 'x' })).rejects.toThrow(
      'not found',
    );
    expect(fakes.read).not.toHaveBeenCalled();
  });
});
