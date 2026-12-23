import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@repo/database/client';
import {
  loadAddedIdentityHoldsTx,
  loadRetainedIdentityForCaseTx,
} from './retained-identity-hold.query.js';

const day = (date: string) => new Date(`${date}T00:00:00.000Z`);

const snapshot = {
  retentionCaseId: 'withdrawal-case',
  holdReason: 'ACCOUNT_DELETION',
  holdUntil: day('2026-05-23'),
  releasedAt: null as Date | null,
  createdAt: day('2026-05-18'),
  retentionCase: {
    legalHoldReason: null as string | null,
    sourceTable: 'RetainedIdentity' as string | null,
    sourceId: 'identity-a' as string | null,
  },
};
const approved = {
  retentionCaseId: 'approved-case',
  holdReason: 'LEGAL_HOLD',
  holdUntil: null as Date | null,
  releasedAt: null as Date | null,
  createdAt: day('2026-05-20'),
  retentionCase: {
    legalHoldReason: '지어낸 법적 사유' as string | null,
    sourceTable: 'AdminApprovalRequest' as string | null,
    sourceId: 'request-a' as string | null,
  },
};

type HoldRow = typeof snapshot | typeof approved;

function anchorTx(holds: HoldRow[] | null) {
  return {
    retainedIdentity: { findUnique: vi.fn().mockResolvedValue(holds && { holds }) },
  } as unknown as Prisma.TransactionClient;
}

describe('loadRetainedIdentityForCaseTx', () => {
  it('더해진 보존이 있어도 탈퇴 때 만든 보존의 사유와 기한을 준다', async () => {
    await expect(
      loadRetainedIdentityForCaseTx(anchorTx([approved, snapshot]), 'identity-a'),
    ).resolves.toEqual({
      retentionCaseReason: 'ACCOUNT_DELETION',
      retentionHoldUntil: day('2026-05-23'),
      legalHoldReason: null,
    });
  });

  it('탈퇴 때 만든 보존이 풀렸으면 푼 시각이 기한이다', async () => {
    const released = { ...snapshot, holdUntil: null, releasedAt: day('2026-05-21') };

    await expect(
      loadRetainedIdentityForCaseTx(anchorTx([released, approved]), 'identity-a'),
    ).resolves.toMatchObject({ retentionHoldUntil: day('2026-05-21') });
  });

  it('탈퇴 때 만든 보존을 가릴 수 없으면 풀리지 않은 보존 가운데 사유가 가장 앞선 것을 준다', async () => {
    const unknownSource = {
      ...snapshot,
      retentionCase: { ...snapshot.retentionCase, sourceTable: null, sourceId: null },
    };
    const releasedLegal = { ...approved, releasedAt: day('2026-05-21') };

    await expect(
      loadRetainedIdentityForCaseTx(anchorTx([unknownSource, approved]), 'identity-a'),
    ).resolves.toMatchObject({ retentionCaseReason: 'LEGAL_HOLD', retentionHoldUntil: null });
    await expect(
      loadRetainedIdentityForCaseTx(anchorTx([unknownSource, releasedLegal]), 'identity-a'),
    ).resolves.toMatchObject({ retentionCaseReason: 'ACCOUNT_DELETION' });
  });

  it('식별 정보가 없거나 남은 보존이 없으면 실패한다', async () => {
    await expect(loadRetainedIdentityForCaseTx(anchorTx(null), 'identity-a')).rejects.toThrow(
      'IDENTITY_ANCHOR_NOT_FOUND',
    );
    await expect(
      loadRetainedIdentityForCaseTx(
        anchorTx([{ ...approved, releasedAt: day('2026-05-21') }]),
        'identity-a',
      ),
    ).rejects.toThrow('IDENTITY_ANCHOR_HOLD_NOT_FOUND');
  });
});

describe('loadAddedIdentityHoldsTx', () => {
  it('탈퇴 때 만든 보존은 빼고, 원천이 없는 case의 보존은 준다', async () => {
    const withoutSource = {
      ...approved,
      retentionCaseId: 'no-source-case',
      retentionCase: { sourceTable: null, sourceId: null },
    };
    const findMany = vi.fn().mockResolvedValue([snapshot, approved, withoutSource]);
    const tx = { retainedIdentityHold: { findMany } } as unknown as Prisma.TransactionClient;

    const added = await loadAddedIdentityHoldsTx(tx, 'identity-a');

    expect(added.map(({ retentionCaseId }) => retentionCaseId)).toEqual([
      'approved-case',
      'no-source-case',
    ]);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { retainedIdentityId: 'identity-a', releasedAt: null } }),
    );
  });
});
