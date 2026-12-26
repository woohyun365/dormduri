import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DisplayIdentityRepository } from './display-identity.repository.js';

describe('display identity repository', () => {
  const client = {
    userDisplayIdentity: {
      findUnique: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('typed repository는 normalized nickname owner만 반환한다', async () => {
    client.userDisplayIdentity.findUnique.mockResolvedValue({ userId: 'owner-1' });
    const repository = new DisplayIdentityRepository(client as never);

    await expect(repository.findNicknameOwner('niceguy')).resolves.toBe('owner-1');
    expect(client.userDisplayIdentity.findUnique).toHaveBeenCalledWith({
      where: { nicknameNormalized: 'niceguy' },
      select: { userId: true },
    });
  });
});
