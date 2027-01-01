import type { SupportTicketResponse } from '@repo/shared/support';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { loginPathFor } from '@/screens/auth';
import { inquiryPath } from '@/screens/ui/model/servicePaths';
import { ok, refused, stubBff } from '@/settings/test-support/memberPage';
import InquiriesLayout from './InquiriesLayout';

// The layout of the member's inquiries stays while they go between the list and the inquiries in it: what it reads, and when.
const router = { replace: vi.fn(), push: vi.fn() };
let segment: string | null;
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSelectedLayoutSegment: () => segment,
}));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

const LIST = 'GET /api/support/tickets?group=ACTIVE';
const CLOSED = 'GET /api/support/tickets?group=CLOSED';
const at = '2026-12-20T03:00:00.000Z';
const ticket = (id: string): SupportTicketResponse => ({
  id,
  category: 'SEASON',
  subject: `문의 ${id}`,
  status: 'OPEN',
  relatedEntityId: null,
  appealCategory: null,
  emailReplyConsent: false,
  lastMessageAt: at,
  closedAt: null,
  createdAt: at,
  updatedAt: at,
});
const page = (...ids: string[]) =>
  ok({ items: ids.map(ticket), pageInfo: { hasNextPage: false, nextCursor: null } });
const window = (wide: boolean) =>
  vi.stubGlobal('matchMedia', () => ({
    matches: wide,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
const rows = () =>
  within(screen.getByRole('region', { name: '내 문의' })).queryAllByRole('link', {
    name: /문의 t/,
  });
/** Drawn anew each time, as the router does when the address changes. */
const layout = () => <InquiriesLayout>열린 것</InquiriesLayout>;

beforeEach(() => {
  segment = null;
  vi.mocked(useAuthSession).mockReturnValue({
    status: 'authenticated',
    reconsentRequired: false,
    resume: vi.fn(),
  } as unknown as ReturnType<typeof useAuthSession>);
});

describe('the layout of the inquiries', () => {
  it('reads the list once for the inquiries opened one after another, and again on the way back to it', async () => {
    window(true);
    const calls = stubBff({
      [LIST]: [page('t1', 't2'), page('t2', 't1')],
      [CLOSED]: [page(), page()],
    });
    const reads = () => calls.filter(({ call }) => call === LIST).length;
    const { rerender } = render(layout());
    await waitFor(() => expect(rows()).toHaveLength(2));
    const first = rows()[0];
    for (const id of ['t1', 't2']) {
      segment = id;
      rerender(<InquiriesLayout>{id}</InquiriesLayout>);
      const open = rows().filter((row) => row.getAttribute('aria-current') === 'page');
      expect(open).toHaveLength(1);
      expect(open[0]).toHaveTextContent(`문의 ${id}`);
    }
    expect(rows()[0]).toBe(first);
    expect(reads()).toBe(1);

    segment = null;
    rerender(layout());
    await waitFor(() => expect(rows()[0]).toHaveTextContent('문의 t2'));
    expect(reads()).toBe(2);
    expect(rows().some((row) => row.hasAttribute('aria-current'))).toBe(false);
  });

  it('sends a member whose session ended to the login that comes back to the open inquiry', async () => {
    window(true);
    stubBff({
      [LIST]: [ok({ items: [ticket('t1')], pageInfo: { hasNextPage: true, nextCursor: 'c1' } })],
      [CLOSED]: [page()],
      [`${LIST}&cursor=c1`]: [refused(401, 'AUTH_SESSION_INVALID')],
      'POST /api/auth/session/resolve': Array.from({ length: 3 }, () =>
        ok({ status: 'unauthenticated' }),
      ),
    });
    segment = 't1';
    render(layout());
    fireEvent.click(await screen.findByRole('button', { name: '더 보기' }));
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(loginPathFor(inquiryPath('t1'))),
    );
  });

  it('does not read the list for a window that shows the open inquiry alone', async () => {
    window(false);
    const calls = stubBff({ [LIST]: [page('t1')], [CLOSED]: [page()] });
    segment = 't1';
    const { rerender } = render(layout());
    await waitFor(() => expect(screen.getByText('열린 것')).toBeVisible());
    expect(calls.filter(({ call }) => call === LIST)).toHaveLength(0);

    segment = null;
    rerender(layout());
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(calls.filter(({ call }) => call === LIST)).toHaveLength(1);
  });

  it('is not there where an inquiry is written', () => {
    window(true);
    const calls = stubBff({ [LIST]: [page('t1')], [CLOSED]: [page()] });
    segment = 'new';
    const { container } = render(layout());
    expect(container).toHaveTextContent(/^열린 것$/u);
    expect(calls).toHaveLength(0);
  });
});
