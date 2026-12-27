import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '#platform/database/prisma.service.js';
import {
  LEGAL_REVISION_NOTICE_TRANSACTION_TIMEOUT_MS,
  LegalRevisionNoticeCommand,
} from './legal-revision-notice.command.js';

const NOW = new Date('2026-12-09T03:00:00.000Z');

function makePrisma() {
  const tx = {
    $queryRawTyped: vi.fn().mockResolvedValue([{ lockAcquired: 1 }]),
    legalRevisionNotice: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
    },
    legalDocumentVersion: {
      findUnique: vi.fn().mockResolvedValue({ withdrawnAt: null }),
    },
  };
  const prisma = {
    legalDocumentVersion: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'terms-significant',
          kind: 'TERMS_OF_SERVICE',
          effectiveDate: new Date('2027-01-09T00:00:00.000Z'),
          changeSummary: '중대한 변경 요약',
        },
      ]),
    },
    runSerializableTransaction: vi.fn((work: (client: unknown) => Promise<unknown>) => work(tx)),
  };
  return { prisma, tx };
}

describe('LegalRevisionNoticeCommand', () => {
  it('판마다 회원 수에 맞춘 시간 상한의 Serializable transaction 하나에서 메일과 안내 기록을 만든다', async () => {
    const { prisma, tx } = makePrisma();
    const append = vi.fn().mockResolvedValue(20_000);
    const command = new LegalRevisionNoticeCommand(prisma as unknown as PrismaService);

    await expect(command.queueDueNotices(NOW, append)).resolves.toEqual({
      noticedVersions: 1,
      queuedMails: 20_000,
    });
    expect(prisma.runSerializableTransaction).toHaveBeenCalledTimes(1);
    expect(prisma.runSerializableTransaction).toHaveBeenCalledWith(expect.any(Function), 3, {
      timeoutMs: LEGAL_REVISION_NOTICE_TRANSACTION_TIMEOUT_MS,
    });
    expect(LEGAL_REVISION_NOTICE_TRANSACTION_TIMEOUT_MS).toBeGreaterThan(5_000);
    expect(append).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ legalVersionId: 'terms-significant' }),
      NOW,
    );
    expect(tx.legalRevisionNotice.create).toHaveBeenCalledWith({
      data: { legalVersionId: 'terms-significant', recipientCount: 20_000, createdAt: NOW },
    });
  });
});
