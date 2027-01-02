import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { leaveShell, showSessionEnd } from '@/client/session-end';
import { takeClosedReview } from '@/screens/moderation/closed-reviews';
import { nicknameEnforced, reviewDismissed } from '@/ui/__stories__/moderation-fixtures';
import { earlierAccounts, withdrawnMeasures } from '@/ui/__stories__/report-fixtures';
import {
  member,
  MEMBER_EMAIL,
  MEMBER_ID,
  newMember,
  REVIEW_ITEM_ID,
  suspendedMember,
  withdrawnMember,
} from '@/ui/__stories__/user-fixtures';
import { MemberScreen } from './MemberScreen';

const passkey = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => passkey);

// One member (operator-access.md OA-R7, OA-R12): the actions say their result in place, because another read would record
// another view, and an ended session takes the member off the screen.

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const fetchMock = vi.fn<typeof fetch>();
const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
/** The calls so far as [path, body]. */
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => [
    url,
    init?.body === undefined ? undefined : JSON.parse(String(init.body)),
  ]);

const show = (props: Partial<Parameters<typeof MemberScreen>[0]> = {}) =>
  render(
    <MemberScreen
      readId={crypto.randomUUID()}
      detail={member}
      purpose="SUPPORT_HANDLING"
      canEndSessions
      canGrantAcademicChange
      canDecideSanctions
      canDecideAppeals
      canEnforceNickname
      reviewItemId={null}
      {...props}
    />,
  );
const END = { name: '모든 접속 끝내기' };
const GRANT = { name: '정보 변경 기회 열기' };
const ENFORCE = { name: '임시 닉네임으로 바꾸기' };
/** Fills the open dialog; the caller sends it. */
const fillEnforce = async () => {
  const dialog = screen.getByRole('alertdialog', ENFORCE);
  await userEvent.selectOptions(within(dialog).getByLabelText('사유 분류'), '혐오·차별 표현');
  await userEvent.selectOptions(within(dialog).getByLabelText('바꾸는 이유'), '신고 검토');
  return within(dialog);
};

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  act(() => showSessionEnd(null));
  expect(router.refresh).not.toHaveBeenCalled();
  fetchMock.mockReset();
  passkey.startAuthentication.mockReset();
});

describe('MemberScreen', () => {
  it('ends every session with a reason and says how many ended', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, { endedSessionCount: 3 }));
    show();
    await userEvent.click(screen.getByRole('button', END));
    const dialog = screen.getByRole('alertdialog', END);
    await userEvent.selectOptions(within(dialog).getByLabelText('사유'), '회원 요청');
    await userEvent.click(within(dialog).getByRole('button', END));
    const result = await screen.findByText(/접속 3개를 끝냈습니다\./u);
    await waitFor(() => expect(result).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls()).toEqual([
      [`/api/users/${MEMBER_ID}/sessions/end`, { reason: 'MEMBER_REQUEST' }],
    ]);
  });

  it('says so when there was no session to end, and keeps the dialog for a failure', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    show();
    await userEvent.click(screen.getByRole('button', END));
    const dialog = screen.getByRole('alertdialog', END);
    await userEvent.selectOptions(within(dialog).getByLabelText('사유'), '보안 사고 대응');
    await userEvent.click(within(dialog).getByRole('button', END));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(respond(200, { endedSessionCount: 0 }));
    await userEvent.click(within(dialog).getByRole('button', END));
    expect(await screen.findByText(/끝낼 접속이 없었습니다\./u)).toBeInTheDocument();
  });

  it.each([
    ['캠퍼스', 'CAMPUS', '캠퍼스를'],
    ['성별', 'GENDER', '성별을'],
  ])('opens one correction of the %s, which only the member makes', async (label, kind, object) => {
    fetchMock.mockResolvedValueOnce(respond(200, { kind }));
    show();
    await userEvent.click(screen.getByRole('button', GRANT));
    const dialog = screen.getByRole('alertdialog', GRANT);
    await userEvent.selectOptions(within(dialog).getByLabelText('무엇을 고치게 할지'), label);
    await userEvent.selectOptions(within(dialog).getByLabelText('사유'), '회원 요청');
    await userEvent.click(within(dialog).getByRole('button', { name: '기회 열기' }));
    expect(await screen.findByText(new RegExp(`${object} 한 번 고칠 기회를`, 'u'))).toBeVisible();
    expect(calls()).toEqual([
      [`/api/users/${MEMBER_ID}/academic-grants`, { kind, reason: 'MEMBER_REQUEST' }],
    ]);
  });

  it('opens one academic change after the passkey is confirmed, and says nobody tells the member', async () => {
    passkey.startAuthentication.mockResolvedValue({ id: 'credential' });
    fetchMock
      .mockResolvedValueOnce(respond(403, { error: { code: 'reauthentication_required' } }))
      .mockResolvedValueOnce(respond(200, { challengeId: 'c', options: {} }))
      .mockResolvedValueOnce(respond(200, {}))
      .mockResolvedValueOnce(respond(200, { kind: 'BIRTH_YEAR' }));
    show();
    await userEvent.click(screen.getByRole('button', GRANT));
    const dialog = screen.getByRole('alertdialog', GRANT);
    await userEvent.selectOptions(within(dialog).getByLabelText('무엇을 고치게 할지'), '출생 연도');
    await userEvent.selectOptions(within(dialog).getByLabelText('사유'), '회원 요청');
    await userEvent.click(within(dialog).getByRole('button', { name: '기회 열기' }));
    const result = await screen.findByText(/출생 연도를 한 번 고칠 기회를 열었습니다\./u);
    await waitFor(() => expect(result).toHaveFocus());
    expect(result).toHaveTextContent('문의 답변으로 알려 주세요.');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    const sent = [
      `/api/users/${MEMBER_ID}/academic-grants`,
      { kind: 'BIRTH_YEAR', reason: 'MEMBER_REQUEST' },
    ];
    expect([calls()[0], calls()[3]]).toEqual([sent, sent]);
    expect(calls()).toHaveLength(4);
  });

  it('asks what and why before it opens a change, and says what a refusal means', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    show();
    await userEvent.click(screen.getByRole('button', GRANT));
    const dialog = screen.getByRole('alertdialog', GRANT);
    const open = within(dialog).getByRole('button', { name: '기회 열기' });
    await userEvent.click(open);
    await userEvent.selectOptions(within(dialog).getByLabelText('무엇을 고치게 할지'), '단과대');
    await userEvent.click(open);
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.selectOptions(within(dialog).getByLabelText('사유'), '신고·불일치 검토');
    await userEvent.click(open);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '이미 연 기회가 있거나, 기회 없이도 고칠 수 있거나, 탈퇴한 회원입니다.',
    );
    expect(calls()).toEqual([
      [`/api/users/${MEMBER_ID}/academic-grants`, { kind: 'COLLEGE', reason: 'REVIEW_FINDING' }],
    ]);
  });

  it('offers no action without its permission', () => {
    show({ canEndSessions: false, canGrantAcademicChange: false });
    expect(screen.queryByRole('button', GRANT)).toBeNull();
    expect(screen.queryByText(/문의 답변으로 알려 주세요/u)).toBeNull();
    expect(screen.queryByRole('button', END)).toBeNull();
    expect(screen.queryByRole('button', { name: '문제 없음으로 닫기' })).toBeNull();
  });

  it('closes the nickname review for the nickname on the screen', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    show({ reviewItemId: REVIEW_ITEM_ID });
    const review = screen.getByRole('region', { name: '닉네임 검토' });
    // The review can be older than the nickname, so the screen does not say the word list found this one.
    expect(review).toHaveTextContent('지금 닉네임: 푸른고래');
    expect(review).toHaveTextContent('닉네임이 금칙어에 걸려 검토에 올랐습니다.');
    await userEvent.click(within(review).getByRole('button', { name: '문제 없음으로 닫기' }));
    expect(await within(review).findByRole('alert')).toBeInTheDocument();
    // Refused because it changed: the list the browser kept is old as well.
    expect(takeClosedReview([REVIEW_ITEM_ID])).toBe(true);
    fetchMock.mockResolvedValueOnce(respond(200, reviewDismissed));
    await userEvent.click(within(review).getByRole('button', { name: '문제 없음으로 닫기' }));
    expect(await within(review).findByText('문제 없음으로 닫았습니다.')).toBeInTheDocument();
    expect(within(review).queryByRole('button')).toBeNull();
    // The list the browser kept still offers it.
    expect(takeClosedReview([REVIEW_ITEM_ID])).toBe(true);
    expect(calls().at(-1)).toEqual([
      `/api/moderation/nickname-reviews/${REVIEW_ITEM_ID}/dismiss`,
      { expectedNickname: '푸른고래' },
    ]);
  });

  it('replaces the nickname on the screen after the passkey, and offers nothing more for it', async () => {
    passkey.startAuthentication.mockResolvedValue({ id: 'credential' });
    fetchMock
      .mockResolvedValueOnce(respond(403, { error: { code: 'reauthentication_required' } }))
      .mockResolvedValueOnce(respond(200, { challengeId: 'c', options: {} }))
      .mockResolvedValueOnce(respond(200, {}))
      .mockResolvedValueOnce(respond(200, nicknameEnforced));
    show({ reviewItemId: REVIEW_ITEM_ID });
    // While the review is open its card offers the change, once.
    const review = screen.getByRole('region', { name: '닉네임 검토' });
    expect(screen.getAllByRole('button', ENFORCE)).toHaveLength(1);
    await userEvent.click(within(review).getByRole('button', ENFORCE));
    const dialog = await fillEnforce();
    await userEvent.click(dialog.getByRole('button', { name: '닉네임 바꾸기' }));
    const result = await screen.findByText(/새 닉네임은 회원038214입니다\./u);
    await waitFor(() => expect(result).toHaveFocus());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByRole('region', { name: '회원038214' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '닉네임 검토' })).toBeNull();
    expect(screen.queryByRole('button', ENFORCE)).toBeNull();
    // The list the browser kept still offers the review the service closed.
    expect(takeClosedReview([REVIEW_ITEM_ID])).toBe(true);
    const sent = [
      `/api/users/${MEMBER_ID}/nickname/enforce`,
      {
        expectedNickname: '푸른고래',
        reason: 'REPORT_REVIEW',
        category: 'HATE_OR_DISCRIMINATION',
      },
    ];
    expect([calls()[0], calls()[3]]).toEqual([sent, sent]);
    expect(calls()).toHaveLength(4);
  });

  it('asks for the category and the reason before it replaces a nickname, and says what a refusal means', async () => {
    show();
    await userEvent.click(screen.getByRole('button', ENFORCE));
    const send = () => userEvent.click(screen.getByRole('button', { name: '닉네임 바꾸기' }));
    await send();
    expect(fetchMock).not.toHaveBeenCalled();
    const dialog = await fillEnforce();
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    await send();
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      '그사이 닉네임이 바뀌었거나, 이미 임시 닉네임이거나, 탈퇴한 회원입니다.',
    );
    expect(screen.getByRole('region', { name: '푸른고래' })).toBeInTheDocument();
  });

  it('does not offer the nickname change without its permission', () => {
    show({ canEnforceNickname: false, reviewItemId: REVIEW_ITEM_ID });
    expect(screen.queryByRole('button', ENFORCE)).toBeNull();
    expect(screen.getByRole('button', { name: '문제 없음으로 닫기' })).toBeInTheDocument();
  });

  it('moves between the records without reading the member again', async () => {
    show();
    const tab = (name: string) => screen.getByRole('tab', { name });
    expect(tab('인증 사건')).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(tab('인증 사건'));
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('코드 메일')).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: '코드 메일' })).toHaveTextContent(
      '학교 이메일로 보낸 코드만 보입니다.',
    );
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tabpanel', { name: '변경 이력' })).toHaveTextContent('작은고래');
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('인증 사건')).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('says when the login last failed and until when it is locked', () => {
    show({});
    expect(screen.getByRole('region', { name: '로그인' })).toHaveTextContent(
      '틀린 횟수4번마지막으로 틀린 때2026-12-23 10:05 KST잠금2026-12-23 10:35 KST까지 (18분 남음)',
    );
  });

  it('says until when a member is suspended, and what a new member has no record of', async () => {
    const view = show({ detail: suspendedMember });
    const detail = screen.getByRole('region', { name: '푸른고래' });
    expect(detail).toHaveTextContent('이용 정지');
    expect(detail).toHaveTextContent('정지 끝2026-12-31 00:00:00 KST');
    view.unmount();
    show({ detail: newMember });
    expect(screen.queryByText('정지 끝')).toBeNull();
    expect(screen.getByRole('region', { name: '로그인' })).toHaveTextContent(
      '최근 90일 기록 없음틀린 횟수0번마지막으로 틀린 때—잠금잠기지 않음',
    );
    expect(screen.getByRole('tabpanel')).toHaveTextContent('최근 30일 동안 인증 사건이 없습니다.');
  });

  it('shows a withdrawn member without records or actions, and the measures only when asked', () => {
    show({ detail: withdrawnMember, reviewItemId: REVIEW_ITEM_ID });
    expect(screen.getByRole('region', { name: '탈퇴한 회원' })).toHaveTextContent(MEMBER_ID);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      '제재 이력 보기',
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the earlier accounts of a withdrawn member with the measures', async () => {
    fetchMock.mockImplementation(async (url) =>
      respond(200, String(url).endsWith('/earlier-accounts') ? earlierAccounts : withdrawnMeasures),
    );
    show({ detail: withdrawnMember });
    await userEvent.click(screen.getByRole('button', { name: '제재 이력 보기' }));
    const card = await screen.findByRole('region', { name: '전 계정의 제재 이력' });
    expect(within(card).getAllByRole('table')).toHaveLength(earlierAccounts.accounts.length);
  });

  it('takes the member away when the session ends and does not bring it back', () => {
    show();
    act(() => showSessionEnd('idle'));
    expect(document.body).not.toHaveTextContent(MEMBER_EMAIL);
    expect(document.body).not.toHaveTextContent('푸른고래');
    act(() => showSessionEnd(null));
    expect(document.body).not.toHaveTextContent(MEMBER_EMAIL);
    expect(screen.getByRole('status')).toHaveTextContent('접속이 끝나 회원 정보를 지웠습니다.');
  });

  // The browser's back mounts the page again from the read it kept.
  it.each([
    ['while the member was open', false],
    ['after the operator went to another page', true],
  ])('shows a read from before an end %s no more, and a new read again', (_when, left) => {
    const readId = crypto.randomUUID();
    const first = show({ readId });
    expect(document.body).toHaveTextContent(MEMBER_EMAIL);
    if (left) first.unmount();
    act(() => showSessionEnd('idle'));
    act(() => showSessionEnd(null));
    first.unmount();

    const back = show({ readId });
    expect(document.body).not.toHaveTextContent(MEMBER_EMAIL);
    expect(screen.getByRole('status')).toHaveTextContent('접속이 끝나 회원 정보를 지웠습니다.');
    back.unmount();
    show();
    expect(document.body).toHaveTextContent(MEMBER_EMAIL);
  });

  it('shows a read from before the login page no more, whatever ended the session', () => {
    const readId = crypto.randomUUID();
    show({ readId }).unmount();
    leaveShell();
    const back = show({ readId });
    expect(document.body).not.toHaveTextContent(MEMBER_EMAIL);
    expect(screen.getByRole('status')).toHaveTextContent('접속이 끝나 회원 정보를 지웠습니다.');
    back.unmount();
    show();
    expect(document.body).toHaveTextContent(MEMBER_EMAIL);
  });

  it('brings a member back when no end came between', () => {
    const readId = crypto.randomUUID();
    show({ readId }).unmount();
    show({ readId });
    expect(document.body).toHaveTextContent(MEMBER_EMAIL);
  });

  it('keeps a read first shown under the notice away after the notice is gone', () => {
    const readId = crypto.randomUUID();
    act(() => showSessionEnd('idle'));
    const first = show({ readId });
    act(() => showSessionEnd(null));
    first.unmount();
    show({ readId });
    expect(document.body).not.toHaveTextContent(MEMBER_EMAIL);
  });
});
