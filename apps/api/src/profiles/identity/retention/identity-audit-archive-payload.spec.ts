import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../platform/database/prisma.service.js';
import type { ArchiveJobWorkItem } from '../../../retention/archive-jobs/archive-job.types.js';
import { retainVaultPayloadTx } from '../../../retention/vault/retained-vault.service.js';
import { archiveAcademicIdentityAuditJob } from './academic-identity-audit-archive.handler.js';
import { archiveNicknameAuditJob } from './nickname-audit-archive.handler.js';

vi.mock('../../../retention/retained-identities/retained-identity-hold.query.js', () => ({
  loadRetainedIdentityForCaseTx: vi.fn().mockResolvedValue({
    retentionCaseReason: 'ACCOUNT_DELETION',
    retentionHoldUntil: new Date('2029-06-01T00:00:00.000Z'),
    legalHoldReason: null,
  }),
}));
vi.mock('../../../retention/vault/retention-case.repository.js', () => ({
  ensureRetentionCaseTx: vi.fn().mockResolvedValue({ id: 'case-1' }),
}));
vi.mock('../../../retention/vault/retained-vault.service.js', () => ({
  retainVaultPayloadTx: vi.fn().mockResolvedValue({ id: 'vault-1' }),
}));

const now = new Date('2026-06-01T00:00:00.000Z');
const job = {
  id: 'job-1',
  target: 'NICKNAME_AUDIT',
  userId: 'user-a',
  retainedIdentityId: 'retained-a',
} as unknown as ArchiveJobWorkItem;
const options = {} as Parameters<typeof archiveNicknameAuditJob>[3];

// An operator change carries who else acted (operator, approval, report, case, sanction). None of it may reach the
// retained payload: only the subject's own change and whether the subject made it (data-retention.md DR-R24).
const operatorChange = {
  actorType: 'OPERATOR',
  actorId: 'operator-1',
  approvalReference: 'approval-1',
  reportId: 'report-1',
  moderationCaseId: 'case-9',
  sanctionId: 'sanction-1',
  seasonId: 'season-1',
  participantId: 'participant-1',
  metadata: { note: 'operator note' },
  changedAt: new Date('2026-05-02T00:00:00.000Z'),
};
const subjectChange = {
  actorType: 'USER',
  actorId: 'user-a',
  approvalReference: null,
  reportId: null,
  moderationCaseId: null,
  sanctionId: null,
  seasonId: null,
  participantId: null,
  metadata: null,
  changedAt: new Date('2026-05-01T00:00:00.000Z'),
};

function makePrisma(model: string, events: Array<Record<string, unknown>>) {
  const tx = {
    [model]: {
      updateMany: vi.fn().mockResolvedValue({ count: events.length }),
      findMany: vi.fn().mockResolvedValue(events),
      update: vi.fn().mockResolvedValue({}),
    },
  };
  const prisma = {
    runSerializableTransaction: vi.fn(<T>(work: (client: typeof tx) => Promise<T>) => work(tx)),
  } as unknown as PrismaService;
  return { prisma, tx };
}

function storedPlaintexts() {
  return vi.mocked(retainVaultPayloadTx).mock.calls.map(([, input]) => input.plaintext);
}

describe('identity audit archive payload', () => {
  beforeEach(() => {
    vi.mocked(retainVaultPayloadTx).mockClear();
  });

  it('닉네임 보관 payload는 본인 변경 사건만 담고 운영자·승인·신고·조치 id를 담지 않는다', async () => {
    const { prisma } = makePrisma('userDisplayIdentityNicknameChangeEvent', [
      {
        id: 'nickname-self',
        userId: 'user-a',
        previousNickname: '이전A',
        nextNickname: '유저가',
        ...subjectChange,
      },
      {
        id: 'nickname-operator',
        userId: 'user-a',
        previousNickname: '유저가',
        nextNickname: '변경됨',
        ...operatorChange,
      },
    ]);

    await expect(archiveNicknameAuditJob(prisma, job, now, options)).resolves.toEqual({ ok: true });

    expect(storedPlaintexts()).toEqual([
      {
        schemaVersion: 2,
        eventId: 'nickname-self',
        previousNickname: '이전A',
        nextNickname: '유저가',
        changedAt: '2026-05-01T00:00:00.000Z',
        changedBySubject: true,
      },
      {
        schemaVersion: 2,
        eventId: 'nickname-operator',
        previousNickname: '유저가',
        nextNickname: '변경됨',
        changedAt: '2026-05-02T00:00:00.000Z',
        changedBySubject: false,
      },
    ]);
  });

  it('학업 신원 보관 payload는 운영자가 연 기회로 고친 본인 변경 사건만 담고 행위자 id를 담지 않는다', async () => {
    const { prisma } = makePrisma('userAcademicIdentityChangeEvent', [
      {
        id: 'academic-granted',
        userId: 'user-a',
        previousCollegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
        nextCollegeCode: 'CHUNCHEON_NURSING',
        previousBirthYear: 2002,
        nextBirthYear: 2003,
        source: 'USER_SELF',
        reason: 'USER_CORRECTION',
        actorType: 'USER',
        actorId: 'user-a',
        seasonId: null,
        participantId: null,
        changedAt: new Date('2026-05-02T00:00:00.000Z'),
      },
    ]);

    await expect(archiveAcademicIdentityAuditJob(prisma, job, now, options)).resolves.toEqual({
      ok: true,
    });

    expect(storedPlaintexts()).toEqual([
      {
        schemaVersion: 2,
        eventId: 'academic-granted',
        previousCollegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
        nextCollegeCode: 'CHUNCHEON_NURSING',
        previousBirthYear: 2002,
        nextBirthYear: 2003,
        changedAt: '2026-05-02T00:00:00.000Z',
        changedBySubject: true,
      },
    ]);
  });
});
