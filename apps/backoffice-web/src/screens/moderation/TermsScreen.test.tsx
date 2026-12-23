import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  operationsTerm,
  recheckAnswer,
  terms,
  termSaved,
  termSavedUnchecked,
} from '@/ui/__stories__/moderation-fixtures';
import { TermsScreen } from './TermsScreen';

// 금칙어 사전: operators change only the words they added, over the word they read, and hear what the check of every
// nickname found, or that it did not run.

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const passkey = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => passkey);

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

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  passkey.startAuthentication.mockReset();
  router.push.mockReset();
  router.refresh.mockReset();
});
const open = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name }));
  return screen.getByRole('dialog');
};

describe('TermsScreen', () => {
  it('adds a word and says what the check found', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, termSaved));
    render(<TermsScreen list={terms} address={{}} />);
    const drawer = await open('금칙어 추가');
    await userEvent.type(
      within(drawer).getByLabelText('말', { selector: 'input' }),
      ' 예시금칙어 ',
    );
    await userEvent.selectOptions(within(drawer).getByLabelText('막는 곳'), '닉네임');
    const reason = within(drawer).getByLabelText<HTMLSelectElement>('사유');
    await userEvent.selectOptions(reason, reason.options[1]!);
    await userEvent.click(within(drawer).getByRole('button', { name: '추가' }));
    expect(await screen.findByText(/^저장했습니다\./u)).toHaveTextContent(
      '닉네임 1,284개를 다시 검사했습니다. 새로 걸린 닉네임 2개, 저절로 풀린 닉네임 1개입니다.',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(calls()).toEqual([
      [
        '/api/moderation/terms',
        {
          term: '예시금칙어',
          category: 'BLOCKED_TEXT',
          matchMode: 'INCLUDES',
          surface: 'NICKNAME',
          reason: reason.options[1]!.value,
        },
      ],
    ]);
  });

  it('saves the same word again after the passkey is confirmed', async () => {
    passkey.startAuthentication.mockResolvedValue({ id: 'credential' });
    fetchMock
      .mockResolvedValueOnce(respond(403, { error: { code: 'reauthentication_required' } }))
      .mockResolvedValueOnce(respond(200, { challengeId: 'c', options: {} }))
      .mockResolvedValueOnce(respond(200, {}))
      .mockResolvedValueOnce(respond(200, termSaved));
    render(<TermsScreen list={terms} address={{}} />);
    const drawer = await open('예시금칙어 고치기');
    const reason = within(drawer).getByLabelText<HTMLSelectElement>('사유');
    await userEvent.selectOptions(reason, reason.options[1]!);
    await userEvent.click(within(drawer).getByRole('button', { name: '저장' }));
    await screen.findByText(/^저장했습니다\./u);
    expect(passkey.startAuthentication).toHaveBeenCalledTimes(1);
    expect(calls()).toHaveLength(4);
    expect(calls()[3]).toEqual(calls()[0]);
  });

  it('keeps a reserved nickname on nicknames', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, termSaved));
    render(<TermsScreen list={terms} address={{}} />);
    const drawer = await open('금칙어 추가');
    await userEvent.type(within(drawer).getByLabelText('말', { selector: 'input' }), '예시사칭');
    await userEvent.selectOptions(within(drawer).getByLabelText('분류'), 'RESERVED_NICKNAME');
    expect(within(drawer).queryByLabelText('막는 곳')).toBeNull();
    const reason = within(drawer).getByLabelText<HTMLSelectElement>('사유');
    await userEvent.selectOptions(reason, reason.options[1]!);
    await userEvent.click(within(drawer).getByRole('button', { name: '추가' }));
    await screen.findByText(/^저장했습니다\./u);
    expect(calls()[0]![1]).toMatchObject({ category: 'RESERVED_NICKNAME', surface: 'NICKNAME' });
  });

  it('changes only an added word, over the version the operator read', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { error: { code: 'conflict' } }));
    render(<TermsScreen list={terms} address={{}} />);
    expect(screen.queryByRole('button', { name: '기본예시하나 고치기' })).toBeNull();
    const drawer = await open('예시금칙어 고치기');
    await userEvent.selectOptions(within(drawer).getByLabelText('사용'), '사용 안 함');
    const reason = within(drawer).getByLabelText<HTMLSelectElement>('사유');
    await userEvent.selectOptions(reason, reason.options[1]!);
    await userEvent.click(within(drawer).getByRole('button', { name: '저장' }));
    expect(await within(drawer).findByRole('alert')).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
    expect(calls()).toEqual([
      [
        `/api/moderation/terms/${operationsTerm.id}`,
        expect.objectContaining({ isActive: false, expectedUpdatedAt: operationsTerm.updatedAt }),
      ],
    ]);
  });

  it('says when the check did not run, and runs it again on request', async () => {
    fetchMock.mockResolvedValueOnce(respond(200, termSavedUnchecked));
    render(<TermsScreen list={terms} address={{}} />);
    const drawer = await open('예시금칙어 고치기');
    const reason = within(drawer).getByLabelText<HTMLSelectElement>('사유');
    await userEvent.selectOptions(reason, reason.options[1]!);
    await userEvent.click(within(drawer).getByRole('button', { name: '저장' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '저장했지만 닉네임을 다시 검사하지 못했습니다.',
    );
    fetchMock.mockResolvedValueOnce(respond(200, recheckAnswer));
    await userEvent.click(screen.getByRole('button', { name: '다시 검사' }));
    expect(await screen.findByText(/^닉네임 1,284개를 다시 검사했습니다\./u)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '다시 검사' })).toBeNull();
    expect(calls().at(-1)![0]).toBe('/api/moderation/nickname-reviews/recheck');
  });

  it('filters by the address and keeps the filter on the next page', async () => {
    render(<TermsScreen list={terms} address={{ source: 'OPERATIONS' }} />);
    expect(screen.getByRole('link', { name: '다음 목록' })).toHaveAttribute(
      'href',
      expect.stringMatching(/source=OPERATIONS&beforeTime=.+&beforeId=/u),
    );
    const form = screen.getByRole('form', { name: '금칙어 거르기' });
    await userEvent.selectOptions(within(form).getByLabelText('사용'), '사용');
    await userEvent.click(within(form).getByRole('button', { name: '거르기' }));
    expect(router.push).toHaveBeenCalledWith('/moderation/terms?source=OPERATIONS&active=true');
  });

  it('sends no word without a letter or a number, which the API refuses', async () => {
    render(<TermsScreen list={terms} address={{}} />);
    const form = screen.getByRole('form', { name: '금칙어 거르기' });
    await userEvent.type(within(form).getByLabelText('말'), '!!');
    await userEvent.click(within(form).getByRole('button', { name: '거르기' }));
    expect(router.push).not.toHaveBeenCalled();
    const drawer = await open('금칙어 추가');
    await userEvent.type(within(drawer).getByLabelText('말', { selector: 'input' }), '♥');
    const reason = within(drawer).getByLabelText<HTMLSelectElement>('사유');
    await userEvent.selectOptions(reason, reason.options[1]!);
    await userEvent.click(within(drawer).getByRole('button', { name: '추가' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
