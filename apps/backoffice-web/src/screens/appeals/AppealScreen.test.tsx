import { act, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  backofficeAppealDecisionRequestSchema,
  type BackofficeAppealDetailResponse,
} from '@repo/shared/backoffice';
import { showSessionEnd } from '@/client/session-end';
import { noteTicketChange, takeListIsOld, ticketIsOld } from '@/screens/support/ticket-changes';
import {
  appealChanged,
  appealRevoked,
  APPEALS_DRAWN_AT,
  appealUpheld,
  decidedAppeal,
  erasedMeasureAppeal,
  hiddenTextAppeal,
  nicknameAppeal,
  nicknameAppealRevoked,
  overdueAppeal,
  reportResultAppeal,
  revokedMeasureAppeal,
  suspensionAppeal,
} from '@/ui/__stories__/appeal-fixtures';
import { AppealScreen } from './AppealScreen';

const passkey = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => passkey);
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

// One appeal (incident-enforcement.md IE-R9): the measure as it stands says which decisions there are, every one is
// confirmed first, and the screen draws the answer instead of reading the appeal again.

const fetchMock = vi.fn<typeof fetch>();
const failed = (status: number, code: string) => Response.json({ error: { code } }, { status });
const sent = () =>
  fetchMock.mock.calls.map(([url, init]) => [url, JSON.parse(String(init?.body)) as unknown]);
const { id: ID, statusChangedAt: SEEN } = suspensionAppeal.appeal;
const DECIDE = `/api/appeals/${ID}/decision`;
const READ = `/api/appeals/${ID}/read`;
const READ_FAILED = '다시 읽지 못했습니다. 잠시 뒤 새로고침을 누르세요.';
const ANSWER = '대화 전체를 다시 확인했습니다.';
/** The appeal after the member wrote once more. */
const moved: BackofficeAppealDetailResponse = {
  ...suspensionAppeal,
  appeal: {
    ...suspensionAppeal.appeal,
    statusChangedAt: new Date(Date.parse(SEEN) + 60_000).toISOString(),
  },
  messages: [
    ...suspensionAppeal.messages,
    { ...suspensionAppeal.messages[0]!, id: 'later', body: '더 보낼 자료가 있습니다.' },
  ],
};

const show = (detail: BackofficeAppealDetailResponse = suspensionAppeal, allowed = true) =>
  render(
    <AppealScreen
      readId={crypto.randomUUID()}
      detail={detail}
      canOpenMember={allowed}
      canOpenInquiry={allowed}
      canOpenReport={allowed}
      operatorName="문의 담당"
      renderedAt={APPEALS_DRAWN_AT}
    />,
  );
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const choose = (label: string, value: string) =>
  userEvent.selectOptions(screen.getByLabelText(label), value);
const type = (label: string, text: string) => userEvent.type(screen.getByLabelText(label), text);
const answer = () => screen.getByLabelText('회원에게 보낼 답변(필수)');
const options = () =>
  within(screen.getByLabelText('결과'))
    .getAllByRole('option')
    .slice(1)
    .map((option) => (option as HTMLOptionElement).value);
const decision = () => screen.getByRole('region', { name: '결정' });

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  act(() => showSessionEnd(null));
  fetchMock.mockReset();
  router.refresh.mockReset();
  passkey.startAuthentication.mockReset();
  noteTicketChange(ID, '1970-01-01T00:00:00Z');
  takeListIsOld();
});

describe('what the appeal shows', () => {
  it('is the deadline, the thread and the measure, with the member behind the reason for opening it', () => {
    show(overdueAppeal);
    expect(screen.getByRole('heading', { name: overdueAppeal.appeal.subject })).toBeVisible();
    expect(screen.getByText('기한 지남')).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: '주고받은 글' })).getAllByRole('listitem'),
    ).toHaveLength(3);
    expect(screen.getByRole('region', { name: '조치 목록' })).toHaveTextContent('경고');
    expect(screen.getByRole('link', { name: '회원 열기' })).toHaveAttribute(
      'href',
      `/users/${overdueAppeal.appeal.requesterUserId}?purpose=APPEAL_REVIEW`,
    );
    expect(screen.getByRole('link', { name: '문의 화면 열기' })).toHaveAttribute(
      'href',
      `/support/${overdueAppeal.appeal.id}`,
    );
  });

  it('leads nowhere the operator may not go', () => {
    show(reportResultAppeal, false);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['열린 이의 보기']);
    expect(screen.getByText(reportResultAppeal.reportId!)).toBeVisible();
  });

  it('takes no decision on a report result', () => {
    show(reportResultAppeal);
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryByRole('region', { name: '이의를 신청한 조치' })).toBeNull();
    expect(decision()).toHaveTextContent('문의 화면에서 답변으로 끝냅니다');
  });

  it('shows the result of one already decided, and nothing to do', () => {
    show(decidedAppeal);
    expect(decision()).toHaveTextContent('결과철회');
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('goes away with the session', () => {
    show();
    act(() => showSessionEnd('idle'));
    expect(screen.queryByText(suspensionAppeal.appeal.subject)).toBeNull();
    expect(screen.getByText(/이의 내용을 지웠습니다/u)).toBeVisible();
    expect(screen.queryByRole('button', { name: '새로고침' })).toBeNull();
  });
});

describe('an appeal against a replaced nickname', () => {
  it.each([
    ['RESTORED', '닉네임을 되돌렸습니다.'],
    ['KEPT_MEMBER_CHOICE', '회원이 그사이 새 닉네임을 정해 지금 닉네임은 그대로입니다.'],
    ['KEPT_ORIGINAL_TAKEN', '다른 회원이 전 닉네임을 쓰고 있어 지금 닉네임은 그대로입니다.'],
  ] as const)('says what became of the nickname: %s', async (outcome, text) => {
    fetchMock.mockImplementation(async () => Response.json(nicknameAppealRevoked(outcome)));
    show(nicknameAppeal);
    expect(options()).toEqual(['UPHELD', 'REVOKED']);
    await choose('결과', 'REVOKED');
    expect(decision()).toHaveTextContent('임시 닉네임을 바꾸기 전 닉네임으로 되돌립니다.');
    await type('철회하는 이유(필수)', '다른 뜻으로 쓴 말이었음');
    await userEvent.type(answer(), ANSWER);
    await press('결정하기');
    await press('철회로 결정');
    expect(await screen.findByText(`철회로 결정하고 이의를 끝냈습니다. ${text}`)).toBeVisible();
  });

  it('can only be upheld once the temporary nickname is final', () => {
    const measure = {
      ...nicknameAppeal.measure,
      state: 'DELETED',
    } as typeof nicknameAppeal.measure;
    show({ ...nicknameAppeal, measure });
    expect(decision()).toHaveTextContent('임시 닉네임이 확정돼 유지로만 끝낼 수 있습니다.');
  });
});

describe('the decisions there are', () => {
  it('follow the measure as it stands', () => {
    const { unmount } = show();
    expect(options()).toEqual(['UPHELD', 'REVOKED', 'CHANGED']);
    unmount();
    show(hiddenTextAppeal);
    expect(options()).toEqual(['UPHELD', 'REVOKED']);
  });

  it('are one for a measure an operator took back before, and for an erased one', async () => {
    fetchMock.mockImplementation(async () => Response.json(appealRevoked));
    const { unmount } = show(revokedMeasureAppeal);
    expect(screen.queryByLabelText('결과')).toBeNull();
    expect(decision()).toHaveTextContent('회원에게 철회로 알립니다');
    await userEvent.type(answer(), ANSWER);
    await press('결정하기');
    await press('이의 끝내기');
    expect(sent()[0]![1]).toMatchObject({ decision: 'ALREADY_CLOSED', message: ANSWER });
    unmount();
    show(erasedMeasureAppeal);
    expect(decision()).toHaveTextContent('조치 기록이 지워져');
  });
});

describe('a decision', () => {
  it('goes out once it is confirmed, and is drawn from the response', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(appealUpheld));
    show();
    await choose('결과', 'UPHELD');
    expect(screen.getByRole('button', { name: '결정하기' })).toBeDisabled();
    await userEvent.type(answer(), `  ${ANSWER} `);
    await press('결정하기');
    const dialog = screen.getByRole('alertdialog', { name: '유지로 결정하기' });
    expect(dialog).toHaveTextContent('회원에게 결과를 알립니다. 결정한 뒤에는 바꿀 수 없습니다.');
    expect(dialog).not.toHaveTextContent('passkey');
    expect(fetchMock).not.toHaveBeenCalled();
    await press('유지로 결정');
    const done = await screen.findByText('유지로 결정하고 이의를 끝냈습니다.');
    await waitFor(() => expect(done.closest('[role="status"]')).toHaveFocus());
    expect(sent()).toEqual([
      [DECIDE, { decision: 'UPHELD', message: ANSWER, expectedStatusChangedAt: SEEN }],
    ]);
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getByText('닫힘')).toBeVisible();
    expect(screen.getByRole('region', { name: '주고받은 글' })).toHaveTextContent(
      `운영자 문의 담당2026-12-23 12:10:00 KST${ANSWER}`,
    );
    expect(router.refresh).not.toHaveBeenCalled();
    expect(ticketIsOld(ID, SEEN)).toBe(true);
  });

  it('that takes the measure back asks why, and shows the measure as it is after', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(appealRevoked));
    show();
    await choose('결과', 'REVOKED');
    await userEvent.type(answer(), ANSWER);
    expect(screen.getByRole('button', { name: '결정하기' })).toBeDisabled();
    await type('철회하는 이유(필수)', '장난으로 주고받은 말');
    await press('결정하기');
    expect(screen.getByRole('alertdialog', { name: '철회로 결정하기' })).toBeVisible();
    await press('철회로 결정');
    await screen.findByText('철회로 결정하고 이의를 끝냈습니다.');
    expect(sent()[0]![1]).toEqual({
      decision: 'REVOKED',
      message: ANSWER,
      reason: '장난으로 주고받은 말',
      expectedStatusChangedAt: SEEN,
    });
    expect(screen.getByRole('region', { name: '조치 목록' })).toHaveTextContent('취소됨');
  });

  it('that replaces the measure sends the other one in the shape of the contract', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(appealChanged));
    show();
    await choose('결과', 'CHANGED');
    await choose('위반 정도', 'MAJOR');
    await type('바꾸는 이유(필수)', '정도를 낮춤');
    await userEvent.type(answer(), ANSWER);
    await press('결정하기');
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      '회원에게 결과와 새 조치를 알립니다.',
    );
    await press('변경으로 결정');
    await screen.findByText('변경으로 결정하고 이의를 끝냈습니다.');
    const body = sent()[0]![1];
    expect(backofficeAppealDecisionRequestSchema.safeParse(body).error?.issues).toBeUndefined();
    expect(body).toMatchObject({
      decision: 'CHANGED',
      reason: '정도를 낮춤',
      measure: { severity: 'MAJOR', reason: 'THREAT' },
    });
    expect(decision()).toHaveTextContent('새 조치는 회원의 제재 이력에서 볼 수 있습니다.');
  });

  it('that came too late keeps the answer and reads the appeal again only when asked', async () => {
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict'));
    show();
    await choose('결과', 'UPHELD');
    await userEvent.type(answer(), ANSWER);
    await press('결정하기');
    await press('유지로 결정');
    expect(await screen.findByRole('alert')).toHaveTextContent('이의를 다시 읽고 결정하세요');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('button', { name: '결정하기' })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(Response.json(moved));
    await press('이의 다시 읽기');
    expect(fetchMock.mock.calls.slice(1).map(([url]) => url)).toEqual([READ]);
    expect(router.refresh).not.toHaveBeenCalled();
    expect(answer()).toHaveValue(ANSWER);
    expect(screen.getByLabelText('결과')).toHaveValue('UPHELD');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: '새로고침' })).toHaveFocus();
    fetchMock.mockResolvedValueOnce(Response.json(appealUpheld));
    await press('결정하기');
    await press('유지로 결정');
    expect(JSON.parse(String(fetchMock.mock.lastCall![1]?.body))).toMatchObject({
      expectedStatusChangedAt: moved.appeal.statusChangedAt,
    });
  });

  it('being written stays through a refresh, also one that fails', async () => {
    show();
    await choose('결과', 'REVOKED');
    await type('철회하는 이유(필수)', '근거가 부족함');
    await userEvent.type(answer(), ANSWER);
    const kept = () => {
      expect(screen.getByLabelText('결과')).toHaveValue('REVOKED');
      expect(screen.getByLabelText('철회하는 이유(필수)')).toHaveValue('근거가 부족함');
      expect(answer()).toHaveValue(ANSWER);
      expect(screen.getByRole('button', { name: '새로고침' })).toHaveFocus();
    };
    fetchMock.mockResolvedValueOnce(failed(502, 'upstream_unavailable'));
    await press('새로고침');
    expect(screen.getByText(READ_FAILED, { selector: '[role=status]' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: suspensionAppeal.appeal.subject })).toBeVisible();
    kept();
    fetchMock.mockResolvedValueOnce(Response.json(moved));
    await press('새로고침');
    expect(screen.queryByText(READ_FAILED)).toBeNull();
    expect(screen.getByText('이의를 다시 읽었습니다.')).toBeInTheDocument();
    expect(screen.getByText('더 보낼 자료가 있습니다.')).toBeVisible();
    kept();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([READ, READ]);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('can go on when the read broke off', async () => {
    show();
    await choose('결과', 'UPHELD');
    await userEvent.type(answer(), ANSWER);
    fetchMock.mockResolvedValueOnce(
      new Response(
        new ReadableStream({ start: (stream) => stream.error(new TypeError('network error')) }),
        { status: 200 },
      ),
    );
    await press('새로고침');
    expect(await screen.findByText(READ_FAILED, { selector: '[role=status]' })).toBeInTheDocument();
    expect(answer()).toHaveValue(ANSWER);
    expect(screen.getByRole('button', { name: '결정하기' })).toBeEnabled();
  });

  it('is chosen again when another operator took the measure back', async () => {
    show();
    await choose('결과', 'REVOKED');
    await userEvent.type(answer(), ANSWER);
    fetchMock.mockResolvedValueOnce(Response.json({ ...moved, measure: null }));
    await press('새로고침');
    expect(screen.queryByLabelText('결과')).toBeNull();
    expect(screen.queryByLabelText('철회하는 이유(필수)')).toBeNull();
    expect(screen.getByRole('button', { name: '결정하기' })).toBeEnabled();
    expect(answer()).toHaveValue(ANSWER);
  });

  it('that failed stays in the confirmation to be sent again', async () => {
    fetchMock.mockResolvedValueOnce(failed(503, 'upstream_unavailable'));
    show();
    await choose('결과', 'UPHELD');
    await userEvent.type(answer(), ANSWER);
    await press('결정하기');
    await press('유지로 결정');
    const dialog = screen.getByRole('alertdialog', { name: '유지로 결정하기' });
    expect(await within(dialog).findByRole('alert')).toBeVisible();
    fetchMock.mockResolvedValueOnce(Response.json(appealUpheld));
    await press('유지로 결정');
    expect(await screen.findByText('유지로 결정하고 이의를 끝냈습니다.')).toBeVisible();
  });
});

it('is read again when the browser brings it back from before a decision', () => {
  noteTicketChange(ID, appealUpheld.statusChangedAt);
  show();
  expect(router.refresh).toHaveBeenCalledTimes(1);
});
