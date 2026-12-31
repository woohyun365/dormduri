import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approvedDisclosureRequest,
  chatDisclosure,
  disclosureRequest,
  identityDisclosureRequest,
  OFFICER_ID,
  RETENTION_NOW,
} from '@/ui/__stories__/retention-fixtures';
import { OWNER_ID } from '@/ui/__stories__/fixtures';
import type { DisclosureRequest } from './disclosure-request';
import { RetentionRequestsScreen } from './RetentionRequestsScreen';

// 열람 요청 (operator-access OA-R11): the approver decides with codes, the requester opens an approved request once, and
// what was opened stays in the component: a move away asks first, and the words of a failed opening come from the
// request read again after it.

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => search.params,
}));
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => browser);

const OWNER = { id: OWNER_ID, displayName: '시험 운영자' };
const OFFICER = { id: OFFICER_ID, displayName: '보존 담당 운영자' };
const fetchMock = vi.fn<typeof fetch>();

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function view(
  selected: DisclosureRequest,
  as: 'approver' | 'officer',
  requests: readonly DisclosureRequest[] = [selected],
) {
  return (
    <RetentionRequestsScreen
      requests={requests}
      selected={selected}
      accounts={null}
      self={as === 'approver' ? OWNER : OFFICER}
      canRequest={as === 'officer'}
      canApprove={as === 'approver'}
      status={null}
      nextPage={null}
      renderedAt={RETENTION_NOW}
    />
  );
}

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    url,
    init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  ]);

/** Opens the confirmation and confirms it. */
async function openOnce() {
  await userEvent.click(screen.getByRole('button', { name: '보존 정보 열기' }));
  const dialog = screen.getByRole('alertdialog', { name: '보존 정보 열기' });
  expect(dialog).toHaveTextContent(
    '한 번만 열 수 있습니다. 새로고침하거나 이 화면을 벗어나면 다시 볼 수 없습니다.',
  );
  await userEvent.click(within(dialog).getByRole('button', { name: '열기' }));
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  router.push.mockReset();
  router.replace.mockReset();
  router.refresh.mockReset();
  search.params = new URLSearchParams();
  browser.startAuthentication.mockReset();
  vi.unstubAllGlobals();
});

/** Stands for the Navigation API, which jsdom lacks. `back` tells whether the browser's back was stopped. */
function browserHistory() {
  const back = (key: string, cancelable = true) => {
    const event = Object.assign(new Event('navigate', { cancelable }), {
      navigationType: 'traverse',
      destination: { key, sameDocument: true },
    });
    navigation.dispatchEvent(event);
    return event.defaultPrevented;
  };
  // A move the page asks for sends the same event, before it is committed.
  const traverseTo = vi.fn((key: string) => {
    const moved = back(key) ? Promise.reject(new Error('stopped')) : Promise.resolve();
    return { committed: moved, finished: moved };
  });
  const navigation = Object.assign(new EventTarget(), { traverseTo });
  vi.stubGlobal('navigation', navigation);
  return { traverseTo, back };
}

describe('RetentionRequestsScreen decision', () => {
  it('shows the kinds and counts to the approver, who approves the digest shown', async () => {
    fetchMock.mockResolvedValue(respond(200, { request: approvedDisclosureRequest }));
    render(view(disclosureRequest, 'approver'));
    const region = screen.getByRole('region', { name: /^보존 정보 열람/u });
    expect(region).toHaveTextContent('채팅 메시지 2건, 매칭 기록 1건');
    expect(region).toHaveTextContent('2026-수사협조-0147');
    expect(within(region).queryByRole('button', { name: '보존 정보 열기' })).toBeNull();
    await userEvent.click(within(region).getByRole('button', { name: '승인' }));
    expect(await screen.findByText('요청을 승인했습니다.')).toBeInTheDocument();
    expect(calls()).toEqual([
      [
        `/api/retention/requests/${disclosureRequest.id}/approve`,
        { contentDigest: disclosureRequest.contentDigest },
      ],
    ]);
    expect(router.replace).toHaveBeenCalledWith(
      `/retention/requests?request=${disclosureRequest.id}`,
      { scroll: false },
    );
    // The decision area waits for the page to read the request again.
    expect(within(region).getByRole('button', { name: '승인' })).toBeDisabled();
  });

  it('rejects with a code only, and asks for one', async () => {
    fetchMock.mockResolvedValue(respond(200, { request: disclosureRequest }));
    render(view(disclosureRequest, 'approver'));
    await userEvent.click(screen.getByRole('button', { name: '거절' }));
    expect(screen.getByRole('alert')).toHaveTextContent('거절 사유를 고르세요.');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.selectOptions(
      screen.getByLabelText('거절 사유(거절할 때 필수)'),
      '대상이 너무 넓음',
    );
    await userEvent.click(screen.getByRole('button', { name: '거절' }));
    expect(await screen.findByText('요청을 거절했습니다.')).toBeInTheDocument();
    expect(calls()).toEqual([
      [
        `/api/retention/requests/${disclosureRequest.id}/reject`,
        { contentDigest: disclosureRequest.contentDigest, reason: 'TARGET_TOO_BROAD' },
      ],
    ]);
  });

  it('offers the one approver no reject of their own request and says what is recorded', () => {
    render(view({ ...disclosureRequest, requestedByAccountId: OWNER_ID }, 'approver'));
    const form = screen.getByRole('form', { name: /결정$/u });
    expect(form).toHaveTextContent('근거 문서 번호가 승인 사유로 남고');
    expect(within(form).queryByRole('button', { name: '거절' })).toBeNull();
    expect(within(form).queryByRole('combobox')).toBeNull();
  });

  it('gives the requester the cancel of a waiting request and no decision', async () => {
    fetchMock.mockResolvedValue(respond(200, { request: disclosureRequest }));
    render(view(disclosureRequest, 'officer'));
    expect(screen.queryByRole('button', { name: '승인' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: '요청 취소' }));
    expect(await screen.findByText('요청을 취소했습니다.')).toBeInTheDocument();
    expect(calls()).toEqual([
      [`/api/retention/requests/${disclosureRequest.id}/cancel`, undefined],
    ]);
  });

  it.each([
    ['approver', '승인'],
    ['officer', '요청 취소'],
  ] as const)(
    'reads a refused request again and says when its decision time has passed (%s)',
    async (as, action) => {
      const shown = render(view(disclosureRequest, as));
      fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
      await userEvent.click(screen.getByRole('button', { name: action }));
      // Someone else may have decided it: only the request read again tells.
      expect(await screen.findByRole('alert')).toHaveTextContent(/^이미 처리됐거나/u);
      // The filter may not list it any more, so the page read again is asked for this request.
      expect(router.replace).toHaveBeenCalledExactlyOnceWith(
        `/retention/requests?request=${disclosureRequest.id}`,
        { scroll: false },
      );
      shown.rerender(
        view({ ...disclosureRequest, status: 'EXPIRED', closedAt: RETENTION_NOW }, as),
      );
      expect(screen.getByRole('alert')).toHaveTextContent(/^결정 기한이 지나 만료된 요청입니다\./u);
      expect(screen.queryByRole('button', { name: action })).toBeNull();
    },
  );

  it('keeps the common words when someone else decided first, or for another failure', async () => {
    const shown = render(view(disclosureRequest, 'approver'));
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    await userEvent.click(screen.getByRole('button', { name: '승인' }));
    await screen.findByRole('alert');
    shown.rerender(view({ ...disclosureRequest, status: 'REJECTED' }, 'approver'));
    expect(screen.getByRole('alert')).toHaveTextContent(/^이미 처리됐거나/u);
    shown.unmount();
    router.replace.mockReset();

    const other = render(view(disclosureRequest, 'approver'));
    fetchMock.mockResolvedValueOnce(respond(500, { error: { code: 'internal_error' } }));
    await userEvent.click(screen.getByRole('button', { name: '승인' }));
    await screen.findByRole('alert');
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(
      `/retention/requests?request=${disclosureRequest.id}`,
      { scroll: false },
    );
    other.rerender(view({ ...disclosureRequest, status: 'EXPIRED' }, 'approver'));
    expect(screen.getByRole('alert')).toHaveTextContent(/^처리하지 못했습니다\./u);
  });
});

describe('RetentionRequestsScreen opening', () => {
  it('opens once after a confirmation and shows values, watermark and what did not open', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    render(view(approvedDisclosureRequest, 'officer'));
    await openOnce();
    const result = await screen.findByRole('region', { name: /^열람 결과/u });
    expect(calls()).toEqual([
      [`/api/retention/requests/${approvedDisclosureRequest.id}/open`, undefined],
    ]);
    await waitFor(() => expect(within(result).getByRole('heading', { level: 2 })).toHaveFocus());
    expect(result).toHaveTextContent('네, 그럼 내일 다시 이야기해요.');
    expect(result).toHaveTextContent('열지 못한 대상 1건');
    expect(result).toHaveTextContent('열람 보존 담당 운영자 · 2026-11-24 10:00:04 KST');
    const marks = result.querySelectorAll('[data-watermark]');
    expect(marks).toHaveLength(chatDisclosure.vaultObjects.length);
    for (const mark of marks) {
      expect(mark).toHaveTextContent('보존 담당 운영자 · 2026-11-24 10:00:04 KST');
    }
    expect(window.location.href).not.toContain('open');
    expect(window.sessionStorage).toHaveLength(0);
    expect(window.localStorage).toHaveLength(0);
    // The screen marks the request opened itself: reading the page again could fail and take the result with it.
    expect(screen.queryByRole('button', { name: '보존 정보 열기' })).toBeNull();
    expect(
      within(screen.getByRole('region', { name: /^보존 정보 열람/u })).getByText('열람함'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: '요청 목록' })).getByText('열람함'),
    ).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('reads the page again when the browser brings back one from before the opening', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    const { unmount } = render(view(approvedDisclosureRequest, 'officer'));
    await openOnce();
    await screen.findByRole('region', { name: /^열람 결과/u });
    unmount();
    router.refresh.mockReset();
    const { rerender } = render(view(approvedDisclosureRequest, 'officer'));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    rerender(
      view({ ...approvedDisclosureRequest, consumedAt: chatDisclosure.openedAt }, 'officer'),
    );
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('marks a long message all the way down', async () => {
    const [message] = chatDisclosure.vaultObjects;
    const long = { ...message!, payload: { ...message!.payload, body: '가'.repeat(2000) } };
    fetchMock.mockResolvedValue(respond(200, { ...chatDisclosure, vaultObjects: [long] }));
    render(view(approvedDisclosureRequest, 'officer'));
    await openOnce();
    const result = await screen.findByRole('region', { name: /^열람 결과/u });
    const mark = result.querySelector('[data-watermark]')!;
    expect(mark.children.length).toBeGreaterThanOrEqual(6);
  });

  it('asks before a reload, a link or another request takes the result away', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    const requests = [approvedDisclosureRequest, identityDisclosureRequest];
    const { rerender } = render(view(approvedDisclosureRequest, 'officer', requests));
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    await openOnce();
    await screen.findByRole('region', { name: /^열람 결과/u });
    expect(unload()).toBe(true);

    await userEvent.click(screen.getByRole('link', { name: '거절' }));
    expect(screen.getByRole('alertdialog', { name: '열람 결과를 닫습니다' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(screen.getByRole('region', { name: /^열람 결과/u })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /식별 정보 1건/u }));
    expect(router.push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '결과를 버리고 떠나기' }));
    expect(router.push).toHaveBeenCalledWith(
      `/retention/requests?request=${identityDisclosureRequest.id}`,
    );
    rerender(view(identityDisclosureRequest, 'officer', requests));
    expect(screen.queryByRole('region', { name: /^열람 결과/u })).toBeNull();
    expect(unload()).toBe(false);
  });

  it("asks before the browser's back takes the result away, and goes back when told to", async () => {
    const { traverseTo, back } = browserHistory();
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    render(view(approvedDisclosureRequest, 'officer'));
    expect(back('before')).toBe(false);
    await openOnce();
    await screen.findByRole('region', { name: /^열람 결과/u });

    act(() => expect(back('before')).toBe(true));
    const dialog = screen.getByRole('alertdialog', { name: '열람 결과를 닫습니다' });
    await userEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(screen.getByRole('region', { name: /^열람 결과/u })).toBeInTheDocument();
    expect(traverseTo).not.toHaveBeenCalled();

    act(() => expect(back('before')).toBe(true));
    await userEvent.click(screen.getByRole('button', { name: '결과를 버리고 떠나기' }));
    expect(traverseTo).toHaveBeenCalledExactlyOnceWith('before');
    // The move the operator confirmed goes through.
    await expect(traverseTo.mock.results[0]?.value.committed).resolves.toBeUndefined();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    // One the browser does not let a page stop raises no question it could not keep.
    expect(back('elsewhere', false)).toBe(false);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('asks before the browser goes back while the opening is on its way', async () => {
    const { back } = browserHistory();
    let answer = (_: Response) => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(view(approvedDisclosureRequest, 'officer'));
    await openOnce();
    act(() => expect(back('before')).toBe(true));
    await userEvent.click(
      within(screen.getByRole('alertdialog', { name: '열람 결과를 닫습니다' })).getByRole(
        'button',
        {
          name: '닫기',
        },
      ),
    );
    answer(respond(200, chatDisclosure));
    expect(await screen.findByRole('region', { name: /^열람 결과/u })).toBeInTheDocument();
  });

  it('shows no result beside another request that was chosen while it was on its way', async () => {
    let answer = (_: Response) => {};
    fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const requests = [approvedDisclosureRequest, identityDisclosureRequest];
    const { rerender } = render(view(approvedDisclosureRequest, 'officer', requests));
    await openOnce();
    rerender(view(identityDisclosureRequest, 'officer', requests));
    await act(async () => answer(respond(200, chatDisclosure)));
    // The answer has arrived: the page is read again for the request it opened.
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(screen.queryByRole('region', { name: /^열람 결과/u })).toBeNull();
  });

  it.each([
    [
      409,
      'conflict',
      { consumedAt: '2026-11-24T09:50:00+09:00' },
      '이미 연 요청입니다. 다시 보려면 새로 요청하세요.',
    ],
    [
      500,
      'internal_error',
      { consumedAt: '2026-11-24T09:59:58+09:00' },
      '열지 못했습니다. 이 승인은 다시 쓸 수 없으니 새로 요청하세요.',
    ],
    [504, 'upstream_unavailable', {}, '열지 못했습니다. 승인은 그대로이니 잠시 뒤 다시 여세요.'],
    [
      409,
      'conflict',
      { closedAt: '2026-11-23T09:59:00+09:00' },
      '승인 뒤 24시간이 지나 열 수 없습니다. 새로 요청하세요.',
    ],
  ] as const)(
    'reads the request again after %d %s and says what became of the approval',
    async (status, code, changed, words) => {
      // Not the request the tests above opened: the tab remembers that one.
      const request = { ...approvedDisclosureRequest, id: '9a3b2c1d-0000-4000-8000-0000000000da' };
      search.params = new URLSearchParams({ request: request.id });
      fetchMock.mockResolvedValue(respond(status, { error: { code } }));
      const { rerender } = render(view(request, 'officer'));
      router.refresh.mockImplementation(() =>
        rerender(view({ ...request, ...changed }, 'officer')),
      );
      await openOnce();
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(words));
      expect(router.refresh).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(screen.queryByRole('region', { name: /^열람 결과/u })).toBeNull();
    },
  );

  it('keeps the confirmation open when the passkey step is cancelled', async () => {
    fetchMock.mockResolvedValueOnce(respond(403, { error: { code: 'reauthentication_required' } }));
    fetchMock.mockResolvedValueOnce(
      respond(200, { challengeId: approvedDisclosureRequest.id, options: { challenge: 'c' } }),
    );
    browser.startAuthentication.mockRejectedValue(new Error('cancelled'));
    render(view(approvedDisclosureRequest, 'officer'));
    await openOnce();
    const dialog = screen.getByRole('alertdialog', { name: '보존 정보 열기' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('passkey 확인이 취소됐거나');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('makes the file in the browser, named by the request and the time alone', async () => {
    fetchMock.mockResolvedValue(respond(200, chatDisclosure));
    const saved: { name: string; href: string }[] = [];
    const blobs: Blob[] = [];
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          blobs.push(blob);
          return 'blob:http://localhost/file';
        },
        revokeObjectURL: () => undefined,
      }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push({ name: this.download, href: this.href });
    });
    render(view(approvedDisclosureRequest, 'officer'));
    await openOnce();
    await userEvent.click(await screen.findByRole('button', { name: '파일로 내려받기' }));
    expect(saved).toEqual([
      { name: 'retention-9a3b2c1d-20261124-100004.json', href: 'blob:http://localhost/file' },
    ]);
    const file = JSON.parse(await blobs[0]!.text());
    expect(file).toMatchObject({
      openedBy: '보존 담당 운영자',
      vaultObjects: chatDisclosure.vaultObjects,
      unavailable: chatDisclosure.unavailable,
    });
    // Nothing went back to the server for the file, and the leave question did not come up.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    click.mockRestore();
  });

  it('offers no file when the approval has no export', async () => {
    fetchMock.mockResolvedValue(respond(200, { ...chatDisclosure, includeExport: false }));
    render(view(approvedDisclosureRequest, 'officer'));
    await openOnce();
    await screen.findByRole('region', { name: /^열람 결과/u });
    expect(screen.queryByRole('button', { name: '파일로 내려받기' })).toBeNull();
  });

  it('shows another officer the request without an opening', () => {
    render(view({ ...approvedDisclosureRequest, requestedByAccountId: OWNER_ID }, 'officer'));
    expect(screen.queryByRole('button', { name: '보존 정보 열기' })).toBeNull();
    expect(screen.queryByRole('button', { name: '요청 취소' })).toBeNull();
  });
});
