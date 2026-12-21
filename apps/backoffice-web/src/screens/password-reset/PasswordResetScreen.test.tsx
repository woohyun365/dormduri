import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordResetScreen } from './PasswordResetScreen';

const fetchMock = vi.fn<typeof fetch>();
const CODE = 'reset-code-0123456789';
const PASSWORD = 'a different battery staple';

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

async function fill(confirm = PASSWORD) {
  await userEvent.type(screen.getByLabelText('재설정 code'), ` ${CODE} `);
  await userEvent.type(screen.getByLabelText('새 비밀번호'), PASSWORD);
  await userEvent.type(screen.getByLabelText('새 비밀번호 확인'), confirm);
  await userEvent.click(screen.getByRole('button', { name: '비밀번호 바꾸기' }));
}

describe('password reset code entry (OA-R13)', () => {
  it('sends the trimmed code with the new password and then points to a new login', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    render(<PasswordResetScreen />);
    await fill();
    expect(await screen.findByRole('status')).toHaveTextContent(
      '새 비밀번호와 passkey로 다시 로그인하세요.',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0]!;
    expect(path).toBe('/api/auth/password-reset');
    expect(JSON.parse(String(init?.body))).toEqual({ code: CODE, newPassword: PASSWORD });
    expect(screen.queryByLabelText('재설정 code')).toBeNull();
    expect(screen.getByRole('link', { name: '로그인으로 가기' })).toHaveAttribute('href', '/login');
  });

  it('sends nothing while the two passwords differ', async () => {
    render(<PasswordResetScreen />);
    await fill('another battery staple');
    expect(screen.getByRole('alert')).toHaveTextContent('두 비밀번호가 같지 않습니다.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says a refused code in its own words and keeps the form', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: 'authentication_failed' } }, { status: 401 }),
    );
    render(<PasswordResetScreen />);
    await fill();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '재설정 code가 맞지 않거나 이미 쓰였거나 만료됐습니다.',
    );
    expect(screen.getByLabelText('재설정 code')).toBeInTheDocument();
  });
});
