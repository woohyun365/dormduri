import { describe, expect, it, vi } from 'vitest';
import { CurrentUserNicknameCheckAdmissionService } from './current-user-nickname-check-admission.service.js';

describe('CurrentUserNicknameCheckAdmissionService', () => {
  it('spends a 20 per minute budget on a key fingerprinted from the member id', async () => {
    const storage = {
      increment: vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      }),
    };
    const service = new CurrentUserNicknameCheckAdmissionService(storage);

    await expect(service.consume('user-1')).resolves.toBeNull();

    expect(storage.increment).toHaveBeenCalledWith(
      expect.stringMatching(/^profiles:me:nickname-check:[0-9a-f]{64}$/u),
      60_000,
      20,
      60_000,
      'current-user-nickname-check',
    );
    expect(storage.increment.mock.calls[0]![0]).not.toContain('user-1');
  });

  it('gives different members different keys and the same member the same key', async () => {
    const storage = {
      increment: vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      }),
    };
    const service = new CurrentUserNicknameCheckAdmissionService(storage);

    await service.consume('user-1');
    await service.consume('user-1');
    await service.consume('user-2');

    const keys = storage.increment.mock.calls.map((call: unknown[]) => call[0]);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('returns at least one Retry-After second for a blocked budget', async () => {
    const storage = {
      increment: vi
        .fn()
        .mockResolvedValueOnce({
          totalHits: 21,
          timeToExpire: 58,
          isBlocked: true,
          timeToBlockExpire: 57,
        })
        .mockResolvedValueOnce({
          totalHits: 22,
          timeToExpire: 1,
          isBlocked: true,
          timeToBlockExpire: 0,
        }),
    };
    const service = new CurrentUserNicknameCheckAdmissionService(storage);

    await expect(service.consume('user-1')).resolves.toBe(57);
    await expect(service.consume('user-1')).resolves.toBe(1);
  });
});
