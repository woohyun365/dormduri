import { describe, expect, it } from 'vitest';
import { resolveRegistrationBlock, type SanctionInForce } from './registration-block.policy.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const deletedAt = new Date('2026-06-01T00:00:00.000Z');
const latest = new Date(deletedAt.getTime() + 365 * 3 * DAY_MS);
const afterDays = (days: number) => new Date(deletedAt.getTime() + days * DAY_MS);

const ban: SanctionInForce = { id: 'ban', kind: 'PERMANENT_BAN', endsAt: null };
const suspension = (id: string, endsAt: Date | null): SanctionInForce => ({
  id,
  kind: 'SUSPENSION',
  endsAt,
});

describe('resolveRegistrationBlock', () => {
  it('열린 신고도 진행 중인 제재도 없으면 제한이 없다', () => {
    expect(resolveRegistrationBlock({ deletedAt, reportOpen: false, sanctions: [] })).toBeNull();
  });

  it('영구정지가 있으면 그 제재를 이유로 적고 정책의 상한까지 제한한다', () => {
    expect(
      resolveRegistrationBlock({
        deletedAt,
        reportOpen: true,
        sanctions: [suspension('week', afterDays(7)), ban],
      }),
    ).toEqual({ reason: 'PERMANENT_BAN', sanctionId: 'ban', blockedUntil: latest });
  });

  it('끝나지 않은 신고가 있으면 결정 대기로 적고 정책의 상한까지 제한한다', () => {
    expect(
      resolveRegistrationBlock({
        deletedAt,
        reportOpen: true,
        sanctions: [suspension('week', afterDays(7))],
      }),
    ).toEqual({ reason: 'PENDING_DECISION', sanctionId: null, blockedUntil: latest });
  });

  it('정지만 있으면 그 정지가 끝날 때까지 제한한다', () => {
    expect(
      resolveRegistrationBlock({
        deletedAt,
        reportOpen: false,
        sanctions: [suspension('week', afterDays(7)), suspension('month', afterDays(30))],
      }),
    ).toEqual({ reason: 'SUSPENSION', sanctionId: 'month', blockedUntil: afterDays(30) });
  });

  it.each([
    { name: '끝이 없는', endsAt: null },
    { name: '상한보다 늦게 끝나는', endsAt: afterDays(365 * 4) },
  ])('$name 정지도 정책의 상한을 넘지 않는다', ({ endsAt }) => {
    expect(
      resolveRegistrationBlock({
        deletedAt,
        reportOpen: false,
        sanctions: [suspension('week', afterDays(7)), suspension('long', endsAt)],
      }),
    ).toEqual({ reason: 'SUSPENSION', sanctionId: 'long', blockedUntil: latest });
  });
});
