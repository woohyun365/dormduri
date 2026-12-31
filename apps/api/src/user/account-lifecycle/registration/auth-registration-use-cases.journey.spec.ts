import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signup } from './signup.command.js';
import { AuthRegistrationUseCases } from './auth-registration-use-cases.service.js';

vi.mock('./signup.command.js', () => ({ signup: vi.fn() }));

describe('AuthRegistrationUseCases product journey counter (D-PO7)', () => {
  const journeyMetrics = { recordSignupStep: vi.fn() };
  const useCases = new AuthRegistrationUseCases(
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
    {} as never,
    undefined,
    undefined,
    journeyMetrics as never,
  );
  const input = { email: 'test@kangwon.ac.kr' } as never;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('가입이 끝나면 완료 단계를 센다', async () => {
    vi.mocked(signup).mockResolvedValueOnce({ success: true });

    await useCases.signup(input, 'grant');

    expect(journeyMetrics.recordSignupStep).toHaveBeenCalledTimes(1);
    expect(journeyMetrics.recordSignupStep).toHaveBeenCalledWith('complete');
  });

  it('거부되거나 실패한 가입은 세지 않는다', async () => {
    vi.mocked(signup).mockResolvedValueOnce({ success: false, code: 'X' });
    vi.mocked(signup).mockRejectedValueOnce(new Error('database down'));

    await useCases.signup(input, 'grant');
    await expect(useCases.signup(input, 'grant')).rejects.toThrow('database down');

    expect(journeyMetrics.recordSignupStep).not.toHaveBeenCalled();
  });
});
