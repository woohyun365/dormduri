import { describe, expect, it, vi } from 'vitest';
import { IdentityEditLockRegistry } from '../../profiles/ports/identity-edit-lock.port.js';
import {
  SeasonIdentityEditLock,
  SeasonIdentityEditLockRegistration,
} from './season-identity-edit-lock.js';

const NOW = new Date('2026-05-21T00:00:00.000Z');
const USER = { id: 'user-1', campus: 'CHUNCHEON' as const };

function currentParticipant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'participant-1',
    seasonId: 'season-1',
    userId: 'user-1',
    participationIntent: 'REGISTERED',
    registeredAt: new Date('2026-05-10T00:00:00.000Z'),
    declinedAt: null,
    dormitoryId: 'dasan',
    dormitorySelectionState: 'ASSIGNED',
    participantStatus: 'ACTIVE',
    campusCodeSnapshot: 'CHUNCHEON',
    genderSnapshot: 'M',
    joinedAt: new Date('2026-05-01T00:00:00.000Z'),
    activatedAt: new Date('2026-05-01T00:00:00.000Z'),
    matchedAt: null,
    withdrawnAt: null,
    expiredAt: null,
    hiddenByAdminAt: null,
    hiddenReasonCode: null,
    hiddenReasonDetail: null,
    deactivatedAt: null,
    createdAt: new Date('2026-05-01T00:00:00.000Z'),
    updatedAt: new Date('2026-05-01T00:00:00.000Z'),
    profile: null,
    ...overrides,
  };
}

function createLock(input: { season: unknown; participant?: unknown }) {
  const seasonContext = { getCurrentSeasonContext: vi.fn().mockResolvedValue(input.season) };
  const client = {
    seasonParticipant: { findUnique: vi.fn().mockResolvedValue(input.participant ?? null) },
  };
  return {
    seasonContext,
    client,
    lock: new SeasonIdentityEditLock(seasonContext as never),
  };
}

describe('season identity edit lock', () => {
  it('current season이 없으면 participant query 없이 잠그지 않는다', async () => {
    const { lock, client } = createLock({ season: null });

    await expect(lock.isLockedBySeason(client as never, USER, NOW)).resolves.toBe(false);

    expect(client.seasonParticipant.findUnique).not.toHaveBeenCalled();
  });

  it('current season registered participant를 받은 client로 읽어 잠근다', async () => {
    const { lock, client, seasonContext } = createLock({
      season: { season: { id: 'season-1' }, state: 'SEASON_OPEN' },
      participant: currentParticipant(),
    });

    await expect(lock.isLockedBySeason(client as never, USER, NOW)).resolves.toBe(true);

    expect(seasonContext.getCurrentSeasonContext).toHaveBeenCalledWith('CHUNCHEON', NOW);
    expect(client.seasonParticipant.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { seasonId_userId: { seasonId: 'season-1', userId: 'user-1' } },
      }),
    );
  });

  it('등록을 마치지 않은 participant는 잠그지 않는다', async () => {
    const { lock, client } = createLock({
      season: { season: { id: 'season-1' }, state: 'SEASON_OPEN' },
      participant: currentParticipant({ participationIntent: 'UNDECIDED', registeredAt: null }),
    });

    await expect(lock.isLockedBySeason(client as never, USER, NOW)).resolves.toBe(false);
  });

  it('profiles가 정한 port에 구현을 등록한다', async () => {
    const registry = new IdentityEditLockRegistry();
    const { lock, client } = createLock({ season: null });
    new SeasonIdentityEditLockRegistration(registry, lock);

    expect(registry.isRegistered).toBe(true);
    await expect(registry.isLockedBySeason(client as never, USER, NOW)).resolves.toBe(false);
  });
});
