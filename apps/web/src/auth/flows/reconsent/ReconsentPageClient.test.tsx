import type { LegalPendingConsent } from '@repo/legal-contract';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi, reconsentApi } from '@/auth/api';
import { leaveFor, leaveForLanding, useAuthSession } from '@/auth/hooks';
import { requestCopy } from '@/screens/auth';
import { reconsentCopy } from '@/screens/auth/reconsent';
import { sessionRecoveryCopy } from '@/screens/auth/session-recovery';
import ReconsentPageClient from './ReconsentPageClient';

const mockReplace = vi.fn();
const search = { next: null as string | null };

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search.next ? { next: search.next } : {}),
}));

vi.mock('next/image', () => ({
  default: (props: ImgHTMLAttributes<HTMLImageElement>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={props.alt} />
  ),
  getImageProps: ({ alt }: { alt: string }) => ({ props: { src: '/x.png', alt } }),
}));

vi.mock('@/auth/hooks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/auth/hooks')>();
  return { ...actual, useAuthSession: vi.fn(), leaveFor: vi.fn(), leaveForLanding: vi.fn() };
});

vi.mock('@/auth/api', () => ({
  authApi: { logout: vi.fn() },
  reconsentApi: { getPending: vi.fn(), record: vi.fn() },
}));

const mockSession = vi.mocked(useAuthSession);
const mockPending = vi.mocked(reconsentApi.getPending);
const mockRecord = vi.mocked(reconsentApi.record);
const mockLogout = vi.mocked(authApi.logout);
const mockLeave = vi.mocked(leaveFor);
const mockLeaveForLanding = vi.mocked(leaveForLanding);
const cancel = vi.fn();

function sessionIs(status: ReturnType<typeof useAuthSession>['status']) {
  mockSession.mockReturnValue({
    user: null,
    status,
    isLoading: status === 'loading',
    code: status === 'unavailable' ? 'AUTH_SESSION_UNAVAILABLE' : undefined,
    reconsentRequired: status === 'authenticated',
    retry: vi.fn(),
    cancel,
  });
}

function owed(kind: LegalPendingConsent['kind'], title: string, version = '2027-01-15') {
  return {
    kind,
    document: {
      id: `${kind.toLowerCase()}-${version}`,
      kind,
      version,
      title,
      effectiveAt: `${version}T00:00:00+09:00`,
      lastModifiedAt: `${version}T00:00:00+09:00`,
      summaryItems: [],
      sections: [{ type: 'paragraph' as const, text: '본문' }],
    },
  } satisfies LegalPendingConsent;
}

const terms = owed('TERMS_OF_SERVICE', '돔두리 이용약관');
const collection = owed('PERSONAL_DATA_COLLECTION_USE_CONSENT', '개인정보 수집·이용 동의');

async function checkAll(...consents: LegalPendingConsent[]) {
  for (const { document } of consents) {
    fireEvent.click(
      await screen.findByRole('checkbox', { name: reconsentCopy.agree(document.title) }),
    );
  }
}

const submit = () => screen.getByRole('button', { name: reconsentCopy.submit });

// The reconsent page (AU-R156): agree and go on, or only log out or leave.
describe('ReconsentPageClient', () => {
  beforeEach(() => {
    search.next = null;
    sessionIs('authenticated');
    mockPending.mockResolvedValue({ ok: true, data: [terms, collection] });
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('says that the connection is slow once the documents are read for five seconds', () => {
    vi.useFakeTimers();
    mockPending.mockReturnValue(new Promise(() => undefined));
    render(<ReconsentPageClient />);
    act(() => vi.advanceTimersByTime(4_999));
    expect(screen.queryByText(/시간이 걸리고 있어요/u)).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByText('동의할 문서를 불러오는 데 시간이 걸리고 있어요.')).toBeVisible();
  });

  it('records every version shown once all are checked, then goes on to the address it came from', async () => {
    search.next = '/main';
    mockRecord.mockResolvedValue({ ok: true, data: [] });
    render(<ReconsentPageClient />);

    await checkAll(terms, collection);
    await act(async () => {
      fireEvent.click(submit());
    });

    expect(mockRecord).toHaveBeenCalledWith([terms.document.id, collection.document.id]);
    expect(mockLeave).toHaveBeenCalledWith('/main');
  });

  it('does not go on without every box checked', async () => {
    render(<ReconsentPageClient />);

    await checkAll(terms);
    fireEvent.click(submit());

    expect(mockRecord).not.toHaveBeenCalled();
    expect(mockLeave).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('goes on to the arrival screen at once when nothing is owed', async () => {
    mockPending.mockResolvedValue({ ok: true, data: [] });
    render(<ReconsentPageClient />);

    await waitFor(() => expect(mockLeave).toHaveBeenCalledWith('/account'));
  });

  it('reads the documents again when a version changed, keeping the box of the one that stayed (LB-R11)', async () => {
    const newTerms = owed('TERMS_OF_SERVICE', '돔두리 이용약관', '2027-02-01');
    mockRecord.mockResolvedValue({ ok: false, status: 409, code: 'LEGAL_CONSENT_STALE' });
    render(<ReconsentPageClient />);
    await checkAll(terms, collection);
    mockPending.mockResolvedValue({ ok: true, data: [newTerms, collection] });

    await act(async () => {
      fireEvent.click(submit());
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(reconsentCopy.stale.title);
    await waitFor(() => expect(mockPending).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen.getByRole('checkbox', { name: reconsentCopy.agree(newTerms.document.title) }),
      ).not.toBeChecked(),
    );
    expect(
      screen.getByRole('checkbox', { name: reconsentCopy.agree(collection.document.title) }),
    ).toBeChecked();
    expect(mockLeave).not.toHaveBeenCalled();
  });

  it('keeps the boxes and the button busy until a changed version is read again', async () => {
    let answerAgain: (
      answer: Awaited<ReturnType<typeof reconsentApi.getPending>>,
    ) => void = () => {};
    mockRecord.mockResolvedValue({ ok: false, status: 409, code: 'LEGAL_CONSENT_STALE' });
    render(<ReconsentPageClient />);
    await checkAll(terms, collection);
    mockPending.mockReturnValueOnce(new Promise((resolve) => (answerAgain = resolve)));

    await act(async () => {
      fireEvent.click(submit());
    });
    await act(async () => {
      fireEvent.click(submit());
    });

    expect(mockRecord).toHaveBeenCalledTimes(1);
    const box = screen.getByRole('checkbox', {
      name: reconsentCopy.agree(collection.document.title),
    });
    expect(box).toBeDisabled();

    await act(async () => {
      answerAgain({ ok: true, data: [terms, collection] });
    });

    expect(box).toBeEnabled();
    expect(box).toBeChecked();
  });

  // The session check renews the 15-minute access cookie, so the documents wait for it (AU-R76).
  it('reads the documents only once the session check said signed in', async () => {
    sessionIs('loading');
    const { rerender } = render(<ReconsentPageClient />);
    expect(mockPending).not.toHaveBeenCalled();

    sessionIs('authenticated');
    rerender(<ReconsentPageClient />);

    await waitFor(() => expect(mockPending).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole('checkbox', { name: reconsentCopy.agree(terms.document.title) }),
    ).toBeInTheDocument();
  });

  it('sends a member whose session ended to the login, which comes back to the address', async () => {
    search.next = '/main';
    mockPending.mockResolvedValue({ ok: false, status: 401, code: 'UNAUTHENTICATED' });
    render(<ReconsentPageClient />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/login?next=%2Fmain'));
  });

  it('says the request failed and keeps the boxes for another try', async () => {
    mockRecord.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<ReconsentPageClient />);
    await checkAll(terms, collection);

    await act(async () => {
      fireEvent.click(submit());
    });

    expect(screen.getByRole('alert')).toHaveTextContent(requestCopy.network);
    expect(
      screen.getByRole('checkbox', { name: reconsentCopy.agree(terms.document.title) }),
    ).toBeChecked();
  });

  it('logs out through the auth client, cutting a session check first, and leaves for the landing', async () => {
    mockLogout.mockResolvedValue({ success: true });
    render(<ReconsentPageClient />);

    const logout = await screen.findByRole('button', { name: reconsentCopy.logout });
    await act(async () => {
      fireEvent.click(logout);
    });

    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(
      mockLogout.mock.invocationCallOrder[0]!,
    );
    expect(mockLeaveForLanding).toHaveBeenCalledTimes(1);
  });

  it('shows the recovery screen when the session could not be confirmed', () => {
    sessionIs('unavailable');
    render(<ReconsentPageClient />);

    expect(screen.queryByRole('button', { name: reconsentCopy.submit })).toBeNull();
    expect(mockPending).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: sessionRecoveryCopy.retry })).toBeInTheDocument();
  });
});
