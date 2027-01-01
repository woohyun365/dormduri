import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccessRequest } from '@repo/shared/backoffice';
import { OWNER_ID, pendingRequests } from '@/ui/__stories__/fixtures';
import { legalRequestDetail, legalWithdrawRequestDetail } from '@/ui/__stories__/legal-fixtures';
import {
  disclosureRequest,
  identityDisclosureRequest,
  placeHoldRequest,
  releaseHoldRequest,
  RETENTION_NOW,
} from '@/ui/__stories__/retention-fixtures';
import { AccessScreen } from '../access/AccessScreen';
import { LegalRequestsScreen } from '../legal/LegalRequestsScreen';
import type { LegalRequestDetail } from '../legal/legal-types';
import type { DisclosureRequest } from '../retention/disclosure-request';
import type { HoldRequest } from '../retention/hold-request';
import { RetentionHoldsScreen } from '../retention/RetentionHoldsScreen';
import { RetentionRequestsScreen } from '../retention/RetentionRequestsScreen';

// The four screens that decide approval requests act alike after a decision (operator-access OA-R9, OA-R11): where the
// focus goes, when the page is read again, and what an answer says that comes after another request was chosen.

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
const url = vi.hoisted(() => ({ query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(url.query),
}));
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

const fetchMock = vi.fn<typeof fetch>();

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type Which = 'first' | 'other';

interface RequestScreen {
  readonly name: string;
  readonly ids: Readonly<Record<Which, string>>;
  /** The page with this request chosen, as the server draws it for another approver; `closed`: decided elsewhere. */
  readonly page: (chosen: Which, closed?: boolean) => ReactElement;
  /** The first request as its requester sees it, who can cancel it; `approver`: and may decide it as well. */
  readonly ownPage: (approver?: boolean) => ReactElement;
  /** An approval of one's own request asks for a written reason. */
  readonly asksOwnReason?: boolean;
  /** What the API answers to an approval of the first request. */
  readonly approved: unknown;
  /** The choice is the state of the screen, not of the page: the list is clicked instead of the page drawn again. */
  readonly choosesItself?: boolean;
  readonly needsMark?: boolean;
}

// Requests of another operator, so the approval asks for no reason.
const role = {
  first: { ...pendingRequests[1]!, id: 'a1000000-0000-4000-8000-000000000001' },
  other: { ...pendingRequests[1]!, id: 'a2000000-0000-4000-8000-000000000002' },
};
const legal: Record<Which, LegalRequestDetail> = {
  first: legalRequestDetail,
  other: legalWithdrawRequestDetail,
};
const disclosure: Record<Which, DisclosureRequest> = {
  first: disclosureRequest,
  other: identityDisclosureRequest,
};
const hold: Record<Which, HoldRequest> = { first: placeHoldRequest, other: releaseHoldRequest };

function roleRequests(
  name: string,
  status: 'PENDING' | null,
  listOnceClosed: readonly AccessRequest[],
): RequestScreen {
  return {
    name,
    ids: { first: role.first.id, other: role.other.id },
    choosesItself: true,
    asksOwnReason: true,
    approved: { ...role.first, status: 'APPROVED', decidedByAccountId: OWNER_ID },
    page: (_, closed = false) => (
      <AccessScreen
        requests={closed ? listOnceClosed : [role.first, role.other]}
        roles={[]}
        accounts={null}
        selfAccountId={OWNER_ID}
        canRequest
        canApprove
        status={status}
        nextPage={null}
      />
    ),
    ownPage: (approver = false) => (
      <AccessScreen
        requests={[{ ...role.first, requestedByAccountId: OWNER_ID }]}
        roles={[]}
        accounts={null}
        selfAccountId={OWNER_ID}
        canRequest
        canApprove={approver}
        status={status}
        nextPage={null}
      />
    ),
  };
}

const SCREENS: readonly RequestScreen[] = [
  // The waiting list no longer holds a request closed elsewhere; the list of every status holds it as it is now.
  roleRequests('role requests, those waiting', 'PENDING', [role.other]),
  roleRequests('role requests, all', null, [{ ...role.first, status: 'REJECTED' }, role.other]),
  {
    name: 'legal requests',
    ids: { first: legal.first.request.id, other: legal.other.request.id },
    needsMark: true,
    asksOwnReason: true,
    approved: { request: { ...legal.first.request, status: 'APPROVED' }, version: null },
    page: (chosen, closed = false) => {
      const detail = legal[chosen];
      return (
        <LegalRequestsScreen
          requests={[legal.first.request, legal.other.request]}
          selected={
            closed
              ? { ...detail, request: { ...detail.request, status: 'REJECTED' }, check: null }
              : detail
          }
          accounts={null}
          selfAccountId={OWNER_ID}
          canEdit
          canApprove
          status="PENDING"
          nextPage={null}
        />
      );
    },
    ownPage: (approver = false) => {
      const request = { ...legal.first.request, requestedByAccountId: OWNER_ID };
      return (
        <LegalRequestsScreen
          requests={[request]}
          selected={{ ...legal.first, request }}
          accounts={null}
          selfAccountId={OWNER_ID}
          canEdit
          canApprove={approver}
          status="PENDING"
          nextPage={null}
        />
      );
    },
  },
  {
    name: 'disclosure requests',
    ids: { first: disclosure.first.id, other: disclosure.other.id },
    approved: {},
    page: (chosen, closed = false) => (
      <RetentionRequestsScreen
        requests={[disclosure.first, disclosure.other]}
        selected={closed ? { ...disclosure[chosen], status: 'REJECTED' } : disclosure[chosen]}
        accounts={null}
        self={{ id: OWNER_ID, displayName: '시험 운영자' }}
        canRequest={false}
        canApprove
        status="PENDING"
        nextPage={null}
        renderedAt={RETENTION_NOW}
      />
    ),
    ownPage: (approver = false) => {
      const request = { ...disclosure.first, requestedByAccountId: OWNER_ID };
      return (
        <RetentionRequestsScreen
          requests={[request]}
          selected={request}
          accounts={null}
          self={{ id: OWNER_ID, displayName: '시험 운영자' }}
          canRequest
          canApprove={approver}
          status="PENDING"
          nextPage={null}
          renderedAt={RETENTION_NOW}
        />
      );
    },
  },
  {
    name: 'hold requests',
    ids: { first: hold.first.id, other: hold.other.id },
    approved: {},
    page: (chosen, closed = false) => (
      <RetentionHoldsScreen
        view="pending"
        holds={[]}
        requests={[hold.first, hold.other]}
        selected={closed ? { ...hold[chosen], status: 'REJECTED' } : hold[chosen]}
        attention={{ reviewDue: 0, waiting: 0 }}
        accounts={null}
        self={{ id: OWNER_ID }}
        canHold={false}
        canApprove
        nextPage={null}
        renderedAt={RETENTION_NOW}
      />
    ),
    ownPage: (approver = false) => {
      const request = { ...hold.first, requestedByAccountId: OWNER_ID };
      return (
        <RetentionHoldsScreen
          view="pending"
          holds={[]}
          requests={[request]}
          selected={request}
          attention={{ reviewDue: 0, waiting: 0 }}
          accounts={null}
          self={{ id: OWNER_ID }}
          canHold
          canApprove={approver}
          nextPage={null}
          renderedAt={RETENTION_NOW}
        />
      );
    },
  },
];

/** How often the page was asked for again, in either way a screen does it. */
const readsAgain = () => router.refresh.mock.calls.length + router.replace.mock.calls.length;

async function approve({ needsMark }: RequestScreen) {
  if (needsMark) await userEvent.click(screen.getByRole('checkbox', { name: /확인했습니다$/u }));
  await userEvent.click(screen.getByRole('button', { name: '승인' }));
}

/** The detail of the chosen request, the one section its own second-level heading names. */
const detail = () => screen.getByRole('heading', { level: 2 }).closest('section')!;

/** The detail shows this request: its caption starts with `요청` and the start of its id. */
function expectChosen(id: string) {
  expect(detail()).toHaveTextContent(`요청 ${id.slice(0, 8)}`);
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  router.push.mockReset();
  router.replace.mockReset();
  router.refresh.mockReset();
  url.query = '';
});

describe.each(SCREENS)('a decision on $name', (on) => {
  it('moves the focus to the result and reads the page again', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, on.approved));
    render(on.page('first'));
    await approve(on);
    const result = await screen.findByText('요청을 승인했습니다.');
    await waitFor(() => expect(result.closest('[role="status"]')).toHaveFocus());
    expect(readsAgain()).toBe(1);
    expectChosen(on.ids.first);
  });

  it.each([
    ['conflict', 409, /^이미 처리됐거나/u],
    ['internal_error', 500, /^처리하지 못했습니다\./u],
    ['upstream_unavailable', 503, /./u],
  ] as const)(
    'reads the page again after %s and keeps the request and the words, also once it is closed',
    async (code, status, words) => {
      fetchMock.mockResolvedValueOnce(respond(status, { error: { code } }));
      const { rerender } = render(on.page('first'));
      await approve(on);
      expect(await screen.findByRole('alert')).toHaveTextContent(words);
      expect(readsAgain()).toBe(1);

      rerender(on.page('first', true));
      expectChosen(on.ids.first);
      expect(within(detail()).getByRole('alert')).toHaveTextContent(words);
      const again = screen.queryByRole('button', { name: '승인' });
      if (again) expect(again).toBeDisabled();
    },
  );

  it('moves the focus to the words of a failure', async () => {
    fetchMock.mockResolvedValueOnce(respond(429, { error: { code: 'rate_limited' } }));
    render(on.page('first'));
    await approve(on);
    await waitFor(() => expect(within(detail()).getByRole('alert')).toHaveFocus());
  });

  it('moves the focus to the words of a cancel that failed', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    render(on.ownPage());
    await userEvent.click(screen.getByRole('button', { name: '요청 취소' }));
    await waitFor(() => expect(within(detail()).getByRole('alert')).toHaveFocus());
  });

  it.each([
    ['rate_limited', 429, /^시도가 너무 많습니다\./u],
    ['internal_error', 500, /^처리하지 못했습니다\./u],
  ] as const)(
    'says why a cancel failed with %s beside the decision of an approver, after an approval without a reason',
    async (code, status, words) => {
      render(on.ownPage(true));
      if (on.asksOwnReason) {
        await userEvent.type(screen.getByLabelText(/^자기 승인 사유/u), ' ');
        await approve(on);
        expect(within(detail()).getByRole('alert')).toHaveTextContent('자기 승인 사유를 적으세요.');
        expect(fetchMock).not.toHaveBeenCalled();
      }
      fetchMock.mockResolvedValueOnce(respond(status, { error: { code } }));
      await userEvent.click(screen.getByRole('button', { name: '요청 취소' }));
      await waitFor(() => expect(within(detail()).getByRole('alert')).toHaveTextContent(words));
      expect(within(detail()).getByRole('alert')).toHaveFocus();
    },
  );

  it('keeps the focus on the words of a failure once the page shows the request closed', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    const { rerender } = render(on.page('first'));
    await approve(on);
    await waitFor(() => expect(within(detail()).getByRole('alert')).toHaveFocus());
    rerender(on.page('first', true));
    expect(within(detail()).getByRole('alert')).toHaveFocus();
  });

  it('leaves the focus where the operator put it while the page is read again', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    const { rerender } = render(on.page('first'));
    await approve(on);
    await waitFor(() => expect(within(detail()).getByRole('alert')).toHaveFocus());
    const heading = screen.getByRole('heading', { level: 2 });
    act(() => heading.focus());
    rerender(on.page('first', true));
    expect(within(detail()).getByRole('alert')).toBeInTheDocument();
    expect(heading).toHaveFocus();
  });

  it('does not read the page again after a failure that changed nothing', async () => {
    fetchMock.mockResolvedValueOnce(respond(429, { error: { code: 'rate_limited' } }));
    render(on.page('first'));
    await approve(on);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(readsAgain()).toBe(0);
    expect(screen.getByRole('button', { name: '승인' })).toBeEnabled();
  });

  it.each([
    ['a success', 200, null, '요청을 승인했습니다.'],
    ['a failure', 409, { error: { code: 'conflict' } }, '처리하지 못했습니다.'],
  ] as const)(
    'names the request when %s comes after another one was chosen, and leaves that one alone',
    async (_, status, body, said) => {
      let answer = (_response: Response) => {};
      fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      const { rerender } = render(on.page('first'));
      await approve(on);
      if (on.choosesItself) {
        const list = screen.getByRole('list', { name: '요청 목록' });
        await userEvent.click(within(list).getAllByRole('button')[1]!);
      } else {
        rerender(on.page('other'));
      }
      expectChosen(on.ids.other);
      const focused = document.activeElement;
      await act(async () => answer(respond(status, body ?? on.approved)));

      const notice = await screen.findByText(
        (text) => text.startsWith(`요청 ${on.ids.first.slice(0, 8)}`) && text.includes(said),
      );
      expect(notice.closest('[role="status"], [role="alert"]')).not.toHaveFocus();
      expect(document.activeElement).toBe(focused);
      expectChosen(on.ids.other);
      expect(within(detail()).queryByRole('alert')).toBeNull();
      // Read again where the operator is now, not pulled back to the request the answer is about.
      expect(router.refresh).toHaveBeenCalledOnce();
      expect(router.replace).not.toHaveBeenCalled();
    },
  );
});
