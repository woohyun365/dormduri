import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackofficeUserSanctionsResponse } from '@repo/shared/backoffice';
import {
  memberMeasures,
  nicknameMeasures,
  nicknameRestored,
  noMeasures,
  openEnded,
  openEndedMeasures,
  RENAMED_ID,
  skippedWithdrawal,
  stoppedWithdrawal,
  suspensionReplaced,
  suspensionRevoked,
  warned,
  withdrawnMeasures,
} from '@/ui/__stories__/report-fixtures';
import { MEMBER_ID } from '@/ui/__stories__/user-fixtures';
import { MemberMeasures, type MemberAccount } from './MemberMeasures';

const passkey = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => passkey);
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

// One member's measures (operator-access.md OA-R12): the read is recorded with its purpose, so it happens once and every
// action draws what the API answered.

const fetchMock = vi.fn<typeof fetch>();
const onAccount = vi.fn();
const failed = (status: number, code: string) => Response.json({ error: { code } }, { status });
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    url,
    init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  ]);
const RECORD = [`/api/users/${MEMBER_ID}/sanctions`, { purpose: 'REPORT_REVIEW' }];
const ACTIVE: MemberAccount = { status: 'ACTIVE', suspendedUntil: null };
const SUSPENDED: MemberAccount = { status: 'SUSPENDED', suspendedUntil: null };

async function show(
  record: BackofficeUserSanctionsResponse,
  { account = ACTIVE, canDecide = true, canDecideAppeals = false } = {},
) {
  fetchMock.mockResolvedValueOnce(Response.json(record));
  render(
    <MemberMeasures
      userId={MEMBER_ID}
      purpose="REPORT_REVIEW"
      account={account}
      canDecide={canDecide}
      canDecideAppeals={canDecideAppeals}
      onAccount={onAccount}
    />,
  );
  await screen.findByRole('region', { name: '제재 이력' });
  await vi.waitFor(() => expect(screen.queryByText(/불러오는 중/u)).toBeNull());
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const type = (label: string, text: string) => userEvent.type(screen.getByLabelText(label), text);
const choose = (label: string, value: string) =>
  userEvent.selectOptions(screen.getByLabelText(label), value);
const table = () => screen.getByRole('region', { name: '조치 목록' });
const REVOKE_SUSPENSION = /^이용 정지 취소, 2026-12/u;
const REPLACE_SUSPENSION = /^이용 정지 바꾸기, 2026-12/u;

beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  onAccount.mockReset();
  passkey.startAuthentication.mockReset();
});

describe('the record', () => {
  it('is read once with the purpose the member was opened with, and shows what the operator wrote', async () => {
    await show(memberMeasures);
    expect(calls()).toEqual([RECORD]);
    const rows = within(table()).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('시즌 소개 가림');
    expect(rows[1]).toHaveTextContent('취소한 이유: 이의 신청을 확인해 보니 건물 정보가 맞았음');
    expect(rows[2]).toHaveTextContent('기록됨');
    expect(within(rows[1]!).queryByRole('button')).toBeNull();
  });

  it('asks again only when the operator does after a failed read', async () => {
    fetchMock.mockResolvedValueOnce(failed(502, 'upstream_unavailable'));
    render(
      <MemberMeasures
        userId={MEMBER_ID}
        purpose="REPORT_REVIEW"
        account={ACTIVE}
        canDecide
        canDecideAppeals={false}
        onAccount={onAccount}
      />,
    );
    await screen.findByRole('alert');
    expect(calls()).toEqual([RECORD]);
    fetchMock.mockResolvedValueOnce(Response.json(noMeasures));
    await press('다시 불러오기');
    expect(await screen.findByText('제재나 글을 가린 기록이 없습니다.')).toBeVisible();
  });

  it('warns of a suspension nobody gave an end', async () => {
    await show(openEndedMeasures, { account: SUSPENDED });
    expect(screen.getByText(/끝을 정하지 않은 이용 정지가 있습니다/u)).toBeVisible();
  });

  it('offers nothing to do without the permission', async () => {
    await show(openEndedMeasures, { account: SUSPENDED, canDecide: false });
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('shows a withdrawn member no reason and no new measure, and still lifts one', async () => {
    await show(withdrawnMeasures, { account: SUSPENDED });
    expect(screen.queryByRole('columnheader', { name: '사유' })).toBeNull();
    expect(screen.queryByRole('button', { name: '신고 없이 조치하기' })).toBeNull();
    expect(screen.queryByRole('button', { name: /바꾸기/u })).toBeNull();
    expect(screen.queryByRole('region', { name: '회원 탈퇴 실행' })).toBeNull();
    expect(screen.getByRole('button', { name: REVOKE_SUSPENSION })).toBeEnabled();
  });
});

describe('a measure without a report', () => {
  it('sends the ground and the suggested step, and the next one follows the answer', async () => {
    await show(noMeasures);
    await press('신고 없이 조치하기');
    await choose('사유 분류', 'SPAM_OR_AD');
    await choose('위반 정도', 'MINOR');
    expect(screen.getByRole('button', { name: '조치하기' })).toBeDisabled();
    await type('근거(필수)', ' 같은 광고 글을 확인함 ');
    fetchMock.mockResolvedValueOnce(Response.json(warned));
    await press('조치하기');
    const done = await screen.findByText(/조치했습니다\./u);
    expect(done.closest('[role="status"]')).toHaveFocus();
    expect(calls().slice(1)).toEqual([
      [
        '/api/sanctions',
        {
          userId: MEMBER_ID,
          basis: '같은 광고 글을 확인함',
          lastMeasureId: null,
          measure: {
            kind: 'WARNING',
            severity: 'MINOR',
            reason: 'SPAM_OR_AD',
            stepOverrideReason: null,
          },
        },
      ],
    ]);
    expect(within(table()).getAllByRole('row')).toHaveLength(2);
    expect(onAccount).toHaveBeenCalledExactlyOnceWith(warned.account);
    // The warning just given counts for the next suggestion; a member of no season cannot be restricted in one.
    await press('신고 없이 조치하기');
    await choose('위반 정도', 'MINOR');
    expect(screen.getByLabelText('조치')).toHaveValue('');
    expect(screen.getByRole('option', { name: '룸메 찾기·매칭 제한(제안)' })).toBeDisabled();
  });

  it('sends the newest measure it shows, and says what to look at when the record has moved on', async ({
    onTestFinished,
  }) => {
    // jsdom has no scrollIntoView, which the drawer calls to bring the refusal into view.
    HTMLElement.prototype.scrollIntoView = vi.fn();
    onTestFinished(() => void Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView'));
    await show(memberMeasures);
    await press('신고 없이 조치하기');
    await choose('사유 분류', 'SPAM_OR_AD');
    await choose('위반 정도', 'CRITICAL');
    await type('근거(필수)', '확인한 글');
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict'));
    await press('조치하기');
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      '조치하지 못했습니다. 회원이 탈퇴했거나 그사이 제재 이력이 바뀌었습니다. 보낸 조치가 이미 걸렸을 수 있으니, 다시 보내기 전에 회원을 다시 열어 이력을 확인하세요.',
    );
    expect(calls().at(-1)).toMatchObject([
      '/api/sanctions',
      { lastMeasureId: memberMeasures.measures[0]!.id },
    ]);
  });

  it('asks why for another step than the suggested one', async () => {
    await show(noMeasures);
    await press('신고 없이 조치하기');
    await choose('사유 분류', 'THREAT');
    await choose('위반 정도', 'MINOR');
    await type('근거(필수)', '확인한 글');
    await choose('조치', 'SUSPENSION');
    expect(screen.getByRole('button', { name: '조치하기' })).toBeDisabled();
    await type('제안과 다르게 정한 이유(필수)', '협박이 있음');
    expect(screen.getByRole('button', { name: '조치하기' })).toBeEnabled();
  });
});

it('says from when a suspension in the place of one runs, only when it has an end', async () => {
  const fromTheFirst = /^정지 기간은 처음 정지한 때부터 셉니다\./u;
  await show(openEndedMeasures, { account: SUSPENDED });
  await press(REPLACE_SUSPENSION);
  await choose('위반 정도', 'MAJOR');
  await choose('조치', 'SUSPENSION');
  expect(screen.getByText(fromTheFirst)).toBeVisible();
  // One for a critical violation stands until an operator ends it.
  await choose('위반 정도', 'CRITICAL');
  expect(screen.getByLabelText('조치')).toHaveValue('SUSPENSION');
  expect(screen.queryByText(fromTheFirst)).toBeNull();
});

describe('taking a measure back', () => {
  it('confirms the passkey, draws the answer and says the member can use the service again', async () => {
    await show(openEndedMeasures, { account: SUSPENDED });
    await press(REVOKE_SUSPENSION);
    const dialog = screen.getByRole('alertdialog', { name: '이용 정지 취소' });
    await type('이유(필수)', '잘못 본 글');
    passkey.startAuthentication.mockResolvedValue({ id: 'credential' });
    fetchMock
      .mockResolvedValueOnce(failed(403, 'reauthentication_required'))
      .mockResolvedValueOnce(Response.json({ challengeId: 'c', options: {} }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json(suspensionRevoked));
    await userEvent.click(within(dialog).getByRole('button', { name: '조치 취소하기' }));
    expect(
      await screen.findByText(/조치를 취소했습니다\. 회원이 다시 이용할 수 있습니다\./u),
    ).toBeVisible();
    expect(calls().filter(([url]) => url === `/api/sanctions/${openEnded.id}/revoke`)).toEqual([
      [expect.anything(), { reason: '잘못 본 글' }],
      [expect.anything(), { reason: '잘못 본 글' }],
    ]);
    expect(onAccount).toHaveBeenCalledExactlyOnceWith(ACTIVE);
    expect(screen.queryByRole('button', { name: REVOKE_SUSPENSION })).toBeNull();
    expect(calls().filter(([url]) => url === RECORD[0])).toHaveLength(1);
  });

  it('keeps the dialog and what was written when another operator was first', async () => {
    await show(openEndedMeasures, { account: SUSPENDED });
    await press(REVOKE_SUSPENSION);
    await type('이유(필수)', '잘못 본 글');
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict'));
    await press('조치 취소하기');
    const dialog = screen.getByRole('alertdialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('이미 취소했거나 바뀐 조치');
    expect(screen.getByLabelText('이유(필수)')).toHaveValue('잘못 본 글');
    expect(onAccount).not.toHaveBeenCalled();
  });

  it('gives a hidden text back', async () => {
    await show(memberMeasures);
    await press(/^시즌 소개 가림 글 되돌리기/u);
    await type('이유(필수)', '문제없는 글');
    fetchMock.mockResolvedValueOnce(
      Response.json({
        ...suspensionRevoked,
        measures: [{ ...memberMeasures.measures[0]!, state: 'RESTORED' }],
      }),
    );
    await press('글 되돌리기');
    expect(await screen.findByText('글을 되돌렸습니다.')).toBeVisible();
    expect(calls()[1]).toEqual([
      `/api/content-measures/${memberMeasures.measures[0]!.id}/restore`,
      { reason: '문제없는 글' },
    ]);
    expect(within(table()).getAllByRole('row')[1]).toHaveTextContent('되돌림');
  });
});

describe('a replaced nickname', () => {
  it('stands until it is final, and only then can no longer be taken back', async () => {
    await show(nicknameMeasures);
    const rows = within(table()).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('닉네임 변경');
    expect(rows[0]).toHaveTextContent('바꿈');
    expect(rows[1]).toHaveTextContent('확정');
    expect(screen.getAllByRole('button', { name: /닉네임 변경 되돌리기/u })).toHaveLength(1);
  });

  it.each([
    ['RESTORED', '닉네임을 되돌렸습니다. 위 닉네임은 회원을 다시 열면 바뀌어 보입니다.'],
    [
      'KEPT_MEMBER_CHOICE',
      '조치를 되돌렸습니다. 회원이 그사이 새 닉네임을 정해 지금 닉네임은 그대로입니다.',
    ],
    [
      'KEPT_ORIGINAL_TAKEN',
      '조치를 되돌렸습니다. 다른 회원이 전 닉네임을 쓰고 있어 지금 닉네임은 그대로입니다.',
    ],
    [null, '조치를 되돌렸습니다. 탈퇴한 회원이라 되돌릴 닉네임이 없습니다.'],
  ] as const)('says which nickname a restore left (%s)', async (outcome, words) => {
    await show(nicknameMeasures);
    await press(/^닉네임 변경 되돌리기/u);
    await type('이유(필수)', '다른 뜻으로 쓴 말');
    fetchMock.mockResolvedValueOnce(Response.json(nicknameRestored(outcome)));
    await press('닉네임 되돌리기');
    expect(await screen.findByText(words)).toBeVisible();
    expect(calls()[1]).toEqual([
      `/api/content-measures/${RENAMED_ID}/restore`,
      { reason: '다른 뜻으로 쓴 말' },
    ]);
  });
});

it('puts another measure in the place of one, by the steps as if it had not been taken', async () => {
  await show(openEndedMeasures, { account: SUSPENDED });
  await press(REPLACE_SUSPENSION);
  expect(screen.getByLabelText('사유 분류')).toHaveValue('THREAT');
  await choose('위반 정도', 'CRITICAL');
  // The ladder would go to a ban after this suspension, but not in its place.
  expect(screen.getByLabelText('조치')).toHaveValue('SUSPENSION');
  await choose('위반 정도', 'MAJOR');
  await choose('조치', 'SUSPENSION');
  await type('제안과 다르게 정한 이유(필수)', '이용을 막아야 함');
  await type('바꾸는 이유(필수)', '정도를 낮춤');
  fetchMock.mockResolvedValueOnce(Response.json(suspensionReplaced));
  await press('조치 바꾸기');
  expect(await screen.findByText('조치를 바꿨습니다. 회원에게 알림이 갑니다.')).toBeVisible();
  expect(calls()[1]).toEqual([
    `/api/sanctions/${openEnded.id}/replace`,
    {
      reason: '정도를 낮춤',
      measure: {
        kind: 'SUSPENSION',
        severity: 'MAJOR',
        reason: 'THREAT',
        stepOverrideReason: '이용을 막아야 함',
      },
    },
  ]);
  expect(within(table()).getByText('변경됨')).toBeVisible();
  expect(onAccount).toHaveBeenCalledExactlyOnceWith(suspensionReplaced.account);
});

describe('the withdrawal of a member under a measure', () => {
  it('sends the request the member made signed in', async () => {
    await show(openEndedMeasures, { account: SUSPENDED });
    await press('탈퇴 실행하기');
    expect(screen.getByRole('button', { name: '탈퇴 실행' })).toBeDisabled();
    await type('문의 id', ' ticket-withdrawal-1 ');
    await type('이유(필수)', '12월 24일에 받은 요청');
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict'));
    await press('탈퇴 실행');
    expect(await within(screen.getByRole('alertdialog')).findByRole('alert')).toHaveTextContent(
      '적은 문의가 이 회원의 열린 탈퇴 요청이 아니거나',
    );
    expect(calls()[1]).toEqual([
      `/api/users/${MEMBER_ID}/restricted-withdrawal`,
      { ticketId: 'ticket-withdrawal-1', reason: '12월 24일에 받은 요청' },
    ]);
  });

  it('never sends what was written for the other way of asking', async () => {
    await show(openEndedMeasures, { account: SUSPENDED });
    await press('탈퇴 실행하기');
    await type('문의 id', 'ticket-withdrawal-1');
    await type('이유(필수)', '12월 24일에 받은 요청');
    await choose('요청을 받은 곳', 'email');
    expect(screen.getByLabelText('요청 메일을 보낸 주소')).toHaveValue('');
    expect(screen.queryByLabelText('문의 id')).toBeNull();
    expect(screen.getByRole('button', { name: '탈퇴 실행' })).toBeDisabled();
  });

  it('sends the address the request came from, and waits', async () => {
    await show(openEndedMeasures, { account: SUSPENDED });
    await press('탈퇴 실행하기');
    await choose('요청을 받은 곳', 'email');
    await type('요청 메일을 보낸 주소', 'member-one@example.test');
    await type('이유(필수)', '12월 22일에 받은 요청');
    fetchMock.mockResolvedValueOnce(
      Response.json({ requestedAt: '2026-12-23T03:00:00.000Z', skipped: null }),
    );
    await press('탈퇴 실행');
    expect(await screen.findByText(/탈퇴를 요청했습니다/u)).toBeVisible();
    expect(calls()[1]).toEqual([
      `/api/users/${MEMBER_ID}/restricted-withdrawal`,
      { email: 'member-one@example.test', reason: '12월 22일에 받은 요청' },
    ]);
    expect(screen.getByText(/처리를 기다립니다/u)).toBeVisible();
    expect(screen.queryByRole('button', { name: /실행하기/u })).toBeNull();
  });

  it('is not offered for a member who can sign in', async () => {
    await show(memberMeasures);
    expect(screen.queryByRole('region', { name: '회원 탈퇴 실행' })).toBeNull();
  });

  it.each([
    ['SEASON_STAGE', /시즌은 .+에 끝납니다\. 그 뒤 다시 실행하세요\./u],
    ['ACTIVE_MATCH', /매칭이 끝난 뒤 다시 실행하세요\. 시즌은 .+에 끝납니다\./u],
  ] as const)('says why it was not done for %s, and runs again', async (reason, text) => {
    const { withdrawal } = skippedWithdrawal;
    await show(
      {
        ...skippedWithdrawal,
        withdrawal: { ...withdrawal!, skipped: { ...withdrawal!.skipped!, reason } },
      },
      { account: SUSPENDED },
    );
    expect(screen.getByText(text)).toBeVisible();
    expect(screen.getByRole('button', { name: '다시 실행하기' })).toBeEnabled();
  });

  it.each([
    ['SEASON_STAGE', 0],
    ['ACTIVE_MATCH', 0],
    ['RESTRICTION_ENDED', 1],
  ] as const)(
    'keeps a run put off by %s for a member who can sign in: %d',
    async (reason, cards) => {
      const { withdrawal } = skippedWithdrawal;
      await show({
        ...memberMeasures,
        withdrawal: { ...withdrawal!, skipped: { ...withdrawal!.skipped!, reason } },
      });
      expect(screen.queryAllByRole('region', { name: '회원 탈퇴 실행' })).toHaveLength(cards);
    },
  );

  it('says that only the season was left once the restriction ended, with nothing to run again', async () => {
    await show(stoppedWithdrawal);
    expect(screen.getByText(/이제 회원이 직접 탈퇴할 수 있습니다/u)).toBeVisible();
    expect(screen.queryByRole('button', { name: /실행하기/u })).toBeNull();
  });
});

describe('an appeal the member sent by mail', () => {
  const APPEAL_SUSPENSION = /^메일 이의 적기: 이용 정지, 2026-12/u;
  const appeals = { account: SUSPENDED, canDecideAppeals: true };
  const write = async () => {
    await press(APPEAL_SUSPENSION);
    expect(screen.getByRole('button', { name: '이의 접수하기' })).toBeDisabled();
    await type('메일을 보낸 주소', ' member-one@example.test ');
    await type('제목', '정지에 이의가 있습니다');
    await type('내용', '대화 전체를 봐 주세요.');
  };

  it('is written down for one measure, which then shows the appeal', async () => {
    await show(openEndedMeasures, appeals);
    await write();
    fetchMock.mockResolvedValueOnce(Response.json({ ticketId: 'ticket-1' }));
    await press('이의 접수하기');

    expect(await screen.findByText('이의를 접수했습니다. 회원에게 알림이 갑니다.')).toBeVisible();
    expect(calls()).toEqual([
      RECORD,
      [
        '/api/appeals',
        {
          userId: MEMBER_ID,
          measure: { record: 'SANCTION', id: openEnded.id },
          email: 'member-one@example.test',
          subject: '정지에 이의가 있습니다',
          body: '대화 전체를 봐 주세요.',
        },
      ],
    ]);
    expect(screen.queryByRole('button', { name: APPEAL_SUSPENSION })).toBeNull();
    expect(screen.getByRole('link', { name: /^이의 보기 ?이용 정지, 2026-12/u })).toHaveAttribute(
      'href',
      '/appeals/ticket-1',
    );
    expect(passkey.startAuthentication).not.toHaveBeenCalled();
  });

  it('counts the subject and takes no more of it than the API does', async () => {
    await show(openEndedMeasures, appeals);
    await press(APPEAL_SUSPENSION);
    const subject = screen.getByLabelText('제목');
    expect(subject).toHaveAccessibleDescription('0 / 50자');
    await type('제목', '가'.repeat(51));
    expect(subject).toHaveValue('가'.repeat(50));
    expect(subject).toHaveAccessibleDescription('50 / 50자');
  });

  it('keeps what the operator typed when the API refuses it', async () => {
    await show(openEndedMeasures, appeals);
    await write();
    fetchMock.mockResolvedValueOnce(failed(409, 'conflict'));
    await press('이의 접수하기');
    expect(await screen.findByRole('alert')).toHaveTextContent('접수하지 못했습니다');
    expect(screen.getByLabelText('내용')).toHaveValue('대화 전체를 봐 주세요.');
  });

  it('is offered once for a measure, and never for one that came from the decision on an appeal', async () => {
    const [hidden, , warning] = memberMeasures.measures;
    await show(
      {
        ...memberMeasures,
        appealed: [...memberMeasures.appealed, { measureId: warning!.id, ticketId: null }],
      },
      { canDecide: false, canDecideAppeals: true },
    );
    const rows = within(table()).getAllByRole('row').slice(1);
    expect(hidden!.record).toBe('CONTENT_MEASURE');
    expect(within(rows[0]!).getByRole('button', { name: /^메일 이의 적기/u })).toBeEnabled();
    expect(within(rows[1]!).getByRole('link', { name: /^이의 보기/u })).toBeVisible();
    expect(within(rows[2]!).queryByRole('button')).toBeNull();
    expect(within(rows[2]!).queryByRole('link', { name: /^이의 보기/u })).toBeNull();
  });

  it('is not offered without the permission or for a withdrawn member', async () => {
    await show(openEndedMeasures, { account: SUSPENDED });
    expect(screen.queryByRole('button', { name: /^메일 이의 적기/u })).toBeNull();
    cleanup();
    await show(withdrawnMeasures, appeals);
    expect(screen.queryByRole('button', { name: /^메일 이의 적기/u })).toBeNull();
  });
});
