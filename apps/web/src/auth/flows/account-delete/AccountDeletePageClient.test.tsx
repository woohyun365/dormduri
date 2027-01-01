import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountApi } from '@/auth/api';
import { leaveForLanding, useAuthSession } from '@/auth/hooks';
import { deleteCopy } from '@/screens/account/delete';
import { loginPathFor, RESTRICTED_PATH } from '@/screens/auth';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import AccountDeletePageClient from './AccountDeletePageClient';

const mockReplace = vi.fn();

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

// Static image imports are file paths in tests; the screen after leaving draws its picture from getImageProps.
vi.mock('next/image', () => ({
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), alt, sizes },
  }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn(), leaveForLanding: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  accountApi: { deleteAccount: vi.fn(), readDeletionForm: vi.fn() },
}));

const mockSession = vi.mocked(useAuthSession);
const mockDelete = vi.mocked(accountApi.deleteAccount);
const mockForm = vi.mocked(accountApi.readDeletionForm);
const mockLeave = vi.mocked(leaveForLanding);
const cancel = vi.fn();

function sessionIs({ reconsentRequired = false } = {}) {
  mockSession.mockReturnValue({
    user: null,
    status: 'authenticated',
    isLoading: false,
    reconsentRequired,
    resume: vi.fn(),
    cancel,
  });
}

const question = () => screen.queryByRole('alertdialog', { name: deleteCopy.confirm.title });
const pageButton = () => screen.getAllByRole('button', { name: deleteCopy.submit })[0]!;

/** Ticks the box, types the password and presses '탈퇴하기' on the page. */
async function askToLeave(password: string) {
  const box = screen.getByRole('checkbox', { name: deleteCopy.agree });
  if (!(box as HTMLInputElement).checked) fireEvent.click(box);
  fireEvent.change(screen.getByLabelText(deleteCopy.passwordLabel), {
    target: { value: password },
  });
  await act(async () => {
    fireEvent.click(pageButton());
  });
}

async function press(name: string) {
  const button = within(question()!).getByRole('button', { name });
  await act(async () => {
    fireEvent.click(button);
  });
}

/** A reason in the question. */
const reason = (label: string) => within(question()!).getByRole('radio', { name: label });
const { HARD_TO_USE, OTHER } = deleteCopy.reason.options;
/** The field for a note in the question. */
const noteField = () =>
  within(question()!).queryByRole<HTMLTextAreaElement>('textbox', { name: deleteCopy.note.label });
const write = (value: string) => fireEvent.change(noteField()!, { target: { value } });

/**
 * Waits for a question that closed to give its history entry back (useBackDismiss): that return comes later, and one
 * opened before it would close with it.
 */
async function entryGivenBack() {
  await waitFor(() => expect(history.state ?? {}).not.toHaveProperty('dormduriWindow'));
  await waitFor(() => expect(history.scrollRestoration).not.toBe('manual'));
}

async function leaveWith(password: string) {
  await askToLeave(password);
  await press(deleteCopy.confirm.submit);
}

// Leaving the service (/account/delete).
describe('AccountDeletePageClient', () => {
  beforeEach(() => {
    sessionIs();
    mockForm.mockResolvedValue({ ok: true, data: { takesNote: true } });
  });

  // Each case waits for the return of its question's entry instead of leaving it to the next one.
  afterEach(async () => {
    cleanup();
    await entryGivenBack();
    vi.clearAllMocks();
  });

  it('leaves with the password, cutting a session check first, and says it is done', async () => {
    mockDelete.mockResolvedValue({
      ok: true,
      data: { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-13T00:00:00.000Z' },
    });
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');

    expect(mockDelete).toHaveBeenCalledWith('sample-password');
    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mockDelete.mock.invocationCallOrder[0]!,
    );
    expect(
      screen.getByRole('heading', { level: 1, name: deleteCopy.done.title }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: deleteCopy.done.home }));
    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('sends the reason the member chose with the password', async () => {
    mockDelete.mockResolvedValue({
      ok: true,
      data: { state: 'DEIDENTIFIED_RETAINED', deletedAt: '2026-12-28T00:00:00.000Z' },
    });
    render(<AccountDeletePageClient />);

    await askToLeave('sample-password');
    fireEvent.click(reason(OTHER));
    fireEvent.click(reason(HARD_TO_USE));
    await press(deleteCopy.confirm.submit);

    expect(mockDelete).toHaveBeenCalledExactlyOnceWith('sample-password', 'HARD_TO_USE');
  });

  it('sends no reason once the chosen one is pressed again', async () => {
    mockDelete.mockResolvedValue({ ok: false, status: 500, code: undefined });
    render(<AccountDeletePageClient />);

    await askToLeave('sample-password');
    fireEvent.click(reason(OTHER));
    expect(reason(OTHER)).toBeChecked();
    fireEvent.click(reason(OTHER));
    expect(reason(OTHER)).not.toBeChecked();
    await press(deleteCopy.confirm.submit);

    expect(mockDelete).toHaveBeenCalledExactlyOnceWith('sample-password');
  });

  it('keeps the reason after a wrong password and sends it with the next try', async () => {
    mockDelete.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH',
    });
    render(<AccountDeletePageClient />);

    await askToLeave('wrong-password');
    fireEvent.click(reason(OTHER));
    await press(deleteCopy.confirm.submit);
    expect(question()).toBeNull();
    await entryGivenBack();

    await askToLeave('sample-password');
    expect(reason(OTHER)).toBeChecked();
    await press(deleteCopy.confirm.submit);
    expect(mockDelete).toHaveBeenLastCalledWith('sample-password', 'OTHER');
  });

  it('sends what the member wrote with the reason it was written for', async () => {
    mockDelete.mockResolvedValue({ ok: false, status: 500, code: undefined });
    render(<AccountDeletePageClient />);

    await askToLeave('sample-password');
    expect(noteField()).toBeNull();
    fireEvent.click(reason(OTHER));
    write(' 직접 쓴 글 ');
    await press(deleteCopy.confirm.submit);

    expect(mockDelete).toHaveBeenCalledExactlyOnceWith('sample-password', 'OTHER', '직접 쓴 글');
  });

  it('keeps what was written while another reason is chosen, and does not send it with that one', async () => {
    mockDelete.mockResolvedValue({ ok: false, status: 500, code: undefined });
    render(<AccountDeletePageClient />);

    await askToLeave('sample-password');
    fireEvent.click(reason(OTHER));
    write('직접 쓴 글');
    fireEvent.click(reason(OTHER));
    expect(noteField()).toBeNull();
    fireEvent.click(reason(OTHER));
    expect(noteField()).toHaveValue('직접 쓴 글');
    fireEvent.click(reason(HARD_TO_USE));
    expect(noteField()).toBeNull();
    await press(deleteCopy.confirm.submit);

    expect(mockDelete).toHaveBeenCalledExactlyOnceWith('sample-password', 'HARD_TO_USE');
  });

  it.each([
    ['the service takes no note', { ok: true, data: { takesNote: false } }],
    ['the service does not know the question yet', { ok: false, status: 404, code: undefined }],
    ['the read fails', { ok: false, status: 500, code: undefined }],
  ] as const)('asks for the reason alone when %s', async (_when, answer) => {
    mockForm.mockResolvedValue(answer);
    mockDelete.mockResolvedValue({ ok: false, status: 500, code: undefined });
    render(<AccountDeletePageClient />);

    await askToLeave('sample-password');
    fireEvent.click(reason(OTHER));
    expect(noteField()).toBeNull();
    await press(deleteCopy.confirm.submit);

    expect(mockDelete).toHaveBeenCalledExactlyOnceWith('sample-password', 'OTHER');
  });

  it('asks once more before asking the service, with the focus on the way back', async () => {
    render(<AccountDeletePageClient />);

    await askToLeave('sample-password');

    expect(question()).toHaveAccessibleDescription(deleteCopy.confirm.detail);
    expect(
      within(question()!).getByRole('button', { name: deleteCopy.confirm.cancel }),
    ).toHaveFocus();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it.each([
    ['cancelling', () => press(deleteCopy.confirm.cancel)],
    [
      'Esc',
      async () => {
        await act(async () => {
          fireEvent(question()!, new Event('cancel', { cancelable: true }));
        });
      },
    ],
    [
      'going back',
      async () => {
        await waitFor(() => expect(history.state).toHaveProperty('dormduriWindow'));
        await act(async () => {
          const returned = new Promise((resolve) =>
            window.addEventListener('popstate', resolve, { once: true }),
          );
          history.back();
          await returned;
        });
      },
    ],
  ])('%s keeps the page as it was, with the focus on its button', async (_way, close) => {
    render(<AccountDeletePageClient />);
    await askToLeave('sample-password');

    await close();

    expect(question()).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toHaveValue('sample-password');
    expect(pageButton()).toHaveFocus();
    expect(pageButton()).not.toHaveAttribute('aria-disabled');
  });

  it('sends one request however often the answer is pressed, and the question stays until it is answered', async () => {
    let answer: (value: Awaited<ReturnType<typeof accountApi.deleteAccount>>) => void = () => {};
    mockDelete.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');
    await press(deleteCopy.confirm.submit);
    await press(deleteCopy.confirm.cancel);

    expect(question()).toHaveTextContent(deleteCopy.submitting);
    expect(mockDelete).toHaveBeenCalledTimes(1);

    await act(async () => answer({ ok: false, status: 500, code: undefined }));

    expect(question()).toBeNull();
    expect(screen.getByRole('alert')).toHaveFocus();
  });

  it.each([
    ['the session ended', { status: 401, code: undefined }, loginPathFor(accountPaths.delete)],
    [
      'the account was restricted',
      { status: 403, code: 'AUTH_ACCOUNT_RESTRICTED' },
      RESTRICTED_PATH,
    ],
  ])(
    'goes to another page when %s meanwhile, with the question up until that page comes',
    async (_why, refusal, to) => {
      mockDelete.mockResolvedValue({ ok: false, ...refusal });
      render(<AccountDeletePageClient />);

      await leaveWith('sample-password');

      expect(mockReplace).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith(to);
      expect(question()).toHaveTextContent(deleteCopy.submitting);
    },
  );

  it('asks for the password before opening the question', async () => {
    render(<AccountDeletePageClient />);

    await askToLeave('');

    expect(question()).toBeNull();
    expect(mockDelete).not.toHaveBeenCalled();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toHaveFocus();
  });

  it('says a wrong password at the field', async () => {
    mockDelete.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH',
    });
    render(<AccountDeletePageClient />);

    await leaveWith('wrong-password');

    expect(question()).toBeNull();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toHaveAccessibleDescription(
      expect.stringContaining(deleteCopy.wrongPassword),
    );
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toHaveFocus();
  });

  it('says the season is why and turns the field and the button off when the service answers 409', async () => {
    mockDelete.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION',
    });
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');

    expect(screen.getByRole('alert')).toHaveTextContent(deleteCopy.seasonBlocked.title);
    expect(screen.getByRole('alert')).toHaveFocus();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeDisabled();
    expect(screen.getByRole('button', { name: deleteCopy.submit })).toBeDisabled();
  });

  it('says an operator check account cannot leave and turns the field and the button off (403)', async () => {
    mockDelete.mockResolvedValue({
      ok: false,
      status: 403,
      code: 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED',
    });
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');

    const box = screen.getByRole('alert');
    expect(box).toHaveTextContent(deleteCopy.synthetic.title);
    expect(box).toHaveFocus();
    expect(screen.getByLabelText(deleteCopy.passwordLabel)).toBeDisabled();
    expect(screen.getByRole('button', { name: deleteCopy.submit })).toBeDisabled();
  });

  it('says it is done when an earlier request already removed the account', async () => {
    mockDelete.mockResolvedValue({ ok: false, status: 409, code: 'ACCOUNT_ALREADY_DELETED' });
    render(<AccountDeletePageClient />);

    await leaveWith('sample-password');

    expect(
      screen.getByRole('heading', { level: 1, name: deleteCopy.done.title }),
    ).toBeInTheDocument();
  });

  it('keeps the question until the login page takes over when a late check says signed out', async () => {
    const { rerender } = render(<AccountDeletePageClient />);
    await askToLeave('sample-password');

    mockSession.mockReturnValue({
      user: null,
      status: 'unauthenticated',
      isLoading: false,
      reconsentRequired: false,
      resume: vi.fn(),
      cancel,
    });
    rerender(<AccountDeletePageClient />);

    expect(mockReplace).toHaveBeenCalledWith(loginPathFor(accountPaths.delete));
    await press(deleteCopy.confirm.cancel);
    await press(deleteCopy.confirm.submit);
    expect(question()).toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('stays open to a member who owes reconsent (AU-R156)', () => {
    sessionIs({ reconsentRequired: true });
    render(<AccountDeletePageClient />);

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: deleteCopy.title })).toBeInTheDocument();
  });
});
