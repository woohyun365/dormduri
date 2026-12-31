import {
  SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
  type SupportTicketStatus,
} from '@repo/shared/support';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthSession } from '@/auth/hooks';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import InquiryDetailPageClient from './InquiryDetailPageClient';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));
vi.mock('@/auth/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/auth/hooks')>()),
  useAuthSession: vi.fn(),
}));

const DETAIL = 'GET /api/support/tickets/t1';
const CANCEL = 'POST /api/users/me/withdrawal-request/cancel';
const SESSION = 'POST /api/auth/session/resolve';
const ACTION = '탈퇴 요청 철회하기';
const TAKEN = '탈퇴 요청을 철회합니다.';

const inquiry = (status: SupportTicketStatus, bodies: readonly string[], related = true) =>
  ok({
    ticket: {
      id: 't1',
      category: 'PRIVACY_REQUEST',
      subject: '탈퇴 요청',
      status,
      relatedEntityId: related ? SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID : null,
      appealCategory: null,
      emailReplyConsent: false,
      lastMessageAt: '2026-12-30T03:00:00.000Z',
      closedAt: status === 'CLOSED' ? '2026-12-30T03:00:00.000Z' : null,
      createdAt: '2026-12-30T03:00:00.000Z',
      updatedAt: '2026-12-30T03:00:00.000Z',
    },
    messages: bodies.map((body, index) => ({
      id: `m${index}`,
      ticketId: 't1',
      senderType: 'USER',
      createdAt: '2026-12-30T03:00:00.000Z',
      body,
    })),
  });
const open = () => inquiry('OPEN', ['처음 글']);
const closed = () => inquiry('CLOSED', ['처음 글', TAKEN]);

const sessionIs = (restricted: boolean) =>
  vi.mocked(useAuthSession).mockReturnValue({
    status: 'authenticated',
    reconsentRequired: false,
    ...(restricted
      ? { restriction: { status: 'SUSPENDED', suspendedUntil: '2027-01-15T06:00:00.000Z' } }
      : {}),
    resume: vi.fn(),
  } as unknown as ReturnType<typeof useAuthSession>);

async function openPage() {
  render(<InquiryDetailPageClient id="t1" justSent={false} />);
  await screen.findByText('처음 글');
}
async function takeBack() {
  await openPage();
  fireEvent.click(screen.getByRole('button', { name: ACTION }));
  fireEvent.click(screen.getByRole('button', { name: '철회하기' }));
}

/**
 * Waits for a window that closed to give its history entry back (useBackDismiss): that return comes later, and one
 * opened before it would be closed by it.
 */
async function windowReturned() {
  await waitFor(() => expect(history.state ?? {}).not.toHaveProperty('dormduriWindow'));
  await waitFor(() => expect(history.scrollRestoration).not.toBe('manual'));
}

beforeEach(() => {
  mockReplace.mockReset();
  sessionIs(true);
});
afterEach(async () => {
  cleanup();
  await windowReturned();
  vi.unstubAllGlobals();
});

describe('taking a withdrawal request back on its inquiry', () => {
  it('sends nothing until the window is answered', async () => {
    const calls = stubBff({ [DETAIL]: [open()] });
    await openPage();
    fireEvent.click(screen.getByRole('button', { name: ACTION }));
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls.map(({ call }) => call)).toEqual([DETAIL]);
  });

  it('shows the inquiry closed with what the member wrote by it, and moves the focus there', async () => {
    const calls = stubBff({ [DETAIL]: [open(), closed()], [CANCEL]: [ok({ cancelled: true })] });
    await takeBack();
    const words = await screen.findByText(TAKEN);
    await waitFor(() => expect(words.closest('li')).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('button', { name: ACTION })).toBeNull();
    expect(screen.queryByRole('textbox', { name: '추가 문의' })).toBeNull();
    expect(calls).toEqual([{ call: DETAIL }, { call: CANCEL }, { call: DETAIL }]);
  });

  it('closes the inquiry even when it cannot be read again', async () => {
    stubBff({ [DETAIL]: [open(), offline], [CANCEL]: [ok({ cancelled: true })] });
    await takeBack();
    await waitFor(() => expect(screen.queryByRole('button', { name: ACTION })).toBeNull());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.queryByRole('textbox', { name: '추가 문의' })).toBeNull();
  });

  it('moves the focus to the words that say it is closed when nothing came after its text', async () => {
    stubBff({ [DETAIL]: [open(), offline], [CANCEL]: [ok({ cancelled: true })] });
    await takeBack();
    await waitFor(() => expect(screen.getByText('닫힌 문의라 더 쓸 수 없어요.')).toHaveFocus());
  });

  it('shows one that was taken back in another tab closed', async () => {
    stubBff({
      [DETAIL]: [open(), closed()],
      [CANCEL]: [refused(409, 'ACCOUNT_WITHDRAWAL_NOT_REQUESTED')],
    });
    await takeBack();
    expect(await screen.findByText(TAKEN)).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['an operator ran it', 'ACCOUNT_WITHDRAWAL_ALREADY_RUN', '탈퇴 요청을 철회할 수 없어요'],
    ['it kept changing', 'ACCOUNT_WITHDRAWAL_REQUEST_CHANGED', '탈퇴 요청을 철회하지 못했어요'],
  ])('says so over the button and stays open when %s', async (_name, code, title) => {
    stubBff({ [DETAIL]: [open()], [CANCEL]: [refused(409, code)] });
    await takeBack();
    expect(await screen.findByRole('alert')).toHaveTextContent(title);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('button', { name: ACTION })).toBeEnabled();
    expect(screen.getByRole('textbox', { name: '추가 문의' })).toBeEnabled();
  });

  it('can be tried again after a lost connection', async () => {
    stubBff({ [DETAIL]: [open(), closed()], [CANCEL]: [offline, ok({ cancelled: true })] });
    await takeBack();
    expect(await screen.findByRole('alert')).toHaveTextContent('탈퇴 요청을 철회하지 못했어요');
    await windowReturned();
    fireEvent.click(screen.getByRole('button', { name: ACTION }));
    fireEvent.click(screen.getByRole('button', { name: '철회하기' }));
    expect(await screen.findByText(TAKEN)).toBeVisible();
  });

  it('goes to the login when the session ended', async () => {
    stubBff({
      [DETAIL]: [open()],
      [CANCEL]: [refused(401, 'AUTH_SESSION_INVALID')],
      [SESSION]: [ok({ status: 'unauthenticated' })],
    });
    await takeBack();
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledExactlyOnceWith(
        '/login?next=%2Fsupport%2Finquiries%2Ft1',
      ),
    );
  });

  it.each([
    ['another inquiry', () => inquiry('OPEN', ['처음 글'], false)],
    ['a resolved request', () => inquiry('RESOLVED', ['처음 글'])],
    ['a closed request', () => inquiry('CLOSED', ['처음 글'])],
  ])('offers nothing to take back on %s', async (_name, read) => {
    stubBff({ [DETAIL]: [read()] });
    await openPage();
    expect(screen.queryByRole('button', { name: ACTION })).toBeNull();
  });

  it('still takes an open request back once the restriction is over', async () => {
    sessionIs(false);
    stubBff({ [DETAIL]: [open()] });
    await openPage();
    expect(screen.getByRole('button', { name: ACTION })).toBeEnabled();
  });
});
