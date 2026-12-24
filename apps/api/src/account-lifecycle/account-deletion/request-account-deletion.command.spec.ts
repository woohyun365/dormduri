import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findAccountIdentifiers } from '../../accounts/records/account-records.reader.js';
import { toAccountRow } from '../../accounts/test-support/account-row.mock.js';
import type {
  PrismaService,
  RetentionWorkerPrismaService,
} from '../../platform/database/prisma.service.js';
import { resolveRetainedIdentityDecision } from '../../retention/retained-identities/retained-identity-decision.policy.js';
import type { SeasonContextPort } from '../../seasons/ports/season-context.port.js';
import { createRequestAccountDeletionCommand } from './request-account-deletion.command.js';

// Spy on the real decision policy to see the whole input the deletion passes to it.
vi.mock(
  '../../retention/retained-identities/retained-identity-decision.policy.js',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../retention/retained-identities/retained-identity-decision.policy.js')
      >();
    return {
      ...actual,
      resolveRetainedIdentityDecision: vi.fn(actual.resolveRetainedIdentityDecision),
    };
  },
);

const NOW = new Date('2026-05-24T00:00:00.000Z');
const DAY_MS = 24 * 60 * 60 * 1_000;
const AUTH_SUBJECT_KEY = 'v1:address-hmac';
const ENFORCEMENT_WINDOW_START = new Date(NOW.getTime() - 365 * 3 * DAY_MS);

function makeSeasonContext() {
  return {
    state: 'SEASON_MATCHING',
    season: { id: 'season-1' },
    schedule: { seasonEnd: '2026-06-30' },
  };
}

function makeDraftParticipant(overrides: Record<string, unknown> = {}) {
  return {
    id: 'participant-1',
    participationIntent: 'UNDECIDED',
    registeredAt: null,
    declinedAt: null,
    dormitoryId: 'dasan',
    dormitorySelectionState: 'SELECTED',
    participantStatus: 'DRAFT',
    hiddenByAdminAt: null,
    deactivatedAt: null,
    profile: { participantId: 'participant-1' },
    ...overrides,
  };
}

function makeDeps(
  options: {
    password?: string;
    deletedAt?: Date | null;
    seasonContext?: ReturnType<typeof makeSeasonContext> | null;
    precheckParticipant?: ReturnType<typeof makeDraftParticipant> | null;
    credentialMissing?: boolean;
    profileBasicsMissing?: boolean;
    tx?: unknown;
  } = {},
) {
  const passwordHash = 'stored-password-hash';
  const tx =
    options.tx ??
    ({
      userAccount: { findUnique: vi.fn() },
      seasonParticipant: { findUnique: vi.fn() },
    } satisfies Record<string, unknown>);
  const prisma = {
    getDatabaseNow: vi.fn().mockResolvedValue(NOW),
    userAccount: {
      findUnique: vi.fn().mockResolvedValue(
        toAccountRow({
          id: 'user-1',
          campus: 'CHUNCHEON',
          passwordHash,
          deletedAt: options.deletedAt ?? null,
          ...(options.profileBasicsMissing ? { profileBasics: null } : {}),
        }),
      ),
    },
    userPasswordCredential: {
      findUnique: vi.fn().mockResolvedValue(options.credentialMissing ? null : { passwordHash }),
    },
    seasonParticipant: {
      findUnique: vi.fn().mockResolvedValue(options.precheckParticipant ?? null),
    },
  };
  const retentionWorkerPrisma = {
    runSerializableTransaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) =>
      callback(tx),
    ),
  };
  const seasonsService = {
    getCurrentSeasonContext: vi.fn().mockResolvedValue(options.seasonContext ?? null),
  };
  const passwordVerifier = {
    verifyAccountPassword: vi
      .fn()
      .mockImplementation(
        (_passwordHash: string, candidatePassword: string) =>
          candidatePassword === (options.password ?? 'Pass1234'),
      ),
  };
  const addressRecordEraser = {
    eraseInTransaction: vi.fn().mockResolvedValue(AUTH_SUBJECT_KEY),
    eraseRecoveryEmailInTransaction: vi.fn().mockResolvedValue(true),
  };
  const sessionEndSignal = { send: vi.fn().mockResolvedValue(undefined) };

  return {
    command: createRequestAccountDeletionCommand({
      prisma: prisma as unknown as PrismaService,
      retentionWorkerPrisma: retentionWorkerPrisma as unknown as RetentionWorkerPrismaService,
      seasonsService: seasonsService as unknown as SeasonContextPort,
      passwordVerifier,
      addressRecordEraser,
      sessionEndSignal,
      accountIdentifiers: { findAccountIdentifiers },
    }),
    addressRecordEraser,
    sessionEndSignal,
    prisma,
    retentionWorkerPrisma,
    seasonsService,
    passwordVerifier,
    tx,
  };
}

function makeAcceptedPathTx(
  holdSources: {
    appeal?: { id: string };
    report?: { id: string };
    participant?: { id: string };
    nicknameEvent?: { id: string };
    message?: { id: string };
  } = {},
) {
  const tx = {
    userAccount: {
      findUnique: vi
        .fn()
        .mockResolvedValueOnce({
          id: 'user-1',
          emailNormalized: 'student@kangwon.ac.kr',
          deletedAt: null,
          displayIdentity: {
            nickname: '기존닉네임',
            nicknameNormalized: '기존닉네임',
          },
        })
        .mockResolvedValueOnce({
          id: 'user-1',
          email: 'student@kangwon.ac.kr',
          emailNormalized: 'student@kangwon.ac.kr',
          deletedAt: null,
        }),
      update: vi.fn().mockResolvedValue({ id: 'user-1' }),
    },
    // The retention hold function locks the retained identity row before it places the hold.
    $queryRawTyped: vi.fn().mockResolvedValue([{ id: 'retained-1' }]),
    userPasswordCredential: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    accountChangeEvent: {
      create: vi.fn().mockResolvedValue({ id: 'account-change-1' }),
    },
    retainedIdentity: {
      upsert: vi.fn().mockResolvedValue({
        id: 'retained-1',
        originalUserId: 'user-1',
        anonymizedActorKey: 'anon-key',
        displayLabel: '탈퇴한 사용자',
        deletedAt: NOW,
      }),
      update: vi.fn().mockResolvedValue({ id: 'retained-1' }),
    },
    retentionCase: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'case-1' }),
    },
    retainedIdentityHold: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({ id: 'hold-1' }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    registrationBlock: {
      create: vi.fn().mockResolvedValue({ id: 'block-1' }),
    },
    seasonParticipantProfileHistory: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    seasonMatchHistoryEntry: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    conversationThread: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    userAcademicIdentityChangeEvent: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
    archiveJob: {
      createMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    authSession: {
      updateMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    authMailOutboxEvent: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userDisplayIdentity: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userAcademicIdentity: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userAcademicIdentityChangeAllowance: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userProfileBasics: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userDismissedNotice: {
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    noticeDismissal: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    nicknameReviewItem: {
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    seasonParticipantProfile: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    // Account deletion hold sources (data-retention.md DR-R7) find nothing unless a test passes a row.
    supportTicket: {
      findFirst: vi.fn().mockResolvedValue(holdSources.appeal ?? null),
    },
    reportCase: {
      findFirst: vi.fn().mockResolvedValue(holdSources.report ?? null),
    },
    sanction: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    contentMeasure: { findFirst: vi.fn().mockResolvedValue(null) },
    seasonParticipant: {
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(holdSources.participant ?? null),
    },
    userDisplayIdentityNicknameChangeEvent: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockResolvedValue({ id: 'audit-1' }),
      findFirst: vi.fn().mockResolvedValue(holdSources.nicknameEvent ?? null),
    },
    conversationMessage: {
      findFirst: vi.fn().mockResolvedValue(holdSources.message ?? null),
    },
  };
  return tx;
}

describe('createRequestAccountDeletionCommand', () => {
  beforeEach(() => {
    vi.mocked(resolveRetainedIdentityDecision).mockClear();
  });

  it('password mismatch는 transaction/write 없이 ACCOUNT_DELETION_PASSWORD_MISMATCH로 거부한다', async () => {
    const { command, retentionWorkerPrisma } = makeDeps({ password: 'Pass1234' });

    await expect(
      command.requestAccountDeletion('user-1', { password: 'Wrong1234' }),
    ).rejects.toMatchObject({
      response: { code: 'ACCOUNT_DELETION_PASSWORD_MISMATCH' },
    });
    expect(retentionWorkerPrisma.runSerializableTransaction).not.toHaveBeenCalled();
  });

  it('already deleted precheck는 transaction/write 없이 ACCOUNT_ALREADY_DELETED로 거부한다', async () => {
    const { command, retentionWorkerPrisma } = makeDeps({ deletedAt: NOW });

    await expect(
      command.requestAccountDeletion('user-1', { password: 'Pass1234' }),
    ).rejects.toMatchObject({
      response: { code: 'ACCOUNT_ALREADY_DELETED' },
    });
    expect(retentionWorkerPrisma.runSerializableTransaction).not.toHaveBeenCalled();
  });

  it('같은 사용자의 앞 탈퇴가 commit되어 자격 증명과 기본 정보 행이 없으면 자격 증명을 계정 행보다 먼저 읽어 ACCOUNT_ALREADY_DELETED로 거부한다', async () => {
    const { command, prisma, retentionWorkerPrisma } = makeDeps({
      deletedAt: NOW,
      credentialMissing: true,
      profileBasicsMissing: true,
    });

    await expect(
      command.requestAccountDeletion('user-1', { password: 'Pass1234' }),
    ).rejects.toMatchObject({
      response: { code: 'ACCOUNT_ALREADY_DELETED' },
    });
    expect(prisma.userPasswordCredential.findUnique).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      select: { passwordHash: true },
    });
    expect(prisma.userPasswordCredential.findUnique.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.userAccount.findUnique.mock.invocationCallOrder[0]!,
    );
    expect(retentionWorkerPrisma.runSerializableTransaction).not.toHaveBeenCalled();
  });

  it('current season registered participant precheck는 transaction/write 없이 fail-closed 한다', async () => {
    const registeredParticipant = makeDraftParticipant({
      participationIntent: 'REGISTERED',
      registeredAt: NOW,
      dormitorySelectionState: 'ASSIGNED',
      participantStatus: 'ACTIVE',
    });
    const { command, retentionWorkerPrisma } = makeDeps({
      seasonContext: makeSeasonContext(),
      precheckParticipant: registeredParticipant,
    });

    await expect(
      command.requestAccountDeletion('user-1', { password: 'Pass1234' }),
    ).rejects.toMatchObject({
      response: {
        code: 'ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION',
        seasonState: 'SEASON_MATCHING',
        seasonEndDate: '2026-06-30',
      },
    });
    expect(retentionWorkerPrisma.runSerializableTransaction).not.toHaveBeenCalled();
  });

  it('transaction 내부에서 current season registration 상태를 다시 확인해 deletion/finalize race를 fail-closed 한다', async () => {
    const txRegisteredParticipant = makeDraftParticipant({
      participationIntent: 'REGISTERED',
      registeredAt: NOW,
      dormitorySelectionState: 'ASSIGNED',
      participantStatus: 'ACTIVE',
    });
    const txParticipantFindUnique = vi.fn().mockResolvedValue(txRegisteredParticipant);
    const retainedIdentityUpsert = vi.fn();
    const tx = {
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'user-1',
          deletedAt: null,
          displayIdentity: {
            nickname: '기존닉네임',
            nicknameNormalized: '기존닉네임',
          },
        }),
      },
      seasonParticipant: {
        findUnique: txParticipantFindUnique,
      },
      retainedIdentity: {
        upsert: retainedIdentityUpsert,
      },
    };
    const { command, prisma } = makeDeps({
      seasonContext: makeSeasonContext(),
      precheckParticipant: makeDraftParticipant(),
      tx,
    });

    await expect(
      command.requestAccountDeletion('user-1', { password: 'Pass1234' }),
    ).rejects.toMatchObject({
      response: {
        code: 'ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION',
      },
    });
    expect(prisma.seasonParticipant.findUnique).toHaveBeenCalledTimes(1);
    expect(txParticipantFindUnique).toHaveBeenCalledTimes(1);
    expect(retainedIdentityUpsert).not.toHaveBeenCalled();
  });

  it('transaction user display identity가 없으면 기존 invariant error를 유지한다', async () => {
    const tx = {
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'user-1',
          deletedAt: null,
          displayIdentity: null,
        }),
      },
      seasonParticipant: {
        findUnique: vi.fn(),
      },
    };
    const { command } = makeDeps({ tx });

    await expect(
      command.requestAccountDeletion('user-1', { password: 'Pass1234' }),
    ).rejects.toThrow('[UserDeletionOwner] user display identity row is required');
  });

  it('accepted path는 retained snapshot/archive/session revoke/이메일로만 찾는 인증 기록 삭제/대기 안내 메일 정리/de-identification writes를 같은 tx에서 수행한다', async () => {
    const tx = makeAcceptedPathTx();
    const { command, addressRecordEraser } = makeDeps({ tx });

    await expect(
      command.requestAccountDeletion('user-1', { password: 'Pass1234' }),
    ).resolves.toEqual({
      state: 'DEIDENTIFIED_RETAINED',
      deletedAt: NOW.toISOString(),
    });
    type RetainedIdentityUpsertArgs = {
      create: { metadata?: { schemaVersion?: number; request?: { requestedBy?: string } } };
      update: { metadata?: { schemaVersion?: number } };
    };
    type ArchiveJobCreateManyArgs = {
      data: Array<{ target?: string; userId?: string }>;
    };
    type DisplayAuditCreateArgs = {
      data: {
        source?: string;
        nextNickname?: string;
        nextNicknameNormalized?: string;
        metadata?: { priority?: string };
      };
    };
    type SeasonParticipantProfileUpdateArgs = {
      where: { participant: { userId: string } };
      data: {
        nicknameSnapshot?: string;
        nicknameNormalizedSnapshot?: string;
        intro?: string;
      };
    };

    const [[retainedUpsertArgs]] = tx.retainedIdentity.upsert.mock.calls as [
      [RetainedIdentityUpsertArgs],
    ];
    expect(retainedUpsertArgs.create.metadata?.schemaVersion).toBe(1);
    expect(retainedUpsertArgs.create.metadata?.request?.requestedBy).toBe('USER');
    expect(retainedUpsertArgs.update.metadata?.schemaVersion).toBe(1);

    const [[archiveCreateManyArgs]] = tx.archiveJob.createMany.mock.calls as [
      [ArchiveJobCreateManyArgs],
    ];
    expect(archiveCreateManyArgs.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ target: 'NICKNAME_AUDIT', userId: 'user-1' }),
        expect.objectContaining({ target: 'ACADEMIC_IDENTITY_AUDIT', userId: 'user-1' }),
      ]),
    );
    expect(
      archiveCreateManyArgs.data.find((job) => job.target === 'AUTH_SECURITY_RECORD'),
    ).toMatchObject({
      userId: 'user-1',
      status: 'PENDING',
      payload: { authSubjectKey: AUTH_SUBJECT_KEY, deletedAt: NOW.toISOString() },
    });
    expect(addressRecordEraser.eraseInTransaction).toHaveBeenCalledWith(
      tx,
      'student@kangwon.ac.kr',
    );
    expect(addressRecordEraser.eraseRecoveryEmailInTransaction).toHaveBeenCalledWith(tx, 'user-1');
    expect(tx.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: NOW },
    });
    expect(tx.authMailOutboxEvent.updateMany).toHaveBeenCalledWith({
      where: { targetUserId: 'user-1', mailKind: 'LEGAL_REVISION_NOTICE', status: 'PENDING' },
      data: {
        status: 'SUPERSEDED',
        payloadCiphertext: null,
        payloadIv: null,
        payloadAuthTag: null,
        completedAt: NOW,
        updatedAt: NOW,
      },
    });

    const [[auditCreateArgs]] = tx.userDisplayIdentityNicknameChangeEvent.create.mock.calls as [
      [DisplayAuditCreateArgs],
    ];
    expect(auditCreateArgs.data.source).toBe('ACCOUNT_DELETION_DEIDENTIFICATION');
    expect(auditCreateArgs.data.nextNickname).toBe('탈퇴한 사용자');
    expect(auditCreateArgs.data.nextNicknameNormalized).toBe('deleted-anon-key');
    expect(auditCreateArgs.data.metadata?.priority).toBe(
      'ACCOUNT_DELETION_TOMBSTONE_OVERRIDES_DISPLAY_IDENTITY',
    );
    expect(tx.userDisplayIdentity.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: {
        nickname: '탈퇴한 사용자',
        nicknameNormalized: 'deleted-anon-key',
        nicknameChangedAt: NOW,
      },
    });
    expect(tx.userAcademicIdentity.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.userAcademicIdentityChangeAllowance.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.userProfileBasics.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.userDismissedNotice.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.noticeDismissal.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.nicknameReviewItem.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });

    const [[profileUpdateArgs]] = tx.seasonParticipantProfile.updateMany.mock.calls as [
      [SeasonParticipantProfileUpdateArgs],
    ];
    expect(profileUpdateArgs.where).toEqual({ participant: { userId: 'user-1' } });
    expect(profileUpdateArgs.data).toEqual(
      expect.objectContaining({
        nicknameSnapshot: '탈퇴한 사용자',
        nicknameNormalizedSnapshot: 'deleted-anon-key',
        intro: '',
      }),
    );
    expect(tx.userPasswordCredential.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
    });
    expect(tx.userAccount.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: {
        email: 'deleted+anon-key@deleted.local',
        emailNormalized: 'deleted+anon-key@deleted.local',
        emailVerifiedAt: null,
        deletedAt: NOW,
      },
      select: { id: true },
    });
    expect(tx.accountChangeEvent.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        type: 'DELETION_REQUESTED',
        actorType: 'USER',
        actorUserId: 'user-1',
        reason: null,
      },
      select: { id: true },
    });
    expect(vi.mocked(resolveRetainedIdentityDecision)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(resolveRetainedIdentityDecision)).toHaveBeenCalledWith({
      userId: 'user-1',
      deletedAt: NOW,
      disputeOpen: false,
      reportOpen: false,
      enforcementRecord: false,
      legalHoldReason: null,
      manualRetentionUntil: null,
      metadata: retainedUpsertArgs.create.metadata,
    });
    const [[accountDeletionCaseArgs]] = tx.retentionCase.create.mock.calls as [
      [{ data: { reason: string } }],
    ];
    expect(accountDeletionCaseArgs.data.reason).toBe('ACCOUNT_DELETION');
  });

  it('열린 이의 신청·열린 신고·3년 안 제재 기록을 같은 tx에서 읽어 판정 함수에 입력 전체로 넘긴다', async () => {
    const tx = makeAcceptedPathTx({
      appeal: { id: 'ticket-1' },
      report: { id: 'report-1' },
      message: { id: 'message-1' },
    });
    const { command } = makeDeps({ tx });

    await expect(
      command.requestAccountDeletion('user-1', { password: 'Pass1234' }),
    ).resolves.toEqual({
      state: 'DEIDENTIFIED_RETAINED',
      deletedAt: NOW.toISOString(),
    });
    // The queries follow data-retention.md DR-R7; enforcement sources share one window that
    // starts 3 years before deletion.
    const since = { gte: ENFORCEMENT_WINDOW_START };
    const queriedWhere = (source: { mock: { calls: unknown[][] } }) =>
      (source.mock.calls[0]?.[0] as { where: unknown } | undefined)?.where;
    expect(queriedWhere(tx.supportTicket.findFirst)).toEqual({
      requesterUserId: 'user-1',
      category: 'APPEAL',
      status: { in: ['OPEN', 'WAITING_USER', 'WAITING_OPERATOR'] },
    });
    expect(queriedWhere(tx.reportCase.findFirst)).toEqual({
      targetUserId: 'user-1',
      status: { in: ['SUBMITTED', 'IN_REVIEW'] },
    });
    expect(queriedWhere(tx.seasonParticipant.findFirst)).toEqual({
      userId: 'user-1',
      OR: [{ hiddenByAdminAt: since }, { deactivatedAt: since }],
    });
    expect(queriedWhere(tx.userDisplayIdentityNicknameChangeEvent.findFirst)).toEqual({
      userId: 'user-1',
      source: 'POLICY_ENFORCEMENT',
      changedAt: since,
    });
    expect(queriedWhere(tx.conversationMessage.findFirst)).toEqual({
      senderParticipant: { userId: 'user-1' },
      tombstoneReason: { in: ['MODERATION_POLICY_VIOLATION', 'ADMIN_ACTION'] },
      tombstonedAt: since,
    });
    const [[retainedUpsertArgs]] = tx.retainedIdentity.upsert.mock.calls as [
      [{ create: { metadata?: unknown } }],
    ];
    expect(vi.mocked(resolveRetainedIdentityDecision)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(resolveRetainedIdentityDecision)).toHaveBeenCalledWith({
      userId: 'user-1',
      deletedAt: NOW,
      disputeOpen: true,
      reportOpen: true,
      enforcementRecord: true,
      legalHoldReason: null,
      manualRetentionUntil: null,
      metadata: retainedUpsertArgs.create.metadata,
    });
    const [[disputeCaseArgs]] = tx.retentionCase.create.mock.calls as [
      [{ data: { reason: string } }],
    ];
    expect(disputeCaseArgs.data.reason).toBe('DISPUTE_RESPONSE');
  });

  it('열린 신고가 있으면 재가입 제한 행을 이메일 hash로 쓰고, 없으면 쓰지 않는다', async () => {
    const reported = makeAcceptedPathTx({ report: { id: 'report-1' } });
    await makeDeps({ tx: reported }).command.requestAccountDeletion('user-1', {
      password: 'Pass1234',
    });
    const [[blockArgs]] = reported.registrationBlock.create.mock.calls as [
      [{ data: Record<string, unknown> }],
    ];
    expect(blockArgs.data).toMatchObject({
      withdrawnUserId: 'user-1',
      reason: 'PENDING_DECISION',
      sanctionId: null,
      blockedUntil: new Date(NOW.getTime() + 365 * 3 * 24 * 60 * 60 * 1_000),
    });
    expect(JSON.stringify(blockArgs.data)).not.toContain('@');

    const plain = makeAcceptedPathTx();
    await makeDeps({ tx: plain }).command.requestAccountDeletion('user-1', {
      password: 'Pass1234',
    });
    expect(plain.registrationBlock.create).not.toHaveBeenCalled();
  });
});

describe('replayAccountDeletion (backup restore replay)', () => {
  const ORIGINAL = new Date(NOW.getTime() - 60 * 60 * 1_000);

  beforeEach(() => {
    vi.mocked(resolveRetainedIdentityDecision).mockClear();
  });

  it('복원본에 없는 계정은 transaction 없이 not-found로 건너뛴다', async () => {
    const { command, prisma, retentionWorkerPrisma } = makeDeps();
    prisma.userAccount.findUnique.mockResolvedValue(null);

    await expect(command.replayAccountDeletion('user-1', { deletedAt: ORIGINAL })).resolves.toBe(
      'not-found',
    );
    expect(retentionWorkerPrisma.runSerializableTransaction).not.toHaveBeenCalled();
  });

  it('복원본에서 이미 탈퇴한 계정은 transaction 없이 already-deleted로 건너뛴다', async () => {
    const { command, retentionWorkerPrisma } = makeDeps({
      deletedAt: ORIGINAL,
      credentialMissing: true,
      profileBasicsMissing: true,
    });

    await expect(command.replayAccountDeletion('user-1', { deletedAt: ORIGINAL })).resolves.toBe(
      'already-deleted',
    );
    expect(retentionWorkerPrisma.runSerializableTransaction).not.toHaveBeenCalled();
  });

  it('DB 지금보다 뒤의 탈퇴 시각은 계정을 읽기 전에 거부한다', async () => {
    const { command, prisma, retentionWorkerPrisma } = makeDeps();

    await expect(
      command.replayAccountDeletion('user-1', { deletedAt: new Date(NOW.getTime() + 1) }),
    ).rejects.toThrow('[UserDeletionOwner] a replayed withdrawal time must not be in the future');
    expect(prisma.userAccount.findUnique).not.toHaveBeenCalled();
    expect(retentionWorkerPrisma.runSerializableTransaction).not.toHaveBeenCalled();
  });

  it('원래 탈퇴 시각에 이번 시즌 등록 참여자면 탈퇴하지 않고 season-blocked로 센다', async () => {
    const { command, seasonsService, retentionWorkerPrisma, passwordVerifier } = makeDeps({
      seasonContext: makeSeasonContext(),
      precheckParticipant: makeDraftParticipant({
        participationIntent: 'REGISTERED',
        registeredAt: ORIGINAL,
        dormitorySelectionState: 'ASSIGNED',
        participantStatus: 'ACTIVE',
      }),
    });

    await expect(command.replayAccountDeletion('user-1', { deletedAt: ORIGINAL })).resolves.toBe(
      'season-blocked',
    );
    expect(seasonsService.getCurrentSeasonContext).toHaveBeenCalledWith('CHUNCHEON', ORIGINAL);
    expect(retentionWorkerPrisma.runSerializableTransaction).not.toHaveBeenCalled();
    expect(passwordVerifier.verifyAccountPassword).not.toHaveBeenCalled();
  });

  it('transaction 안에서 다시 읽은 계정이 탈퇴했거나 등록 참여자면 쓰지 않고 건너뛴다', async () => {
    const retainedIdentityUpsert = vi.fn();
    const withdrawnTx = {
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({ id: 'user-1', deletedAt: ORIGINAL }),
      },
      seasonParticipant: { findUnique: vi.fn() },
      retainedIdentity: { upsert: retainedIdentityUpsert },
    };
    const withdrawn = makeDeps({ tx: withdrawnTx });
    await expect(
      withdrawn.command.replayAccountDeletion('user-1', { deletedAt: ORIGINAL }),
    ).resolves.toBe('already-deleted');

    const registeredTx = {
      userAccount: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'user-1',
          deletedAt: null,
          displayIdentity: { nickname: '기존닉네임', nicknameNormalized: '기존닉네임' },
        }),
      },
      seasonParticipant: {
        findUnique: vi.fn().mockResolvedValue(
          makeDraftParticipant({
            participationIntent: 'REGISTERED',
            registeredAt: ORIGINAL,
            dormitorySelectionState: 'ASSIGNED',
            participantStatus: 'ACTIVE',
          }),
        ),
      },
      retainedIdentity: { upsert: retainedIdentityUpsert },
    };
    const registered = makeDeps({
      seasonContext: makeSeasonContext(),
      precheckParticipant: makeDraftParticipant(),
      tx: registeredTx,
    });
    await expect(
      registered.command.replayAccountDeletion('user-1', { deletedAt: ORIGINAL }),
    ).resolves.toBe('season-blocked');
    expect(retainedIdentityUpsert).not.toHaveBeenCalled();
  });

  it('비밀번호 확인 없이 원래 탈퇴 시각으로 같은 탈퇴를 하고 system 행위자로 남긴다', async () => {
    const tx = makeAcceptedPathTx();
    const { command, passwordVerifier, addressRecordEraser, sessionEndSignal } = makeDeps({ tx });

    await expect(command.replayAccountDeletion('user-1', { deletedAt: ORIGINAL })).resolves.toBe(
      'deleted',
    );

    expect(passwordVerifier.verifyAccountPassword).not.toHaveBeenCalled();
    expect(addressRecordEraser.eraseInTransaction).toHaveBeenCalledWith(
      tx,
      'student@kangwon.ac.kr',
    );
    expect(addressRecordEraser.eraseRecoveryEmailInTransaction).toHaveBeenCalledWith(tx, 'user-1');
    expect(vi.mocked(resolveRetainedIdentityDecision)).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', deletedAt: ORIGINAL }),
    );
    const [[archiveCreateManyArgs]] = tx.archiveJob.createMany.mock.calls as [
      [{ data: Array<{ target?: string; payload?: unknown }> }],
    ];
    expect(
      archiveCreateManyArgs.data.find((job) => job.target === 'AUTH_SECURITY_RECORD'),
    ).toMatchObject({
      payload: { authSubjectKey: AUTH_SUBJECT_KEY, deletedAt: ORIGINAL.toISOString() },
    });
    expect(tx.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: ORIGINAL },
    });
    expect(sessionEndSignal.send).toHaveBeenCalledExactlyOnceWith(tx, ['user-1']);
    const [[auditCreateArgs]] = tx.userDisplayIdentityNicknameChangeEvent.create.mock.calls as [
      [{ data: { actorType?: string; actorId?: string; changedAt?: Date } }],
    ];
    expect(auditCreateArgs.data).toMatchObject({
      actorType: 'SYSTEM',
      actorId: 'account-deletion-restore-replay',
      changedAt: ORIGINAL,
    });
    expect(tx.userAccount.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: {
        email: 'deleted+anon-key@deleted.local',
        emailNormalized: 'deleted+anon-key@deleted.local',
        emailVerifiedAt: null,
        deletedAt: ORIGINAL,
      },
      select: { id: true },
    });
    expect(tx.accountChangeEvent.create).toHaveBeenCalledWith({
      data: {
        userId: 'user-1',
        type: 'DELETION_REQUESTED',
        actorType: 'SYSTEM',
        actorUserId: null,
        reason: 'RESTORE_REPLAY',
      },
      select: { id: true },
    });
  });
});
