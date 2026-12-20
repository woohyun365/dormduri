import { describe, expect, it, vi } from 'vitest';
import {
  extendHoldUntil,
  placeRetentionHoldTx,
  releaseRetentionHoldTx,
  resolveDisposeAfter,
  type PlaceRetentionHoldInput,
} from './holds.js';

type TypedSqlLike = { sql: string; values: readonly unknown[] };
type HoldRow = { holdUntil: Date | null; releasedAt: Date | null };

const may1 = new Date('2026-05-01T00:00:00.000Z');
const may10 = new Date('2026-05-10T00:00:00.000Z');
const may20 = new Date('2026-05-20T00:00:00.000Z');

function makeTx(options: {
  locked?: boolean;
  existing?: HoldRow | null;
  unreleasedOthers?: Array<{ holdUntil: Date | null }>;
}) {
  const holdModel = () => ({
    findUnique: vi.fn().mockResolvedValue(options.existing ?? null),
    upsert: vi.fn().mockResolvedValue({}),
    update: vi.fn().mockResolvedValue({}),
    findMany: vi.fn().mockResolvedValue(options.unreleasedOthers ?? []),
  });
  return {
    $queryRawTyped: vi
      .fn<(query: TypedSqlLike) => Promise<Array<{ id: string }>>>()
      .mockResolvedValue(options.locked === false ? [] : [{ id: 'held-1' }]),
    retainedIdentityHold: holdModel(),
    retainedIdentity: { update: vi.fn().mockResolvedValue({}) },
    retainedVaultObjectHold: holdModel(),
    retainedVaultObject: { update: vi.fn().mockResolvedValue({}) },
  };
}

function identityHold(holdUntil: Date | null): PlaceRetentionHoldInput {
  return {
    subject: { kind: 'retained-identity', id: 'held-1' },
    retentionCaseId: 'case-1',
    holdReason: 'ACCOUNT_DELETION',
    holdUntil,
  };
}

describe('resolveDisposeAfter', () => {
  it('풀리지 않은 hold 가운데 가장 늦은 끝을 고른다', () => {
    expect(resolveDisposeAfter([may10, may20, may1])).toEqual(may20);
    expect(resolveDisposeAfter([may1])).toEqual(may1);
  });

  it('끝이 없는 hold가 하나라도 있으면 기한도 없다', () => {
    expect(resolveDisposeAfter([may20, null, may1])).toBeNull();
    expect(resolveDisposeAfter([null])).toBeNull();
  });
});

describe('extendHoldUntil', () => {
  it('다시 걸면 더 늦은 끝을 남기고 앞당기지 않는다', () => {
    expect(extendHoldUntil(may10, may20)).toEqual(may20);
    expect(extendHoldUntil(may20, may10)).toEqual(may20);
  });

  it('끝이 없는 쪽이 어느 끝보다 이긴다', () => {
    expect(extendHoldUntil(null, may20)).toBeNull();
    expect(extendHoldUntil(may20, null)).toBeNull();
  });
});

describe('placeRetentionHoldTx', () => {
  it('잡을 행이 없으면 hold를 쓰지 않고 실패한다', async () => {
    const tx = makeTx({ locked: false });

    await expect(placeRetentionHoldTx(tx as never, identityHold(may10))).rejects.toThrow(
      '[retention-hold] retained identity not found',
    );
    expect(tx.retainedIdentityHold.upsert).not.toHaveBeenCalled();
    expect(tx.retainedIdentity.update).not.toHaveBeenCalled();
  });

  it('hold를 쓰기 전에 잡은 행을 먼저 잠근다', async () => {
    const tx = makeTx({});

    await placeRetentionHoldTx(tx as never, identityHold(may10));

    const [[query]] = tx.$queryRawTyped.mock.calls as [[TypedSqlLike]];
    expect(query.sql).toContain('"RetainedIdentity"');
    expect(query.sql).toContain('FOR NO KEY UPDATE');
    expect(query.values).toEqual(['held-1']);
    expect(tx.$queryRawTyped.mock.invocationCallOrder[0]).toBeLessThan(
      tx.retainedIdentityHold.upsert.mock.invocationCallOrder[0]!,
    );
  });

  it('풀리지 않은 hold를 다시 걸면 더 늦은 끝을 남긴다', async () => {
    const tx = makeTx({ existing: { holdUntil: may20, releasedAt: null } });

    await placeRetentionHoldTx(tx as never, identityHold(may10));

    expect(tx.retainedIdentityHold.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: {
          holdReason: 'ACCOUNT_DELETION',
          holdUntil: may20,
          releasedAt: null,
          releaseReason: null,
        },
      }),
    );
    expect(tx.retainedIdentity.update).toHaveBeenCalledWith({
      where: { id: 'held-1' },
      data: { disposeAfter: may20 },
    });
  });

  it('풀린 hold를 다시 걸면 요청한 끝에서 새로 시작한다', async () => {
    const tx = makeTx({ existing: { holdUntil: may20, releasedAt: may1 } });

    await placeRetentionHoldTx(tx as never, identityHold(may10));

    expect(tx.retainedIdentityHold.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: {
          holdReason: 'ACCOUNT_DELETION',
          holdUntil: may10,
          releasedAt: null,
          releaseReason: null,
        },
      }),
    );
  });

  it('같은 transaction에서 풀리지 않은 hold 모두로 disposeAfter를 다시 쓴다', async () => {
    const tx = makeTx({ unreleasedOthers: [{ holdUntil: may20 }, { holdUntil: may1 }] });

    await placeRetentionHoldTx(tx as never, identityHold(may10));

    expect(tx.retainedIdentityHold.findMany).toHaveBeenCalledWith({
      where: { retainedIdentityId: 'held-1', releasedAt: null },
      select: { holdUntil: true },
    });
    expect(tx.retainedIdentity.update).toHaveBeenCalledWith({
      where: { id: 'held-1' },
      data: { disposeAfter: may20 },
    });
  });

  it('끝이 없는 hold가 남아 있으면 disposeAfter를 비운다', async () => {
    const tx = makeTx({ unreleasedOthers: [{ holdUntil: null }] });

    await placeRetentionHoldTx(tx as never, identityHold(may10));

    expect(tx.retainedIdentity.update).toHaveBeenCalledWith({
      where: { id: 'held-1' },
      data: { disposeAfter: null },
    });
  });

  it('보관 객체도 같은 규칙으로 잠그고 hold와 disposeAfter를 쓴다', async () => {
    const tx = makeTx({ unreleasedOthers: [{ holdUntil: may1 }] });

    await placeRetentionHoldTx(tx as never, {
      subject: { kind: 'retained-vault-object', id: 'object-1' },
      retentionCaseId: 'case-1',
      holdReason: 'ACCOUNT_DELETION',
      holdUntil: may10,
    });

    const [[query]] = tx.$queryRawTyped.mock.calls as [[TypedSqlLike]];
    expect(query.sql).toContain('"RetainedVaultObject"');
    expect(query.values).toEqual(['object-1']);
    expect(tx.retainedVaultObjectHold.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          retainedVaultObjectId: 'object-1',
          retentionCaseId: 'case-1',
          holdReason: 'ACCOUNT_DELETION',
          holdUntil: may10,
        },
      }),
    );
    expect(tx.retainedVaultObject.update).toHaveBeenCalledWith({
      where: { id: 'object-1' },
      data: { disposeAfter: may10 },
    });
    expect(tx.retainedIdentityHold.upsert).not.toHaveBeenCalled();
  });
});

describe('releaseRetentionHoldTx', () => {
  const release = {
    subject: { kind: 'retained-identity', id: 'held-1' },
    retentionCaseId: 'case-1',
    releaseReason: 'LEGAL_HOLD_ENDED',
    releasedAt: may10,
  } as const;

  it('행을 잠근 뒤 hold에 해제 시각·사유를 쓰고 남은 hold로 disposeAfter를 다시 쓴다', async () => {
    const tx = makeTx({
      existing: { holdUntil: null, releasedAt: null },
      unreleasedOthers: [{ holdUntil: may20 }],
    });

    await expect(releaseRetentionHoldTx(tx as never, release)).resolves.toEqual({ released: true });

    expect(tx.$queryRawTyped.mock.invocationCallOrder[0]).toBeLessThan(
      tx.retainedIdentityHold.update.mock.invocationCallOrder[0]!,
    );
    expect(tx.retainedIdentityHold.update).toHaveBeenCalledWith({
      where: {
        retainedIdentityId_retentionCaseId: {
          retainedIdentityId: 'held-1',
          retentionCaseId: 'case-1',
        },
      },
      data: { releasedAt: may10, releaseReason: 'LEGAL_HOLD_ENDED' },
    });
    expect(tx.retainedIdentity.update).toHaveBeenCalledWith({
      where: { id: 'held-1' },
      data: { disposeAfter: may20 },
    });
  });

  it('남은 hold가 없으면 해제 시각을 disposeAfter로 써서 다음 정리가 가져가게 한다', async () => {
    const tx = makeTx({ existing: { holdUntil: null, releasedAt: null } });

    await releaseRetentionHoldTx(tx as never, release);

    expect(tx.retainedIdentity.update).toHaveBeenCalledWith({
      where: { id: 'held-1' },
      data: { disposeAfter: may10 },
    });
  });

  it('이미 풀린 hold는 그대로 두고 released false를 돌려준다', async () => {
    const tx = makeTx({ existing: { holdUntil: may20, releasedAt: may1 } });

    await expect(releaseRetentionHoldTx(tx as never, release)).resolves.toEqual({
      released: false,
    });
    expect(tx.retainedIdentityHold.update).not.toHaveBeenCalled();
    expect(tx.retainedIdentity.update).not.toHaveBeenCalled();
  });

  it('없는 hold·없는 행·자유 문장 사유는 쓰지 않고 실패한다', async () => {
    await expect(releaseRetentionHoldTx(makeTx({}) as never, release)).rejects.toThrow(
      '[retention-hold] hold not found',
    );
    await expect(
      releaseRetentionHoldTx(makeTx({ locked: false }) as never, release),
    ).rejects.toThrow('[retention-hold] retained identity not found');
    const tx = makeTx({ existing: { holdUntil: null, releasedAt: null } });
    await expect(
      releaseRetentionHoldTx(tx as never, { ...release, releaseReason: '수사 종료' }),
    ).rejects.toThrow('release reason');
    expect(tx.$queryRawTyped).not.toHaveBeenCalled();
  });

  it('보관 객체 hold도 같은 규칙으로 푼다', async () => {
    const tx = makeTx({ existing: { holdUntil: null, releasedAt: null } });

    await releaseRetentionHoldTx(tx as never, {
      ...release,
      subject: { kind: 'retained-vault-object', id: 'object-1' },
    });

    const [[query]] = tx.$queryRawTyped.mock.calls as [[TypedSqlLike]];
    expect(query.sql).toContain('"RetainedVaultObject"');
    expect(tx.retainedVaultObjectHold.update).toHaveBeenCalledWith({
      where: {
        retainedVaultObjectId_retentionCaseId: {
          retainedVaultObjectId: 'object-1',
          retentionCaseId: 'case-1',
        },
      },
      data: { releasedAt: may10, releaseReason: 'LEGAL_HOLD_ENDED' },
    });
    expect(tx.retainedVaultObject.update).toHaveBeenCalledWith({
      where: { id: 'object-1' },
      data: { disposeAfter: may10 },
    });
  });
});
