import { describe, expect, it } from 'vitest';
import request from 'supertest';
import type {
  ContentMeasureStatus,
  ContentMeasureTargetType,
  ConversationMessageTombstoneReason,
  DisplayIdentityNicknameChangeSource,
  ReportStatus,
  RetentionCaseReason,
  SanctionKind,
  SupportTicketCategory,
  SupportTicketStatus,
} from '@repo/database/enums';
import { useAccountLifecycleIntegrationFixture } from '#api-test/integration/_support/account-lifecycle.fixture.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const THREE_YEARS_MS = 365 * 3 * DAY_MS;
// A normal withdrawal anchor is held for five days less one hour, so the 15-minute sweep removes it within five days.
const ACCOUNT_DELETION_HOLD_MS = 5 * DAY_MS - 60 * 60 * 1_000;
const FIVE_DAYS_MS = 5 * DAY_MS;

type DeletionResponse = { state: string; deletedAt: string };

describe('account deletion retention integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('delete_retention');

  async function seedDeletionCandidate(userId: string) {
    await fixture.seedVerifiedUser({
      userId,
      email: `${userId}@kangwon.ac.kr`,
      nickname: userId,
    });
  }

  async function requestAccountDeletion(userId: string): Promise<DeletionResponse> {
    const accessToken = await fixture.issueAccessToken(userId, `${userId}@kangwon.ac.kr`);
    const response = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);
    return response.body as DeletionResponse;
  }

  // The deletion transaction leaves exactly one hold whose reason and end follow the decision policy.
  async function expectDeletionHold(
    userId: string,
    deletion: DeletionResponse,
    reason: RetentionCaseReason,
  ) {
    const deletedAt = new Date(deletion.deletedAt).getTime();
    const holdUntil = new Date(
      deletedAt + (reason === 'ACCOUNT_DELETION' ? ACCOUNT_DELETION_HOLD_MS : THREE_YEARS_MS),
    ).toISOString();
    const retainedIdentity = await fixture.adminPrisma.retainedIdentity.findUniqueOrThrow({
      where: { originalUserId: userId },
    });
    const holds = await fixture.adminPrisma.retainedIdentityHold.findMany({
      where: { retainedIdentityId: retainedIdentity.id },
      include: { retentionCase: true },
    });

    expect(
      holds.map((hold) => ({
        holdReason: hold.holdReason,
        caseReason: hold.retentionCase.reason,
        legalHoldReason: hold.retentionCase.legalHoldReason,
        holdUntil: hold.holdUntil?.toISOString(),
      })),
    ).toEqual([{ holdReason: reason, caseReason: reason, legalHoldReason: null, holdUntil }]);
    // The response leaves the hold end out, so it does not tell a reported user about the report.
    expect(deletion).toEqual({ state: 'DEIDENTIFIED_RETAINED', deletedAt: deletion.deletedAt });
    return retainedIdentity;
  }

  async function seedReportAgainst(
    targetUserId: string,
    input: { status: ReportStatus; reporterUserId?: string },
  ) {
    const now = await fixture.prisma.getDatabaseNow();
    await fixture.prisma.reportCase.create({
      data: {
        reporterUserId: input.reporterUserId ?? 'reporter-user',
        targetType: 'PROFILE',
        targetId: targetUserId,
        targetUserId,
        reason: 'THREAT',
        riskTier: 'HIGH',
        status: input.status,
        ...(input.status === 'IN_REVIEW' ? { reviewStartedAt: now } : {}),
        ...(input.status === 'RESOLVED' ? { closedAt: now, resolution: 'ACTION_TAKEN' } : {}),
        falseReportDisclaimerAcceptedAt: now,
        targetSnapshot: { schemaVersion: 1 },
      },
    });
  }

  async function seedSupportTicket(
    requesterUserId: string,
    input: { category: SupportTicketCategory; status: SupportTicketStatus },
  ) {
    const now = await fixture.prisma.getDatabaseNow();
    await fixture.prisma.supportTicket.create({
      data: {
        requesterUserId,
        category: input.category,
        appealCategory: input.category === 'APPEAL' ? 'SANCTION' : null,
        subject: '탈퇴 보존 판정 입력',
        status: input.status,
        closedAt: input.status === 'RESOLVED' || input.status === 'CLOSED' ? now : null,
      },
    });
  }

  async function daysBeforeDatabaseNow(days: number) {
    return new Date((await fixture.prisma.getDatabaseNow()).getTime() - days * DAY_MS);
  }

  // A draft participant in the current season does not block deletion (not registered).
  async function seedDraftParticipant(
    userId: string,
    data: { hiddenByAdminAt?: Date; deactivatedAt?: Date } = {},
  ) {
    await fixture.prisma.seasonParticipant.create({
      data: {
        id: `${userId}-participant`,
        seasonId: 'season-integration',
        userId,
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
        ...data,
      },
    });
  }

  /** A sanction made `madeDaysAgo` days before now; `endsInDays` counts from now, null has no end. */
  async function seedSanction(
    userId: string,
    input: {
      kind: SanctionKind;
      madeDaysAgo: number;
      endsInDays?: number | null;
      revoked?: boolean;
    },
  ) {
    const createdAt = await daysBeforeDatabaseNow(input.madeDaysAgo);
    const endsInDays = input.endsInDays ?? null;
    await fixture.adminPrisma.sanction.create({
      data: {
        targetUserId: userId,
        kind: input.kind,
        severity: 'CRITICAL',
        reason: 'OTHER',
        startsAt: createdAt,
        endsAt: endsInDays === null ? null : await daysBeforeDatabaseNow(-endsInDays),
        ...(input.revoked ? { revokedAt: createdAt, revokeReason: '재심에서 철회' } : {}),
        operatorAuditEventId: 'audit-1',
        createdAt,
      },
    });
  }

  async function seedContentMeasure(
    userId: string,
    input: {
      status: ContentMeasureStatus;
      madeDaysAgo: number;
      targetType?: ContentMeasureTargetType;
    },
  ) {
    const createdAt = await daysBeforeDatabaseNow(input.madeDaysAgo);
    await fixture.adminPrisma.contentMeasure.create({
      data: {
        targetUserId: userId,
        targetType: input.targetType ?? 'SEASON_PROFILE_INTRO',
        targetId: `${userId}-${input.targetType ?? 'participant'}`,
        status: input.status,
        reason: 'OTHER',
        hiddenAt: createdAt,
        deletionDueAt: new Date(createdAt.getTime() + 30 * DAY_MS),
        closedAt: input.status === 'HIDDEN' ? null : createdAt,
        operatorAuditEventId: 'audit-1',
        createdAt,
      },
    });
  }

  async function seedNicknameChange(
    userId: string,
    input: { source: DisplayIdentityNicknameChangeSource; changedAt: Date },
  ) {
    const enforced = input.source === 'POLICY_ENFORCEMENT';
    await fixture.prisma.userDisplayIdentityNicknameChangeEvent.create({
      data: {
        userId,
        source: input.source,
        reason: enforced ? 'ENFORCEMENT_ACTION' : 'USER_REQUEST',
        actorType: enforced ? 'ADMIN' : 'USER',
        ...(enforced
          ? { operatorAuditEventId: 'audit-1', contentMeasureId: 'measure-1' }
          : { actorId: userId }),
        previousNickname: `${userId}-before`,
        previousNicknameNormalized: `${userId}-before`,
        nextNickname: userId,
        nextNicknameNormalized: userId,
        changedAt: input.changedAt,
      },
    });
  }

  async function seedSentMessage(
    userId: string,
    input: {
      tombstoneReason: ConversationMessageTombstoneReason;
      tombstonedAt: Date;
      sender?: { hiddenByAdminAt?: Date; deactivatedAt?: Date };
    },
  ) {
    const peerUserId = `${userId}-peer`;
    await seedDeletionCandidate(peerUserId);
    await seedDraftParticipant(userId, input.sender);
    await seedDraftParticipant(peerUserId);
    const senderParticipantId = `${userId}-participant`;
    const [participantAId, participantBId] = [
      senderParticipantId,
      `${peerUserId}-participant`,
    ].sort();
    const threadId = `${userId}-thread`;
    await fixture.prisma.conversationThread.create({
      data: {
        id: threadId,
        seasonId: 'season-integration',
        pairKey: `${participantAId}:${participantBId}`,
        participantAId: participantAId!,
        participantBId: participantBId!,
        openedByParticipantId: senderParticipantId,
        threadKind: 'DIRECT',
      },
    });
    await fixture.prisma.conversationThreadMember.createMany({
      data: [
        { threadId, participantId: participantAId! },
        { threadId, participantId: participantBId! },
      ],
    });
    await fixture.prisma.conversationMessage.create({
      data: {
        threadId,
        senderParticipantId,
        body: '탈퇴 보존 판정 입력 메시지',
        bodyState: 'TOMBSTONED',
        tombstoneReason: input.tombstoneReason,
        tombstonedAt: input.tombstonedAt,
      },
    });
  }

  it.each<ReportStatus>(['SUBMITTED', 'IN_REVIEW'])(
    '열린 신고(%s) 대상자가 탈퇴하면 REPORT_REVIEW hold가 deletedAt + 3년이고 5일 sweep이 anchor를 폐기하지 않는다',
    async (status) => {
      await seedDeletionCandidate('user-reported');
      await seedReportAgainst('user-reported', { status });

      const deletion = await requestAccountDeletion('user-reported');
      const retainedIdentity = await expectDeletionHold('user-reported', deletion, 'REPORT_REVIEW');

      const sixDaysLater = new Date(new Date(deletion.deletedAt).getTime() + 6 * DAY_MS);
      const sweepResult = await fixture.retentionSweepScheduler.runSweep(sixDaysLater);
      expect(sweepResult.results['retained-identity-anchor']?.disposedCount).toBe(0);
      await expect(
        fixture.adminPrisma.retainedIdentity.findUniqueOrThrow({
          where: { id: retainedIdentity.id },
        }),
      ).resolves.toMatchObject({
        originalUserId: 'user-reported',
        disposeAfter: new Date(new Date(deletion.deletedAt).getTime() + THREE_YEARS_MS),
      });
    },
  );

  it.each<SupportTicketStatus>(['OPEN', 'WAITING_USER', 'WAITING_OPERATOR'])(
    '열린 이의 신청(%s)을 낸 사용자가 탈퇴하면 DISPUTE_RESPONSE hold가 deletedAt + 3년이다',
    async (status) => {
      await seedDeletionCandidate('user-appealing');
      await seedSupportTicket('user-appealing', { category: 'APPEAL', status });

      const deletion = await requestAccountDeletion('user-appealing');
      await expectDeletionHold('user-appealing', deletion, 'DISPUTE_RESPONSE');
    },
  );

  it('열린 이의 신청과 열린 신고가 함께 있으면 우선순위대로 DISPUTE_RESPONSE hold 하나다', async () => {
    await seedDeletionCandidate('user-appeal-and-report');
    await seedSupportTicket('user-appeal-and-report', {
      category: 'APPEAL',
      status: 'WAITING_OPERATOR',
    });
    await seedReportAgainst('user-appeal-and-report', { status: 'SUBMITTED' });

    const deletion = await requestAccountDeletion('user-appeal-and-report');
    await expectDeletionHold('user-appeal-and-report', deletion, 'DISPUTE_RESPONSE');
  });

  it.each<{ name: string; seed: (userId: string) => Promise<void> }>([
    {
      name: '시즌 참여 운영자 숨김',
      seed: async (userId) =>
        seedDraftParticipant(userId, { hiddenByAdminAt: await daysBeforeDatabaseNow(1_094) }),
    },
    {
      name: '시즌 참여 비활성',
      seed: async (userId) =>
        seedDraftParticipant(userId, { deactivatedAt: await daysBeforeDatabaseNow(1_094) }),
    },
    {
      name: '보낸 메시지의 정책 위반 운영 삭제',
      seed: async (userId) =>
        seedSentMessage(userId, {
          tombstoneReason: 'MODERATION_POLICY_VIOLATION',
          tombstonedAt: await daysBeforeDatabaseNow(1_094),
        }),
    },
    {
      name: '보낸 메시지의 운영자 조치 삭제',
      seed: async (userId) =>
        seedSentMessage(userId, {
          tombstoneReason: 'ADMIN_ACTION',
          tombstonedAt: await daysBeforeDatabaseNow(1_094),
        }),
    },
  ])(
    '탈퇴 전 3년 안 제재 기록($name)이 있으면 ENFORCEMENT_RECORD hold가 deletedAt + 3년이다',
    async ({ seed }) => {
      await seedDeletionCandidate('user-enforced');
      await seed('user-enforced');

      const deletion = await requestAccountDeletion('user-enforced');
      await expectDeletionHold('user-enforced', deletion, 'ENFORCEMENT_RECORD');
    },
  );

  it.each<{ name: string; seed: (userId: string) => Promise<void> }>([
    {
      name: '닫힌 이의 신청',
      seed: async (userId) => {
        await seedSupportTicket(userId, { category: 'APPEAL', status: 'RESOLVED' });
        await seedSupportTicket(userId, { category: 'APPEAL', status: 'CLOSED' });
      },
    },
    {
      name: '이의 신청이 아닌 열린 문의',
      seed: async (userId) => seedSupportTicket(userId, { category: 'ACCOUNT', status: 'OPEN' }),
    },
    {
      name: '처리가 끝난 신고의 대상',
      seed: async (userId) => seedReportAgainst(userId, { status: 'RESOLVED' }),
    },
    {
      name: '본인이 낸 신고',
      seed: async (userId) => {
        await seedDeletionCandidate('user-reported-peer');
        await seedReportAgainst('user-reported-peer', {
          status: 'SUBMITTED',
          reporterUserId: userId,
        });
      },
    },
    {
      name: '3년이 지난 제재 기록',
      seed: async (userId) => {
        const outsideWindow = await daysBeforeDatabaseNow(1_096);
        await seedNicknameChange(userId, {
          source: 'POLICY_ENFORCEMENT',
          changedAt: outsideWindow,
        });
        await seedContentMeasure(userId, {
          targetType: 'NICKNAME',
          status: 'DELETED',
          madeDaysAgo: 1_096,
        });
        await seedSentMessage(userId, {
          tombstoneReason: 'MODERATION_POLICY_VIOLATION',
          tombstonedAt: outsideWindow,
          sender: { hiddenByAdminAt: outsideWindow, deactivatedAt: outsideWindow },
        });
      },
    },
    {
      name: '제재가 아닌 닉네임 변경과 메시지 삭제',
      seed: async (userId) => {
        await seedNicknameChange(userId, {
          source: 'USER_SELF',
          changedAt: await daysBeforeDatabaseNow(1),
        });
        await seedSentMessage(userId, {
          tombstoneReason: 'USER_MESSAGE_DELETED',
          tombstonedAt: await daysBeforeDatabaseNow(1),
        });
      },
    },
  ])(
    '판정 입력이 아닌 기록($name)만 있으면 ACCOUNT_DELETION hold가 deletedAt + 5일이다',
    async ({ seed }) => {
      await seedDeletionCandidate('user-plain');
      await seed('user-plain');

      const deletion = await requestAccountDeletion('user-plain');
      await expectDeletionHold('user-plain', deletion, 'ACCOUNT_DELETION');
    },
  );

  it.each<{ name: string; seed: (userId: string) => Promise<void> }>([
    {
      name: '3년 안 경고',
      seed: (userId) => seedSanction(userId, { kind: 'WARNING', madeDaysAgo: 1_094 }),
    },
    {
      name: '3년 안에 만들고 이미 끝난 정지',
      seed: (userId) =>
        seedSanction(userId, { kind: 'SUSPENSION', madeDaysAgo: 1_094, endsInDays: -1_000 }),
    },
    {
      name: '3년보다 먼저 만들었지만 끝이 남은 정지',
      seed: (userId) =>
        seedSanction(userId, { kind: 'SUSPENSION', madeDaysAgo: 1_500, endsInDays: 1 }),
    },
    {
      name: '3년보다 먼저 만든 영구정지',
      seed: (userId) => seedSanction(userId, { kind: 'PERMANENT_BAN', madeDaysAgo: 1_500 }),
    },
    {
      name: '3년 안에 숨긴 글',
      seed: (userId) => seedContentMeasure(userId, { status: 'HIDDEN', madeDaysAgo: 1_094 }),
    },
    {
      name: '3년 안에 숨겼다가 삭제한 글',
      seed: (userId) => seedContentMeasure(userId, { status: 'DELETED', madeDaysAgo: 1_094 }),
    },
    {
      name: '3년 안에 임시 닉네임으로 바꾼 닉네임',
      seed: (userId) =>
        seedContentMeasure(userId, {
          targetType: 'NICKNAME',
          status: 'HIDDEN',
          madeDaysAgo: 1_094,
        }),
    },
    {
      name: '3년 안에 바꾸고 확정한 닉네임',
      seed: (userId) =>
        seedContentMeasure(userId, {
          targetType: 'NICKNAME',
          status: 'DELETED',
          madeDaysAgo: 1_094,
        }),
    },
  ])(
    '제재 장부의 기록($name)이 있으면 ENFORCEMENT_RECORD hold가 deletedAt + 3년이다',
    async ({ seed }) => {
      await seedDeletionCandidate('user-ledger');
      await seed('user-ledger');

      const deletion = await requestAccountDeletion('user-ledger');
      await expectDeletionHold('user-ledger', deletion, 'ENFORCEMENT_RECORD');
    },
  );

  it('안내·철회한 제재·복원한 글·되돌린 닉네임·3년이 지난 끝난 조치와 다른 회원의 제재만 있으면 ACCOUNT_DELETION hold다', async () => {
    const userId = 'user-ledger-plain';
    await seedDeletionCandidate(userId);
    await seedSanction(userId, { kind: 'FEEDBACK', madeDaysAgo: 1 });
    await seedSanction(userId, { kind: 'PERMANENT_BAN', madeDaysAgo: 1, revoked: true });
    await seedSanction(userId, { kind: 'WARNING', madeDaysAgo: 1_096 });
    await seedSanction(userId, { kind: 'SUSPENSION', madeDaysAgo: 1_096, endsInDays: -1_000 });
    await seedContentMeasure(userId, { status: 'RESTORED', madeDaysAgo: 1 });
    await seedContentMeasure(userId, {
      targetType: 'NICKNAME',
      status: 'RESTORED',
      madeDaysAgo: 1,
    });
    await seedNicknameChange(userId, {
      source: 'POLICY_ENFORCEMENT',
      changedAt: await daysBeforeDatabaseNow(1),
    });
    await seedContentMeasure(userId, { status: 'DELETED', madeDaysAgo: 1_096 });
    await seedSanction('someone-else', { kind: 'PERMANENT_BAN', madeDaysAgo: 1 });

    const deletion = await requestAccountDeletion(userId);
    await expectDeletionHold(userId, deletion, 'ACCOUNT_DELETION');
  });

  it('비참여 사용자의 삭제 요청은 즉시 비식별화하고 5일 후 retained identity anchor를 폐기한다', async () => {
    await fixture.seedVerifiedUser({
      userId: 'user-c',
      email: 'user-c@kangwon.ac.kr',
      nickname: '유저다',
    });
    const accessToken = await fixture.issueAccessToken('user-c', 'user-c@kangwon.ac.kr');

    const requestDelete = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);
    const requestDeleteBody = requestDelete.body as DeletionResponse;
    expect(requestDeleteBody).toEqual({
      state: 'DEIDENTIFIED_RETAINED',
      deletedAt: requestDeleteBody.deletedAt,
    });
    expect(requestDeleteBody.deletedAt).toBeTruthy();

    const user = await fixture.prisma.userAccount.findUniqueOrThrow({ where: { id: 'user-c' } });
    expect(user.deletedAt).not.toBeNull();
    expect(user.emailNormalized.startsWith('deleted+')).toBe(true);
    expect(user.emailVerifiedAt).toBeNull();

    const displayIdentity = await fixture.prisma.userDisplayIdentity.findUniqueOrThrow({
      where: { userId: 'user-c' },
    });
    expect(displayIdentity.nickname).toBe('탈퇴한 사용자');
    expect(displayIdentity.nicknameNormalized.startsWith('deleted-')).toBe(true);

    await expect(
      fixture.prisma.userAcademicIdentity.findUnique({ where: { userId: 'user-c' } }),
    ).resolves.toBeNull();
    await expect(
      fixture.prisma.userAcademicIdentityChangeAllowance.findUnique({
        where: { userId: 'user-c' },
      }),
    ).resolves.toBeNull();

    const retainedIdentity = await fixture.adminPrisma.retainedIdentity.findUniqueOrThrow({
      where: { originalUserId: 'user-c' },
    });
    const retainedIdentityHold = await fixture.adminPrisma.retainedIdentityHold.findFirstOrThrow({
      where: { retainedIdentityId: retainedIdentity.id, holdReason: 'ACCOUNT_DELETION' },
      include: { retentionCase: true },
    });
    expect(retainedIdentityHold.retentionCase.reason).toBe('ACCOUNT_DELETION');
    expect(retainedIdentityHold.holdUntil?.toISOString()).toBe(
      new Date(
        new Date(requestDeleteBody.deletedAt).getTime() + ACCOUNT_DELETION_HOLD_MS,
      ).toISOString(),
    );

    const nicknameEvent =
      await fixture.prisma.userDisplayIdentityNicknameChangeEvent.findFirstOrThrow({
        where: {
          userId: 'user-c',
          source: 'ACCOUNT_DELETION_DEIDENTIFICATION',
        },
      });
    expect(nicknameEvent).toMatchObject({
      retainedIdentityId: retainedIdentity.id,
      reason: 'ACCOUNT_DELETION',
      actorType: 'SYSTEM',
      actorId: 'account-deletion',
      previousNickname: '유저다',
      previousNicknameNormalized: '유저다',
      nextNickname: '탈퇴한 사용자',
      nextNicknameNormalized: displayIdentity.nicknameNormalized,
    });

    const archiveJobs = await fixture.adminPrisma.archiveJob.findMany({
      where: { retainedIdentityId: retainedIdentity.id },
      orderBy: { target: 'asc' },
    });
    expect(archiveJobs.map((job) => job.target).sort()).toEqual([
      'ACADEMIC_IDENTITY_AUDIT',
      'AUTH_SECURITY_RECORD',
      'NICKNAME_AUDIT',
    ]);

    await request(fixture.httpServer)
      .post('/api/users/me/delete/cancel')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(404);

    await request(fixture.httpServer)
      .get('/api/users/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);

    // One sweep at five days after the withdrawal moves the archive values to the vault and removes them with the
    // anchor; nothing tied to the account stays in the retention tables.
    const fiveDaysLater = new Date(new Date(requestDeleteBody.deletedAt).getTime() + FIVE_DAYS_MS);
    const sweepResult = await fixture.retentionSweepScheduler.runSweep(fiveDaysLater);
    expect(sweepResult.failedTasks).toEqual([]);
    expect(sweepResult.results['archive-job-retry']?.succeededCount).toBeGreaterThanOrEqual(1);
    // The nickname event and the session copy, then the anchor with its succeeded archive jobs.
    expect(sweepResult.results['retained-vault-object']?.disposedCount).toBe(2);
    expect(sweepResult.results['retained-identity-anchor']?.disposedCount).toBe(1);

    // Every retention table, read by the account id and by the anchor id.
    const anchorId = retainedIdentity.id;
    const userCase = {
      OR: [
        { triggerUserId: 'user-c' },
        { triggerRetainedIdentityId: anchorId },
        { sourceId: 'user-c' },
      ],
    };
    const userVaultObject = {
      OR: [{ subjectUserId: 'user-c' }, { subjectRetainedIdentityId: anchorId }],
    };
    const admin = fixture.adminPrisma;
    await expect(
      Promise.all([
        admin.retainedIdentity.count({
          where: { OR: [{ id: anchorId }, { originalUserId: 'user-c' }] },
        }),
        admin.retainedIdentityHold.count({
          where: { OR: [{ retainedIdentityId: anchorId }, { retentionCase: userCase }] },
        }),
        admin.retentionCase.count({ where: userCase }),
        admin.retainedVaultObject.count({ where: userVaultObject }),
        admin.retainedVaultObjectHold.count({
          where: {
            OR: [{ retainedVaultObject: userVaultObject }, { retentionCase: userCase }],
          },
        }),
        admin.retentionAccessLog.count({ where: { retainedIdentityId: anchorId } }),
        admin.archiveJob.count({
          where: {
            OR: [
              { id: { in: archiveJobs.map((job) => job.id) } },
              { userId: 'user-c' },
              { retainedIdentityId: anchorId },
            ],
          },
        }),
      ]),
    ).resolves.toEqual([0, 0, 0, 0, 0, 0, 0]);
    const disposalRecords = await fixture.adminPrisma.dataDisposalRecord.findMany({
      where: { task: { in: ['retained-vault-object', 'retained-identity-anchor'] } },
      orderBy: { task: 'asc' },
      select: { task: true, deletedCount: true },
    });
    expect(disposalRecords).toEqual([
      { task: 'retained-identity-anchor', deletedCount: 1 },
      { task: 'retained-vault-object', deletedCount: 2 },
    ]);
  });

  it('정상 계정 삭제는 season profile history retention snapshot을 자동 생성하지 않는다', async () => {
    await fixture.seedVerifiedUser({
      userId: 'user-no-history',
      email: 'user-no-history@kangwon.ac.kr',
      nickname: '히스토리없음',
    });
    const accessToken = await fixture.issueAccessToken(
      'user-no-history',
      'user-no-history@kangwon.ac.kr',
    );

    await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);

    const seasonHistoryCount = await fixture.prisma.seasonParticipantProfileHistory.count();
    expect(seasonHistoryCount).toBe(0);

    const retainedIdentity = await fixture.adminPrisma.retainedIdentity.findFirstOrThrow({
      where: { originalUserId: 'user-no-history' },
    });
    await expect(
      fixture.adminPrisma.retainedIdentityHold.findFirst({
        where: { retainedIdentityId: retainedIdentity.id, holdReason: 'ACCOUNT_DELETION' },
      }),
    ).resolves.toMatchObject({ holdReason: 'ACCOUNT_DELETION' });
  });

  it('탈퇴 transaction은 그 회원의 대기 중 개정 안내 메일을 SUPERSEDED로 끝내고 envelope를 지운다', async () => {
    await seedDeletionCandidate('mail-member');
    await seedDeletionCandidate('mail-other');
    const databaseNow = await fixture.prisma.getDatabaseNow();
    // Every queued row waits an hour, so the dispatcher of the test app claims none of them.
    const queued = {
      payloadCiphertext: Buffer.from('ciphertext'),
      payloadIv: Buffer.from('123456789012'),
      payloadAuthTag: Buffer.from('1234567890123456'),
      keyVersion: 'test-v1',
      availableAt: new Date(databaseNow.getTime() + 60 * 60 * 1_000),
      expiresAt: new Date(databaseNow.getTime() + DAY_MS),
    };
    await fixture.adminPrisma.authMailOutboxEvent.createMany({
      data: [
        {
          id: 'member-notice',
          mailKind: 'LEGAL_REVISION_NOTICE',
          targetUserId: 'mail-member',
          ...queued,
        },
        {
          id: 'member-changed',
          mailKind: 'PASSWORD_CHANGED',
          targetUserId: 'mail-member',
          ...queued,
        },
        {
          id: 'member-sent',
          mailKind: 'LEGAL_REVISION_NOTICE',
          targetUserId: 'mail-member',
          ...queued,
          payloadCiphertext: null,
          payloadIv: null,
          payloadAuthTag: null,
          status: 'ACCEPTED',
          completedAt: databaseNow,
        },
        {
          id: 'other-notice',
          mailKind: 'LEGAL_REVISION_NOTICE',
          targetUserId: 'mail-other',
          ...queued,
        },
      ],
    });

    const deletion = await requestAccountDeletion('mail-member');

    const rows = await fixture.adminPrisma.authMailOutboxEvent.findMany({ orderBy: { id: 'asc' } });
    expect(
      rows.map((row) => ({
        id: row.id,
        status: row.status,
        envelope:
          row.payloadCiphertext !== null && row.payloadIv !== null && row.payloadAuthTag !== null,
        completedAt: row.completedAt?.toISOString() ?? null,
      })),
    ).toEqual([
      // The password change notice still goes out to the owner of the address.
      { id: 'member-changed', status: 'PENDING', envelope: true, completedAt: null },
      {
        id: 'member-notice',
        status: 'SUPERSEDED',
        envelope: false,
        completedAt: deletion.deletedAt,
      },
      {
        id: 'member-sent',
        status: 'ACCEPTED',
        envelope: false,
        completedAt: databaseNow.toISOString(),
      },
      { id: 'other-notice', status: 'PENDING', envelope: true, completedAt: null },
    ]);
  });
});
