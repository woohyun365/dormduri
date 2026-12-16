import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changePassword, changePasswordWithEmailCode } from './change-password.command.js';
import { login } from './login.command.js';
import { AuthCredentialUseCases } from './auth-credential-use-cases.service.js';

vi.mock('./change-password.command.js', () => ({
  changePassword: vi.fn(),
  changePasswordWithEmailCode: vi.fn(),
}));
vi.mock('./login.command.js', () => ({ login: vi.fn() }));

describe('AuthCredentialUseCases product journey counter (D-PO7)', () => {
  const journeyMetrics = { recordPasswordChangeStep: vi.fn(), recordLoginResult: vi.fn() };
  const credentialMetrics = { recordTransition: vi.fn() };
  const useCases = new AuthCredentialUseCases(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    credentialMetrics as never,
    journeyMetrics as never,
  );
  const member = { id: 'user-1', gender: 'M', campus: 'CHUNCHEON', accountKind: 'MEMBER' } as const;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('비밀번호 변경이 끝나면 session 해석이 준 계정 종류로 완료 단계를 센다', async () => {
    vi.mocked(changePassword).mockResolvedValueOnce({ success: true } as never);

    await useCases.changePassword(member, 'OldPass1234', 'NewPass1234');

    expect(journeyMetrics.recordPasswordChangeStep).toHaveBeenCalledTimes(1);
    expect(journeyMetrics.recordPasswordChangeStep).toHaveBeenCalledWith('complete', 'MEMBER');
  });

  it('계정 종류가 없는 actor도 그대로 넘겨 counter가 세지 않게 한다', async () => {
    vi.mocked(changePassword).mockResolvedValueOnce({ success: true } as never);

    await useCases.changePassword(
      { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
      'OldPass1234',
      'NewPass1234',
    );

    expect(journeyMetrics.recordPasswordChangeStep).toHaveBeenCalledWith('complete', undefined);
  });

  it('거부되거나 실패한 비밀번호 변경은 세지 않는다', async () => {
    vi.mocked(changePassword).mockResolvedValueOnce({
      success: false,
      code: 'AUTH_REAUTHENTICATION_REQUIRED',
    } as never);
    vi.mocked(changePassword).mockRejectedValueOnce(new Error('database down'));

    await useCases.changePassword(member, 'OldPass1234', 'NewPass1234');
    await expect(useCases.changePassword(member, 'OldPass1234', 'NewPass1234')).rejects.toThrow(
      'database down',
    );

    expect(journeyMetrics.recordPasswordChangeStep).not.toHaveBeenCalled();
  });

  it('이메일 code 변경이 끝나도 같은 완료 단계를 한 번 센다', async () => {
    vi.mocked(changePasswordWithEmailCode).mockResolvedValueOnce({ success: true } as never);

    await useCases.changePasswordWithEmailCode(member, 'raw-grant', 'NewPass1234');

    expect(journeyMetrics.recordPasswordChangeStep.mock.calls).toEqual([['complete', 'MEMBER']]);
    expect(credentialMetrics.recordTransition).toHaveBeenCalledWith('change_password', 'committed');
  });

  it('거부되거나 실패한 이메일 code 변경은 세지 않는다', async () => {
    vi.mocked(changePasswordWithEmailCode).mockResolvedValueOnce({
      success: false,
      code: 'AUTH_CHANGE_PASSWORD_RESTART_REQUIRED',
    } as never);
    vi.mocked(changePasswordWithEmailCode).mockRejectedValueOnce(new Error('database down'));

    await useCases.changePasswordWithEmailCode(member, 'raw-grant', 'NewPass1234');
    await expect(
      useCases.changePasswordWithEmailCode(member, 'raw-grant', 'NewPass1234'),
    ).rejects.toThrow('database down');

    expect(journeyMetrics.recordPasswordChangeStep).not.toHaveBeenCalled();
    expect(credentialMetrics.recordTransition.mock.calls).toEqual([
      ['change_password', 'rejected'],
      ['change_password', 'failed'],
    ]);
  });

  it('login command에 여정 counter를 넘긴다', async () => {
    vi.mocked(login).mockResolvedValueOnce({ success: true });

    await useCases.login('test@kangwon.ac.kr', 'Pass1234', false);

    expect(vi.mocked(login).mock.calls[0]?.[0]).toMatchObject({ journeyMetrics });
  });
});
