import type { GlobalNoticePreview } from '@repo/shared/notices';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import NoticeDetailPageClient from './NoticeDetailPageClient';
import NoticesPageClient from './NoticesPageClient';
import { later, notice } from './test-support/noticeBff';

vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

type Session = ReturnType<typeof useAuthSession>;
const sessionIs = (status: Session['status']) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status,
    reconsentRequired: false,
    resume: vi.fn(),
  } as unknown as Session);

const LIST = 'GET /api/notices?limit=20';
const page = (items: readonly GlobalNoticePreview[], nextCursor: string | null = null) =>
  ok({ items, pageInfo: { hasNextPage: nextCursor !== null, nextCursor } });
const link = (name: string | RegExp) => screen.findByRole('link', { name });
const button = (name: string) => screen.getByRole('button', { name });
const wide = (matches: boolean) =>
  vi.stubGlobal('matchMedia', () => ({
    matches,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));

beforeEach(() => {
  sessionIs('unauthenticated');
  wide(false);
});
afterEach(() => vi.unstubAllGlobals());

describe('the notice list (/notices)', () => {
  it('opens without a login and links the login back here', async () => {
    const calls = stubBff({ [LIST]: [page([notice('a')])] });
    render(<NoticesPageClient severity={null} mayBeSignedIn={false} />);
    expect(await link(/공지 a/)).toHaveAttribute('href', '/notices/a');
    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute(
      'href',
      '/login?next=%2Fnotices',
    );
    expect(calls.map(({ call }) => call)).toEqual([LIST]);
  });

  it('asks for the kind in the address', async () => {
    const calls = stubBff({ [`${LIST}&severity=CRITICAL`]: [page([])] });
    render(<NoticesPageClient severity="CRITICAL" mayBeSignedIn={false} />);
    expect(await screen.findByText('이 종류의 공지가 없어요')).toBeVisible();
    expect(calls).toHaveLength(1);
  });

  it('keeps the list before while another kind is read, and then shows the new one', async () => {
    const other = later<ReturnType<typeof page>>();
    const calls = stubBff({
      [LIST]: [page([notice('a')], 'c1')],
      [`${LIST}&severity=CRITICAL`]: [other.promise],
    });
    const { rerender } = render(<NoticesPageClient severity={null} mayBeSignedIn={false} />);
    await link(/공지 a/);

    rerender(<NoticesPageClient severity="CRITICAL" mayBeSignedIn={false} />);
    const kept = screen.getByRole('link', { name: /공지 a/ });
    expect(kept.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true');
    // The next page of the list before is not asked for under the new kind.
    fireEvent.click(button('더 보기'));
    expect(calls).toHaveLength(2);

    other.answer(page([notice('b')]));
    expect(await link(/공지 b/)).toBeVisible();
    expect(screen.queryByRole('link', { name: /공지 a/ })).toBeNull();
    expect(screen.getByRole('link', { name: /공지 b/ }).closest('[aria-busy]')).toHaveAttribute(
      'aria-busy',
      'false',
    );
  });

  it('puts the next twenty under the list, with the kind kept, and the keyboard on the first of them', async () => {
    const more = `GET /api/notices?limit=20&cursor=c1&severity=WARNING`;
    stubBff({
      [`${LIST}&severity=WARNING`]: [page([notice('a')], 'c1')],
      // A notice published meanwhile moved the pages, so 'a' comes again.
      [more]: [offline, page([notice('a'), notice('b')])],
    });
    render(<NoticesPageClient severity="WARNING" mayBeSignedIn={false} />);
    await link(/공지 a/);
    fireEvent.click(button('더 보기'));
    expect(await screen.findByRole('alert')).toBeVisible();
    fireEvent.click(button('더 보기'));
    const added = await link(/공지 b/);
    await waitFor(() => expect(added).toHaveFocus());
    expect(screen.getAllByRole('link', { name: /공지 a/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  });

  it('keeps the keyboard on the last row when the last page brings no new one', async () => {
    const more = 'GET /api/notices?limit=20&cursor=c1';
    stubBff({ [LIST]: [page([notice('a'), notice('b')], 'c1')], [more]: [page([notice('b')])] });
    render(<NoticesPageClient severity={null} mayBeSignedIn={false} />);
    await link(/공지 a/);
    button('더 보기').focus();
    fireEvent.click(button('더 보기'));
    await waitFor(() => expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull());
    const added = await link(/공지 b/);
    await waitFor(() => expect(added).toHaveFocus());
  });

  it('says a list that cannot be read and reads it again', async () => {
    stubBff({ [LIST]: [refused(503, 'X'), page([notice('a')])] });
    render(<NoticesPageClient severity={null} mayBeSignedIn={false} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('공지를 불러오지 못했어요');
    fireEvent.click(button('다시 불러오기'));
    expect(await link(/공지 a/)).toBeVisible();
  });
});

describe('one notice (/notices/[noticeId])', () => {
  const ONE = 'GET /api/notices/a';
  const detail = ok({ notice: { ...notice('a'), body: '본문이에요.' } });

  it('reads the notice of the address, and the list beside it only in a wide window', async () => {
    const narrow = stubBff({ [ONE]: [detail] });
    const { unmount } = render(<NoticeDetailPageClient id="a" mayBeSignedIn={false} />);
    expect(await screen.findByText('본문이에요.')).toBeVisible();
    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute(
      'href',
      '/login?next=%2Fnotices%2Fa',
    );
    expect(narrow.map(({ call }) => call)).toEqual([ONE]);
    unmount();

    wide(true);
    stubBff({ [ONE]: [detail], [LIST]: [page([notice('a'), notice('b')])] });
    render(<NoticeDetailPageClient id="a" mayBeSignedIn={false} />);
    expect(await link(/공지 b/)).toBeInTheDocument();
    expect(await link(/공지 a/)).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    [404, 'GLOBAL_NOTICE_NOT_FOUND'],
    [400, 'INVALID_GLOBAL_NOTICE_ID'],
  ])('says a notice that is not there (%i)', async (status, code) => {
    stubBff({ [ONE]: [refused(status, code)] });
    render(<NoticeDetailPageClient id="a" mayBeSignedIn={false} />);
    expect(await screen.findByRole('heading', { name: '공지를 찾을 수 없어요' })).toBeVisible();
  });

  it("shows a member's frame while the session check runs", async () => {
    sessionIs('loading');
    stubBff({ [ONE]: [detail] });
    render(<NoticeDetailPageClient id="a" mayBeSignedIn />);
    expect(screen.queryByRole('link', { name: '로그인' })).toBeNull();
    await act(async () => undefined);
  });
});
