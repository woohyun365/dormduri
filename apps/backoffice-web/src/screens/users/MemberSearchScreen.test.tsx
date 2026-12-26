import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showSessionEnd } from '@/client/session-end';
import { codeMail, member, MEMBER_EMAIL, MEMBER_ID } from '@/ui/__stories__/user-fixtures';
import { MemberSearchScreen } from './MemberSearchScreen';

// 회원 찾기 (operator-access.md OA-R12): every lookup is recorded, so the browser asks once per press and never by itself; the
// value goes in a body, never in the address or storage; and an ended session takes the member off the screen.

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

async function lookUp(value: string, purpose = '문의 처리') {
  const form = screen.getByRole('form', { name: '회원 찾기' });
  await userEvent.type(within(form).getByRole('textbox'), value);
  await userEvent.selectOptions(within(form).getByLabelText('열람 목적'), purpose);
  await userEvent.click(within(form).getByRole('button', { name: '찾기' }));
}
const found = () => screen.queryByRole('region', { name: '푸른고래' });

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  act(() => showSessionEnd(null));
  fetchMock.mockReset();
});

describe('MemberSearchScreen', () => {
  it('finds a member by the whole school email in the body and shows it here', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, member));
    render(
      <MemberSearchScreen
        canEndSessions
        canGrantAcademicChange
        canDecideSanctions
        canDecideAppeals
        canEnforceNickname
      />,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    await lookUp(` ${MEMBER_EMAIL} `);
    expect(await screen.findByRole('region', { name: '푸른고래' })).toHaveTextContent(MEMBER_ID);
    expect(calls()).toEqual([
      ['/api/users/lookup', { email: MEMBER_EMAIL, purpose: 'SUPPORT_HANDLING' }],
    ]);
    expect(window.location.href).not.toContain('example');
    expect(window.sessionStorage).toHaveLength(0);
    expect(window.localStorage).toHaveLength(0);
    // Another page or another read would record a second view.
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('finds by nickname, and starts empty when the kind of value changes', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, member));
    render(
      <MemberSearchScreen
        canEndSessions
        canGrantAcademicChange
        canDecideSanctions
        canDecideAppeals
        canEnforceNickname
      />,
    );
    await userEvent.type(screen.getByRole('textbox'), MEMBER_EMAIL);
    await userEvent.selectOptions(screen.getByLabelText('찾을 값'), '닉네임');
    expect(screen.getByRole('textbox')).toHaveValue('');
    await lookUp('푸른고래', '신고 검토');
    await screen.findByRole('region', { name: '푸른고래' });
    expect(calls()).toEqual([
      ['/api/users/lookup', { nickname: '푸른고래', purpose: 'REPORT_REVIEW' }],
    ]);
  });

  it('finds the code mails of an address, also one of no member', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, codeMail));
    render(
      <MemberSearchScreen
        canEndSessions
        canGrantAcademicChange
        canDecideSanctions
        canDecideAppeals
        canEnforceNickname
      />,
    );
    await userEvent.selectOptions(screen.getByLabelText('찾을 값'), '코드 메일 받은 주소');
    await lookUp('someone@example.test');
    expect(await screen.findByRole('region', { name: '코드 메일 요청 기록' })).toBeInTheDocument();
    expect(calls()).toEqual([
      [
        '/api/users/code-mail-lookup',
        { email: 'someone@example.test', purpose: 'SUPPORT_HANDLING' },
      ],
    ]);
  });

  it('takes the last result away when the next lookup finds nobody or fails', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, member));
    render(
      <MemberSearchScreen
        canEndSessions
        canGrantAcademicChange
        canDecideSanctions
        canDecideAppeals
        canEnforceNickname
      />,
    );
    await lookUp(MEMBER_EMAIL);
    await screen.findByRole('region', { name: '푸른고래' });
    fetchMock.mockResolvedValueOnce(respond(404, { error: { code: 'not_found' } }));
    await userEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('찾은 회원이 없습니다.')).toBeInTheDocument();
    expect(found()).toBeNull();
    fetchMock.mockResolvedValueOnce(respond(429, { error: { code: 'rate_limited' } }));
    await userEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('찾은 회원이 없습니다.')).toBeNull();
  });

  it('takes the member and the typed value away when the session ends', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, member));
    render(
      <MemberSearchScreen
        canEndSessions
        canGrantAcademicChange
        canDecideSanctions
        canDecideAppeals
        canEnforceNickname
      />,
    );
    await lookUp(MEMBER_EMAIL);
    await screen.findByRole('region', { name: '푸른고래' });
    act(() => showSessionEnd('idle'));
    expect(found()).toBeNull();
    expect(document.body).not.toHaveTextContent(MEMBER_EMAIL);
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(screen.getByText(/접속이 끝나 찾은 결과를 지웠습니다\./u)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '찾기' })).toBeDisabled();
    // Activity in the window clears the notice, not the removal.
    act(() => showSessionEnd(null));
    expect(found()).toBeNull();
    expect(screen.getByRole('button', { name: '찾기' })).toBeEnabled();
  });

  it('shows no member whose answer comes after the session ended', async () => {
    let answer = (_: Response) => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    render(
      <MemberSearchScreen
        canEndSessions
        canGrantAcademicChange
        canDecideSanctions
        canDecideAppeals
        canEnforceNickname
      />,
    );
    await lookUp(MEMBER_EMAIL);
    act(() => showSessionEnd('absolute'));
    await act(async () => answer(respond(200, member)));
    expect(found()).toBeNull();
    expect(document.body).not.toHaveTextContent(MEMBER_EMAIL);
    // The lookup is in the audit log all the same, so the screen says why nothing shows.
    expect(screen.getByText(/접속이 끝나 찾은 결과를 지웠습니다\./u)).toBeInTheDocument();
  });

  it('shows an answer that comes after activity cleared the notice, without saying it was taken away', async () => {
    let answer = (_: Response) => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    render(
      <MemberSearchScreen
        canEndSessions
        canGrantAcademicChange
        canDecideSanctions
        canDecideAppeals
        canEnforceNickname
      />,
    );
    await lookUp(MEMBER_EMAIL);
    act(() => showSessionEnd('idle'));
    act(() => showSessionEnd(null));
    await act(async () => answer(respond(200, member)));
    expect(found()).toBeInTheDocument();
    expect(screen.queryByText(/찾은 결과를 지웠습니다\./u)).toBeNull();
  });
});
