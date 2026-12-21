import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecurityScreen } from './SecurityScreen';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const passkey = vi.hoisted(() => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }));
vi.mock('@simplewebauthn/browser', () => passkey);

const fetchMock = vi.fn<typeof fetch>();
const PASSWORD = 'a different battery staple';

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  passkey.startAuthentication.mockReset();
  vi.unstubAllGlobals();
});

async function change(confirm = PASSWORD) {
  render(<SecurityScreen passkeyCount={1} totpConfirmed recoveryCodesRemaining={8} />);
  await userEvent.type(screen.getByLabelText('새 비밀번호'), PASSWORD);
  await userEvent.type(screen.getByLabelText('새 비밀번호 확인'), confirm);
  await userEvent.click(screen.getByRole('button', { name: '비밀번호 변경' }));
}

describe('password change on 내 보안 설정 (OA-R13)', () => {
  it('confirms with a passkey when the API asks, sends the change again and empties the fields', async () => {
    passkey.startAuthentication.mockResolvedValue({ id: 'credential' });
    fetchMock
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'reauthentication_required' } }, { status: 403 }),
      )
      .mockResolvedValueOnce(Response.json({ challengeId: 'challenge', options: {} }))
      .mockResolvedValueOnce(Response.json({ reauthenticatedUntil: '2026-12-21T04:05:00.000Z' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await change();
    expect(await screen.findByRole('status')).toHaveTextContent('비밀번호를 바꿨습니다.');
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual([
      '/api/auth/password',
      '/api/auth/reauthentication/options',
      '/api/auth/reauthentication',
      '/api/auth/password',
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[3]![1]?.body))).toEqual({
      newPassword: PASSWORD,
    });
    await waitFor(() => expect(screen.getByLabelText('새 비밀번호')).toHaveValue(''));
    expect(screen.getByLabelText('새 비밀번호 확인')).toHaveValue('');
  });

  it('sends nothing while the two passwords differ', async () => {
    await change('another battery staple');
    expect(screen.getByRole('alert')).toHaveTextContent('두 비밀번호가 같지 않습니다.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
