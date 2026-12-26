import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_ACTIVITY_HEADER } from '@/bff/session-activity';
import {
  CLOCK_CHECK_MS,
  IDLE_TIMEOUT_MS,
  SessionEndNotice,
} from '@/screens/console/SessionEndNotice';
import {
  approvedDisclosureRequest,
  chatDisclosure,
  identityDisclosureRequest,
  OFFICER_ID,
  RETENTION_NOW,
} from '@/ui/__stories__/retention-fixtures';
import { SESSION_CLOSED_EVENT } from '@/client/bff-client';
import type { DisclosureRequest } from './disclosure-request';
import { RetentionRequestsScreen } from './RetentionRequestsScreen';

// An ended session takes what was opened off the screen (operator-access OA-R11, OA-R3) and nothing else: the page is not
// read again, because an ended session would turn it into the login page.

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => search.params,
  usePathname: () => '/retention/requests',
}));
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

const HOURS = 3_600_000;
const SECRET = '네, 그럼 내일 다시 이야기해요.';
const fetchMock = vi.fn<typeof fetch>();

/** An answer of the API: it counts as activity. */
function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', [SESSION_ACTIVITY_HEADER]: '1' },
  });
}

/** The shell and the screen of the page; without a request, another page of the console. */
function view(
  selected: DisclosureRequest | null,
  absoluteRemainingMs = 8 * HOURS,
  requests: readonly DisclosureRequest[] = selected ? [selected] : [],
) {
  return (
    <>
      <SessionEndNotice
        idleRemainingMs={IDLE_TIMEOUT_MS}
        absoluteRemainingMs={absoluteRemainingMs}
      />
      {selected ? (
        <RetentionRequestsScreen
          requests={requests}
          selected={selected}
          accounts={null}
          self={{ id: OFFICER_ID, displayName: '보존 담당 운영자' }}
          canRequest
          canApprove={false}
          status={null}
          nextPage={null}
          renderedAt={RETENTION_NOW}
        />
      ) : null}
    </>
  );
}

const settle = () => act(async () => vi.advanceTimersByTimeAsync(0));

async function openOnce() {
  fireEvent.click(screen.getByRole('button', { name: '보존 정보 열기' }));
  fireEvent.click(
    within(screen.getByRole('alertdialog', { name: '보존 정보 열기' })).getByRole('button', {
      name: '열기',
    }),
  );
  await settle();
}

const result = () => screen.queryByRole('region', { name: /^열람 결과 ·/u });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  fetchMock.mockReset();
  router.push.mockReset();
  router.replace.mockReset();
  router.refresh.mockReset();
  search.params = new URLSearchParams();
  vi.unstubAllGlobals();
});

describe('RetentionRequestsScreen after the session ended', () => {
  it('says over the result that reading does not keep it', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    render(view(approvedDisclosureRequest));
    await openOnce();

    expect(within(result()!).getByRole('status')).toHaveTextContent(
      '읽기만 해도 이 창에서 15분이 지나면 접속이 끝나 결과가 사라집니다.',
    );
  });

  const ends: Array<[string, number, () => void, string]> = [
    [
      '15 minutes without activity',
      8 * HOURS,
      () => vi.advanceTimersByTime(IDLE_TIMEOUT_MS),
      '15분 동안 활동이 없어 접속이 끝나 열람 결과를 화면에서 지웠습니다.',
    ],
    [
      '8 hours after the login',
      5 * 60_000,
      () => vi.advanceTimersByTime(5 * 60_000),
      '로그인한 지 8시간이 지나 접속이 끝나 열람 결과를 화면에서 지웠습니다.',
    ],
    [
      'an end the API knows of',
      8 * HOURS,
      () => window.dispatchEvent(new Event(SESSION_CLOSED_EVENT)),
      '접속이 끝나 열람 결과를 화면에서 지웠습니다.',
    ],
  ];

  it.each(ends)(
    'takes only the result away after %s and says why in its place',
    async (_, absoluteRemainingMs, end, words) => {
      fetchMock.mockResolvedValue(respond(200, chatDisclosure));
      const requests = [approvedDisclosureRequest, identityDisclosureRequest];
      render(view(approvedDisclosureRequest, absoluteRemainingMs, requests));
      await openOnce();
      expect(result()).toHaveTextContent(SECRET);
      // The tab remembers this request from the case before, so the first render read the page again.
      router.refresh.mockReset();

      act(end);

      expect(result()).toBeNull();
      expect(document.body).not.toHaveTextContent(SECRET);
      const removed = screen.getByRole('region', { name: '열람 결과를 지웠습니다' });
      expect(removed).toHaveTextContent(words);
      expect(removed).toHaveTextContent('이미 연 요청이라 다시 보려면 새로 요청하세요.');
      expect(within(removed).getByRole('heading')).toHaveFocus();
      // The page stays as it was: reading it again would leave for the login page.
      expect(router.refresh).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
      expect(
        within(screen.getByRole('list', { name: '요청 목록' })).getByText('열람함'),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '보존 정보 열기' })).toBeNull();
    },
  );

  it('keeps the result while the session lives and asks nothing about one it took away', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    render(view(approvedDisclosureRequest));
    await openOnce();
    act(() => void vi.advanceTimersByTime(IDLE_TIMEOUT_MS - 1));
    expect(result()).toHaveTextContent(SECRET);
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(true);

    act(() => void vi.advanceTimersByTime(1));

    expect(result()).toBeNull();
    expect(unload()).toBe(false);
  });

  it('does not bring a result back when activity clears the shell notice', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    render(view(approvedDisclosureRequest));
    await openOnce();
    act(() => void vi.advanceTimersByTime(IDLE_TIMEOUT_MS));
    act(() => void window.dispatchEvent(new Event('backoffice:session-activity')));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(result()).toBeNull();
    expect(screen.getByRole('region', { name: '열람 결과를 지웠습니다' })).toBeInTheDocument();
  });

  it('shows no result whose answer comes after the end of the session', async () => {
    let answer = (_: Response) => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(view(approvedDisclosureRequest, 60_000));
    await openOnce();
    act(() => void vi.advanceTimersByTime(60_000));
    await act(async () => answer(respond(200, chatDisclosure)));
    await settle();

    expect(document.body).not.toHaveTextContent(SECRET);
    expect(screen.getByRole('region', { name: '열람 결과를 지웠습니다' })).toBeInTheDocument();
  });

  it('shows no result when a late answer and the 8 hour end reach the page in one render', async () => {
    let answer = (_: Response) => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(view(approvedDisclosureRequest, 60_000));
    await openOnce();
    act(() => void vi.advanceTimersByTime(60_000));
    // The answer counts as activity, and the timers it starts run before the page is drawn again.
    await act(async () => {
      answer(respond(200, chatDisclosure));
      await vi.advanceTimersByTimeAsync(0);
    });
    await settle();

    expect(document.body).not.toHaveTextContent(SECRET);
    expect(screen.getByRole('region', { name: '열람 결과를 지웠습니다' })).toBeInTheDocument();
  });

  it('shows a result opened after a new login in another window took the 8 hour end away', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    const { rerender } = render(view(approvedDisclosureRequest, 60_000));
    act(() => void vi.advanceTimersByTime(60_000));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    rerender(view(approvedDisclosureRequest, 8 * HOURS));
    await openOnce();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(result()).toHaveTextContent(SECRET);
  });

  // The API may still open it when the operator logged in again in another window: the approval would be used up and its
  // result taken away at once.
  it.each(ends)(
    'opens nothing after %s and says what to do',
    async (_, absoluteRemainingMs, end) => {
      render(view(approvedDisclosureRequest, absoluteRemainingMs));
      fireEvent.click(screen.getByRole('button', { name: '보존 정보 열기' }));
      const dialog = screen.getByRole('alertdialog', { name: '보존 정보 열기' });
      act(end);

      const words = '접속이 끝나 지금은 열 수 없습니다. 다시 로그인한 뒤 여세요.';
      expect(dialog).toHaveTextContent(words);
      expect(within(dialog).getByRole('button', { name: '열기' })).toBeDisabled();
      fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
      expect(screen.getByRole('region', { name: /^보존 정보 열람/u })).toHaveTextContent(words);
      expect(screen.getByRole('button', { name: '보존 정보 열기' })).toBeDisabled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('says it once when the opening itself finds the session gone', async () => {
    fetchMock.mockImplementation(async () => respond(401, { error: { code: 'session_required' } }));
    render(view(approvedDisclosureRequest));
    await openOnce();

    const dialog = screen.getByRole('alertdialog', { name: '보존 정보 열기' });
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      '접속이 끝나 지금은 열 수 없습니다.',
    );
    expect(within(dialog).queryByText('다시 로그인하세요.')).toBeNull();
    expect(within(dialog).getByRole('button', { name: '열기' })).toBeDisabled();
  });

  it('opens nothing past the 8 hours either when the 15 minutes ran out first', () => {
    render(view(approvedDisclosureRequest, IDLE_TIMEOUT_MS + 5 * 60_000));
    act(() => void vi.advanceTimersByTime(IDLE_TIMEOUT_MS));
    act(() => void vi.advanceTimersByTime(5 * 60_000));

    expect(screen.getByRole('button', { name: '보존 정보 열기' })).toBeDisabled();
  });

  it.each(ends)('opens nothing on a screen entered after %s', (_, absoluteRemainingMs, end) => {
    const { rerender } = render(view(null, absoluteRemainingMs, []));
    act(end);
    // The shell stays over a move to another page, and its notice with it.
    rerender(view(approvedDisclosureRequest, absoluteRemainingMs));

    expect(screen.getByRole('link', { name: '다시 로그인' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '보존 정보 열기' })).toBeDisabled();
  });

  it('opens again after the page is read again within the session', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    const { rerender } = render(view(approvedDisclosureRequest));
    act(() => void vi.advanceTimersByTime(IDLE_TIMEOUT_MS));
    expect(screen.getByRole('button', { name: '보존 정보 열기' })).toBeDisabled();
    rerender(view(approvedDisclosureRequest, 7 * HOURS));
    await openOnce();

    expect(result()).toHaveTextContent(SECRET);
  });

  it('takes the result away soon after the computer wakes, when the timers stood still in its sleep', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    render(view(approvedDisclosureRequest));
    await openOnce();
    vi.setSystemTime(Date.now() + IDLE_TIMEOUT_MS);
    act(() => void vi.advanceTimersByTime(CLOCK_CHECK_MS));

    expect(result()).toBeNull();
    expect(screen.getByRole('region', { name: '열람 결과를 지웠습니다' })).toBeInTheDocument();
  });
});

describe('RetentionRequestsScreen opening that succeeds after another choice', () => {
  // The late answer draws the opened request as opened. Reading the page again is not needed for that, and after the end of
  // the session it would replace the screen by the login page.
  it.each([
    ['within the session', () => {}],
    [
      'after the login ended in another window',
      () => void window.dispatchEvent(new Event(SESSION_CLOSED_EVENT)),
    ],
    ['after the 8 hours', () => void vi.advanceTimersByTime(60_000)],
  ])('reads nothing again %s', async (_, end) => {
    const first = { ...approvedDisclosureRequest, id: crypto.randomUUID() };
    const other = { ...identityDisclosureRequest, id: crypto.randomUUID() };
    let answer = (_: Response) => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const requests = [first, other];
    const { rerender } = render(view(first, 60_000, requests));
    await openOnce();
    rerender(view(other, 60_000, requests));
    act(end);
    await act(async () =>
      answer(respond(200, { ...chatDisclosure, requestId: first.id, openedAt: RETENTION_NOW })),
    );
    await settle();

    expect(router.refresh).not.toHaveBeenCalled();
    expect(result()).toBeNull();
    expect(document.body).not.toHaveTextContent(SECRET);
    const [row] = within(screen.getByRole('list', { name: '요청 목록' })).getAllByRole('button');
    expect(row).toHaveTextContent('열람함');
  });
});

describe('RetentionRequestsScreen opening that fails after another choice', () => {
  // The browser of these requests is the one the opened request came from, so the ids are not those opened above.
  const first = { ...approvedDisclosureRequest, id: '9a3b2c1d-0000-4000-8000-0000000000e1' };
  const other = { ...approvedDisclosureRequest, id: '9a3b2c1d-0000-4000-8000-0000000000e2' };

  it.each([
    [500, 'internal_error', 1],
    [409, 'conflict', 1],
    // Nothing was opened, so there is nothing to read again.
    [403, 'permission_denied', 0],
  ])('puts no words of %d %s on the request chosen meanwhile', async (status, code, reads) => {
    let answer = (_: Response) => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const requests = [first, other];
    const { rerender } = render(view(first, 8 * HOURS, requests));
    await openOnce();
    search.params = new URLSearchParams({ request: other.id });
    rerender(view(other, 8 * HOURS, requests));
    await act(async () => answer(respond(status, { error: { code } })));
    await settle();

    const detail = screen.getByRole('region', { name: /^보존 정보 열람/u });
    expect(within(detail).queryByRole('alert')).toBeNull();
    expect(within(detail).queryByText(/열지 못했습니다/u)).toBeNull();
    // The operator is told which request it was, and stays on the one chosen since.
    expect(screen.getByRole('alert')).toHaveTextContent('요청 9a3b2c1d을(를) 열지 못했습니다.');
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalledTimes(reads);
  });

  it('puts no words of a failed cancel on the request chosen meanwhile', async () => {
    let answer = (_: Response) => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const waiting = { ...identityDisclosureRequest, id: '9a3b2c1d-0000-4000-8000-0000000000e3' };
    const requests = [waiting, other];
    const { rerender } = render(view(waiting, 8 * HOURS, requests));
    fireEvent.click(screen.getByRole('button', { name: '요청 취소' }));
    await settle();
    rerender(view(other, 8 * HOURS, requests));
    await act(async () => answer(respond(409, { error: { code: 'conflict' } })));
    await settle();

    const detail = screen.getByRole('region', { name: /^보존 정보 열람/u });
    expect(within(detail).queryByRole('alert')).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('요청 9a3b2c1d을(를) 처리하지 못했습니다.');
  });
});
