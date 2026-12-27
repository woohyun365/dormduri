import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { SafetyCarryoverSourceRegistry } from '#user/account-lifecycle/ports/account-carryover-source.port.js';
import {
  LedgerEnforcementHoldSourceRegistry,
  OpenReportHoldSourceRegistry,
  RegistrationBlockSourceRegistry,
} from '#user/account-lifecycle/ports/account-deletion-hold-source.port.js';
import { SafetyAccountDeletionSourcesRegistration } from './account-deletion-sources.registration.js';

const SINCE = new Date('2023-05-25T00:00:00.000Z');
const DELETED_AT = new Date('2026-05-24T00:00:00.000Z');
const INPUT = { userId: 'user-1', since: SINCE, deletedAt: DELETED_AT };
const FOUND_OR_NOT = [
  ['있으면', { id: 'record-1' }, true],
  ['없으면', null, false],
] as const;

async function createSources() {
  const app = await Test.createTestingModule({
    providers: [
      OpenReportHoldSourceRegistry,
      LedgerEnforcementHoldSourceRegistry,
      RegistrationBlockSourceRegistry,
      SafetyCarryoverSourceRegistry,
      SafetyAccountDeletionSourcesRegistration,
    ],
  }).compile();
  return {
    openReport: app.get(OpenReportHoldSourceRegistry),
    ledger: app.get(LedgerEnforcementHoldSourceRegistry),
    registrationBlock: app.get(RegistrationBlockSourceRegistry),
  };
}

describe('SafetyAccountDeletionSourcesRegistration', () => {
  it.each(FOUND_OR_NOT)(
    '탈퇴하는 회원을 대상으로 한 열린 신고가 %s 그대로 답한다',
    async (_, row, expected) => {
      const { openReport } = await createSources();
      const findFirst = vi.fn().mockResolvedValue(row);

      await expect(
        openReport.hasHoldRecordTx({ reportCase: { findFirst } } as never, INPUT),
      ).resolves.toBe(expected);
      expect(findFirst).toHaveBeenCalledExactlyOnceWith({
        where: { targetUserId: 'user-1', status: { in: ['SUBMITTED', 'IN_REVIEW'] } },
        select: { id: true },
      });
    },
  );

  it.each(FOUND_OR_NOT)(
    '기간 안이거나 아직 걸려 있는 제재가 %s 그대로 답한다',
    async (_, row, expected) => {
      const { ledger } = await createSources();
      const sanction = { findFirst: vi.fn().mockResolvedValue(row) };
      const contentMeasure = { findFirst: vi.fn().mockResolvedValue(null) };

      await expect(
        ledger.hasHoldRecordTx({ sanction, contentMeasure } as never, INPUT),
      ).resolves.toBe(expected);
      expect(sanction.findFirst).toHaveBeenCalledExactlyOnceWith({
        where: {
          targetUserId: 'user-1',
          kind: { not: 'FEEDBACK' },
          revokedAt: null,
          OR: [
            { createdAt: { gte: SINCE } },
            {
              kind: { in: ['CONTENT_RESTRICTION', 'SUSPENSION', 'PERMANENT_BAN'] },
              OR: [{ endsAt: null }, { endsAt: { gt: DELETED_AT } }],
            },
          ],
        },
        select: { id: true },
      });
    },
  );

  it('제재가 없으면 기간 안에 숨기거나 지운 글도 본다', async () => {
    const { ledger } = await createSources();
    const sanction = { findFirst: vi.fn().mockResolvedValue(null) };
    const contentMeasure = { findFirst: vi.fn().mockResolvedValue({ id: 'measure-1' }) };

    await expect(
      ledger.hasHoldRecordTx({ sanction, contentMeasure } as never, INPUT),
    ).resolves.toBe(true);
    expect(contentMeasure.findFirst).toHaveBeenCalledExactlyOnceWith({
      where: {
        targetUserId: 'user-1',
        status: { in: ['HIDDEN', 'DELETED'] },
        createdAt: { gte: SINCE },
      },
      select: { id: true },
    });
  });

  it.each([
    ['열린 신고가 있으면 3년 동안 막는다', true],
    ['열린 신고도 제재도 없으면 막지 않는다', false],
  ])('재가입 제한: %s', async (_, reportOpen) => {
    const { registrationBlock } = await createSources();
    const findMany = vi.fn().mockResolvedValue([]);

    await expect(
      registrationBlock.findBlockTx({ sanction: { findMany } } as never, {
        userId: 'user-1',
        deletedAt: DELETED_AT,
        reportOpen,
      }),
    ).resolves.toEqual(
      reportOpen
        ? {
            reason: 'PENDING_DECISION',
            sanctionId: null,
            blockedUntil: new Date(DELETED_AT.getTime() + 365 * 3 * 24 * 60 * 60 * 1_000),
          }
        : null,
    );
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: {
          targetUserId: 'user-1',
          kind: { in: ['SUSPENSION', 'PERMANENT_BAN'] },
          revokedAt: null,
          OR: [{ endsAt: null }, { endsAt: { gt: DELETED_AT } }],
        },
      }),
    );
  });
});
