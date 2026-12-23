import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RetentionHoldDetailResponse } from '@repo/shared/backoffice';
import { OWNER_ID } from '@/ui/__stories__/fixtures';
import {
  disputeHold,
  doneHoldRequest,
  goneHoldRequest,
  holdDetail,
  holdList,
  OFFICER_ID,
  placeHoldRequest,
  releaseHoldRequest,
  RETENTION_NOW,
  reviewDueHold,
  waitingHoldRequest,
} from '@/ui/__stories__/retention-fixtures';
import type { HoldRequest } from './hold-request';
import { RetentionHoldsScreen, type HoldsView } from './RetentionHoldsScreen';

// 보존 목록 (operator-access OA-R11): the officer asks to continue or release a hold, the approver decides, and an
// approval whose answer was lost is read again, since the hold may have been carried out.

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => browser);

const REQUESTS_URL = '/api/retention/requests';
const fetchMock = vi.fn<typeof fetch>();

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    url,
    init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  ]);

function view(
  selected: RetentionHoldDetailResponse | HoldRequest | null,
  as: 'approver' | 'officer',
  {
    on = selected && 'hold' in selected ? 'active' : 'requests',
    waiting = 0,
  }: { on?: HoldsView; waiting?: number } = {},
) {
  return (
    <RetentionHoldsScreen
      view={on}
      holds={on === 'active' ? holdList : []}
      requests={selected && !('hold' in selected) ? [selected] : []}
      selected={selected}
      attention={{ reviewDue: 1, waiting }}
      accounts={null}
      self={{ id: as === 'approver' ? OWNER_ID : OFFICER_ID }}
      canHold={as === 'officer'}
      canApprove={as === 'approver'}
      nextPage={null}
      renderedAt={RETENTION_NOW}
    />
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  router.push.mockReset();
  router.refresh.mockReset();
  browser.startAuthentication.mockReset();
  vi.unstubAllGlobals();
});

describe('the holds in force', () => {
  it('marks the hold to review and opens another one by the URL', async () => {
    render(view(holdDetail(reviewDueHold), 'officer'));
    const [first, second] = within(screen.getByRole('list', { name: '보존 중' })).getAllByRole(
      'button',
    );
    expect(first).toHaveTextContent('검토 필요');
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(second).toHaveTextContent('분쟁 대응');
    await userEvent.click(second!);
    expect(router.push).toHaveBeenCalledWith(
      `/retention/holds?hold=${disputeHold.retentionCaseId}`,
      { scroll: false },
    );
  });

  it('points at the approvals not carried out yet from every other view', () => {
    const shown = render(view(holdDetail(reviewDueHold), 'officer', { waiting: 2 }));
    expect(screen.getByRole('status')).toHaveTextContent(
      '승인됐지만 아직 반영되지 않은 요청이 2건 있습니다.',
    );
    expect(screen.getByRole('link', { name: '실행 대기 보기' })).toHaveAttribute(
      'href',
      '/retention/holds?view=waiting',
    );
    shown.rerender(view(waitingHoldRequest, 'officer', { on: 'waiting', waiting: 2 }));
    expect(screen.queryByRole('link', { name: '실행 대기 보기' })).toBeNull();
  });

  it('asks to continue a legal hold without an end, on the same targets', async () => {
    const detail = holdDetail(reviewDueHold);
    render(view(detail, 'officer'));
    await userEvent.click(screen.getByRole('button', { name: '계속 보존 요청' }));
    const form = screen.getByRole('form', { name: '계속 보존 요청' });
    expect(within(form).queryByLabelText('보존할 마지막 날')).toBeNull();
    await userEvent.type(within(form).getByLabelText('근거 문서 번호'), '2026-수사협조-0201');
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    await userEvent.click(within(form).getByRole('button', { name: '요청 보내기' }));
    expect(await screen.findByText(/요청을 보냈습니다/u)).toHaveFocus();
    expect(calls()).toEqual([
      [
        REQUESTS_URL,
        {
          kind: 'RETENTION_HOLD',
          reason: 'LEGAL_HOLD',
          legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
          evidenceDocumentNumber: '2026-수사협조-0201',
          target: detail.target,
          holdUntil: null,
          retentionCaseId: reviewDueHold.retentionCaseId,
        },
      ],
    ]);
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it('only lets a hold with an end end later', async () => {
    render(view(holdDetail(disputeHold), 'officer'));
    await userEvent.click(screen.getByRole('button', { name: '계속 보존 요청' }));
    const until = screen.getByLabelText(/^보존할 마지막 날/u);
    // The hold ends with 2028-06-30.
    expect(until).toHaveAttribute('min', '2028-07-01');
    expect(until).toHaveAttribute('max', '2029-11-23');
  });

  it('asks to release a hold with a reason code', async () => {
    render(view(holdDetail(reviewDueHold), 'officer'));
    await userEvent.click(screen.getByRole('button', { name: '보존 풀기 요청' }));
    const form = screen.getByRole('form', { name: '보존 풀기 요청' });
    expect(form).toHaveTextContent('되돌릴 수 없습니다.');
    await userEvent.selectOptions(
      within(form).getByLabelText('푸는 사유'),
      '검토 결과 더 보존하지 않음',
    );
    await userEvent.type(within(form).getByLabelText('근거 문서 번호'), '2026-검토-0003');
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    await userEvent.click(within(form).getByRole('button', { name: '요청 보내기' }));
    await screen.findByText(/요청을 보냈습니다/u);
    expect(calls()).toEqual([
      [
        REQUESTS_URL,
        {
          kind: 'RETENTION_HOLD_RELEASE',
          retentionCaseId: reviewDueHold.retentionCaseId,
          releaseReason: 'REVIEW_ENDED',
          evidenceDocumentNumber: '2026-검토-0003',
        },
      ],
    ]);
  });

  it('offers no second request while one is open, and none to an approver alone', () => {
    const shown = render(
      view(
        holdDetail({
          ...reviewDueHold,
          openRequest: {
            id: waitingHoldRequest.id,
            kind: 'RETENTION_HOLD',
            status: 'APPROVED',
          },
        }),
        'officer',
      ),
    );
    expect(screen.getByText(/실행을 기다리는/u)).toHaveTextContent('계속 요청이 있습니다.');
    expect(screen.getByRole('link', { name: /^요청 f3f950a1 보기$/u })).toHaveAttribute(
      'href',
      `/retention/holds?view=waiting&request=${waitingHoldRequest.id}`,
    );
    expect(screen.queryByRole('button', { name: '보존 풀기 요청' })).toBeNull();
    shown.rerender(view(holdDetail(reviewDueHold), 'approver'));
    expect(screen.queryByRole('button', { name: '계속 보존 요청' })).toBeNull();
    expect(screen.queryByRole('button', { name: '보존 풀기 요청' })).toBeNull();
  });
});

describe('the requests about holds', () => {
  const DECIDE = `${REQUESTS_URL}/${placeHoldRequest.id}`;

  it('approves the content the approver saw and reads the page again', async () => {
    render(view(placeHoldRequest, 'approver'));
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    await userEvent.click(screen.getByRole('button', { name: '승인' }));
    expect(await screen.findByText('요청을 승인했습니다.')).toHaveFocus();
    expect(calls()).toEqual([
      [`${DECIDE}/approve`, { contentDigest: placeHoldRequest.contentDigest }],
    ]);
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it.each([
    ['conflict', 409],
    ['internal_error', 500],
    ['upstream_unavailable', 503],
  ])('reads the page again after %s: the approval may stand', async (code, status) => {
    render(view(placeHoldRequest, 'approver'));
    fetchMock.mockResolvedValueOnce(respond(status, { error: { code } }));
    await userEvent.click(screen.getByRole('button', { name: '승인' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  });

  it('does not read again when nothing can have changed', async () => {
    render(view(placeHoldRequest, 'approver'));
    fetchMock.mockResolvedValueOnce(respond(429, { error: { code: 'rate_limited' } }));
    await userEvent.click(screen.getByRole('button', { name: '승인' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('rejects with a reason code only', async () => {
    render(view(placeHoldRequest, 'approver'));
    await userEvent.click(screen.getByRole('button', { name: '거절' }));
    expect(screen.getByRole('alert')).toHaveTextContent('거절 사유를 고르세요.');
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.selectOptions(
      screen.getByLabelText('거절 사유(거절할 때 필수)'),
      '근거 문서를 확인하지 못함',
    );
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    await userEvent.click(screen.getByRole('button', { name: '거절' }));
    await screen.findByText('요청을 거절했습니다.');
    expect(calls()).toEqual([
      [
        `${DECIDE}/reject`,
        { contentDigest: placeHoldRequest.contentDigest, reason: 'EVIDENCE_NOT_CONFIRMED' },
      ],
    ]);
  });

  it('warns the approver that a release cannot be undone', () => {
    render(view(releaseHoldRequest, 'approver'));
    expect(screen.getByRole('status')).toHaveTextContent('승인하면 이 보존이 바로 풀립니다.');
  });

  it('lets the requester cancel, and nobody decide without the permission', async () => {
    render(view({ ...placeHoldRequest, requestedByAccountId: OFFICER_ID }, 'officer'));
    expect(screen.queryByRole('button', { name: '승인' })).toBeNull();
    fetchMock.mockResolvedValueOnce(respond(200, {}));
    await userEvent.click(screen.getByRole('button', { name: '요청 취소' }));
    await screen.findByText('요청을 취소했습니다.');
    expect(calls()).toEqual([[`${DECIDE}/cancel`, undefined]]);
  });

  it('says what became of an approval', () => {
    const shown = render(view(waitingHoldRequest, 'officer'));
    expect(screen.getByText(/승인됐지만 아직 반영되지 않았습니다\./u)).toBeInTheDocument();
    shown.rerender(view(goneHoldRequest, 'officer'));
    expect(
      screen.getByText('반영하기 전에 대상이 모두 파기돼 보존하지 못했습니다.'),
    ).toBeInTheDocument();
    shown.rerender(view(doneHoldRequest, 'officer'));
    expect(screen.getByText('20건')).toBeInTheDocument();
  });
});
