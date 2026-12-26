import { randomUUID } from 'node:crypto';
import type { AccountDeletionSkipReason } from '@repo/database/enums';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatKstDate, subtractDays } from '#platform/time/kst-date.js';
import { SeasonParticipantsService } from '#matching/season-participants/application/season-participants.service.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '#matching/seasons/ports/season-context.port.js';
import { useAccountLifecycleIntegrationFixture } from '#api-test/integration/_support/account-lifecycle.fixture.js';

// A restricted member asked by mail to withdraw: the backoffice left a request, and the retention sweep takes the member
// out of the season and withdraws the account (docs/policies/incident-enforcement.md IE-R8).
const DAY_MS = 24 * 60 * 60 * 1_000;
const THREE_YEARS_MS = 365 * 3 * DAY_MS;
const TASK = 'account-deletion-request';
const MEMBER = 'restricted';
const PARTICIPANT = `${MEMBER}-participant`;
const OTHER = 'other';
const AUDIT_ID = '7d0f5c1e-6f0b-4b52-9a53-5b3f5c0a7a11';

describe('withdrawal that an operator runs for a restricted member', () => {
  const fixture = useAccountLifecycleIntegrationFixture('operator_account_deletion');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const seed = (userId: string, withParticipant: boolean) =>
    fixture.seedVerifiedUser({
      userId,
      email: `${userId}@kangwon.ac.kr`,
      nickname: userId,
      withParticipant,
    });

  /** A suspension without an end, as the backoffice leaves it: it also takes the member off the season's list. */
  async function suspend(until: Date | null = null) {
    const startsAt = new Date(Date.now() - 10 * DAY_MS);
    const { id: sanctionId } = await fixture.adminPrisma.sanction.create({
      data: {
        targetUserId: MEMBER,
        kind: 'SUSPENSION',
        severity: 'CRITICAL',
        reason: 'THREAT',
        startsAt,
        endsAt: until,
        createdAt: startsAt,
        operatorAuditEventId: 'audit-sanction',
      },
    });
    await fixture.adminPrisma.userAccount.update({
      where: { id: MEMBER },
      data: { status: 'SUSPENDED', suspendedUntil: until },
    });
    await fixture.adminPrisma.participantVisibilityHold.create({
      data: { participantId: PARTICIPANT, kind: 'HIDE', sanctionId, placedAt: startsAt },
    });
    await fixture.adminPrisma.seasonParticipant.update({
      where: { id: PARTICIPANT },
      data: { hiddenByAdminAt: startsAt, hiddenReasonCode: 'POLICY_VIOLATION' },
    });
  }

  /** The operator takes the suspension back. */
  async function lift() {
    const now = new Date();
    await fixture.adminPrisma.sanction.updateMany({
      where: { targetUserId: MEMBER },
      data: { revokedAt: now, revokeReason: 'taken back', revokeAuditEventId: 'audit-revoke' },
    });
    await fixture.adminPrisma.participantVisibilityHold.updateMany({
      where: { participantId: PARTICIPANT },
      data: { releasedAt: now },
    });
    await fixture.adminPrisma.seasonParticipant.update({
      where: { id: PARTICIPANT },
      data: { hiddenByAdminAt: null, hiddenReasonCode: null },
    });
    await fixture.adminPrisma.userAccount.update({
      where: { id: MEMBER },
      data: { status: 'ACTIVE', suspendedUntil: null },
    });
  }

  async function ask(more: { requestedAt?: Date } = {}) {
    const { id } = await fixture.adminPrisma.safetyRetentionRequest.create({
      data: {
        kind: 'ACCOUNT_DELETION',
        targetUserId: MEMBER,
        operatorAuditEventId: AUDIT_ID,
        requestedAt: more.requestedAt ?? (await fixture.prisma.getDatabaseNow()),
      },
      select: { id: true },
    });
    return id;
  }

  const sweep = () => fixture.retentionSweepScheduler.runSweep(new Date());
  const requests = () =>
    fixture.adminPrisma.safetyRetentionRequest.findMany({
      orderBy: { requestedAt: 'asc' },
      select: { id: true, skippedAt: true, skipReason: true, seasonEndDate: true },
    });
  const account = () =>
    fixture.adminPrisma.userAccount.findUniqueOrThrow({
      where: { id: MEMBER },
      select: { deletedAt: true, status: true },
    });
  const participant = () =>
    fixture.adminPrisma.seasonParticipant.findUniqueOrThrow({
      where: { id: PARTICIPANT },
      select: { participantStatus: true, withdrawnAt: true },
    });
  const seasonEnd = async () =>
    (await fixture.adminPrisma.season.findUniqueOrThrow({ where: { id: 'season-integration' } }))
      .seasonEndDate;

  async function expectNothingWritten() {
    expect(await account()).toMatchObject({ deletedAt: null });
    expect(await participant()).toEqual({ participantStatus: 'ACTIVE', withdrawnAt: null });
    expect(await fixture.adminPrisma.seasonParticipantLifecycleEvent.count()).toBe(0);
  }

  /** The member and another one with a request between them. */
  async function pairWithRequest(status: 'PENDING' | 'ACCEPTED') {
    await seed(OTHER, true);
    const now = await fixture.prisma.getDatabaseNow();
    const [min, max] = [PARTICIPANT, `${OTHER}-participant`].sort();
    const pairKey = `${min}:${max}`;
    await fixture.adminPrisma.matchRequest.create({
      data: {
        id: 'match-request',
        seasonId: 'season-integration',
        pairKey,
        pairMinParticipantId: min!,
        pairMaxParticipantId: max!,
        requesterParticipantId: `${OTHER}-participant`,
        receiverParticipantId: PARTICIPANT,
        status,
        createdAt: new Date(now.getTime() - DAY_MS),
        expiresAt: new Date(now.getTime() + DAY_MS),
        ...(status === 'ACCEPTED' ? { terminalReason: 'ACCEPTED', terminalAt: now } : {}),
      },
    });
    if (status === 'ACCEPTED') {
      await fixture.adminPrisma.activeMatch.create({
        data: {
          id: 'active-match',
          seasonId: 'season-integration',
          pairKey,
          participantAId: min!,
          participantBId: max!,
          createdFromRequestId: 'match-request',
          status: 'ACTIVE',
          startedAt: now,
        },
      });
    }
  }

  it('시즌에 등록한 회원을 먼저 시즌에서 빼고, 본인 탈퇴와 같은 보존과 재가입 제한을 남긴다', async () => {
    await seed(MEMBER, true);
    await pairWithRequest('PENDING');
    await suspend();
    await ask();
    const before = await fixture.prisma.getDatabaseNow();

    // The member withdraws at the database time of the handling, not at the time the sweep was given.
    const result = await fixture.retentionSweepScheduler.runSweep(new Date(Date.now() - DAY_MS));

    expect(result.failedTasks).toEqual([]);
    expect(result.results[TASK]).toEqual({ handledCount: 1 });
    expect(await requests()).toEqual([]);
    const { deletedAt } = await account();
    expect(deletedAt!.getTime()).toBeGreaterThanOrEqual(before.getTime());

    expect(await participant()).toMatchObject({ participantStatus: 'WITHDRAWN' });
    expect(
      await fixture.adminPrisma.matchRequest.findUniqueOrThrow({ where: { id: 'match-request' } }),
    ).toMatchObject({ status: 'CANCELLED_BY_SYSTEM' });
    const [left] = await fixture.adminPrisma.seasonParticipantLifecycleEvent.findMany();
    expect(left).toMatchObject({
      eventType: 'WITHDRAWN',
      actorType: 'ADMIN',
      actorUserId: null,
      reason: 'OPERATOR_ACCOUNT_DELETION',
    });

    const changes = await fixture.adminPrisma.accountChangeEvent.findMany({
      where: { userId: MEMBER },
    });
    expect(changes).toMatchObject([
      {
        type: 'DELETION_REQUESTED',
        actorType: 'ADMIN',
        actorUserId: null,
        operatorAuditEventId: AUDIT_ID,
        reason: null,
        metadata: null,
      },
    ]);
    const end = new Date(deletedAt!.getTime() + THREE_YEARS_MS);
    expect(
      await fixture.adminPrisma.retainedIdentity.findUniqueOrThrow({
        where: { originalUserId: MEMBER },
        select: { deletedAt: true, disposeAfter: true, holds: { select: { holdReason: true } } },
      }),
    ).toEqual({
      deletedAt,
      disposeAfter: end,
      holds: [{ holdReason: 'ENFORCEMENT_RECORD' }],
    });
    expect(
      await fixture.adminPrisma.registrationBlock.findUniqueOrThrow({
        where: { withdrawnUserId: MEMBER },
      }),
    ).toMatchObject({ reason: 'SUSPENSION', blockedUntil: end });
    expect(await fixture.adminPrisma.sanction.count({ where: { targetUserId: MEMBER } })).toBe(1);
  });

  it('시즌에 등록하지 않은 영구정지 회원은 바로 탈퇴시키고, 앞서 건너뛴 요청도 함께 지운다', async () => {
    await seed(MEMBER, false);
    await fixture.adminPrisma.userAccount.update({
      where: { id: MEMBER },
      data: { status: 'BANNED' },
    });
    await skipped('SEASON_STAGE');
    await ask();

    await sweep();

    expect((await account()).deletedAt).not.toBeNull();
    expect(await requests()).toEqual([]);
    expect(await fixture.adminPrisma.seasonParticipantLifecycleEvent.count()).toBe(0);
  });

  it.each([
    ['ACTIVE_MATCH', () => pairWithRequest('ACCEPTED')],
    [
      'SEASON_STAGE',
      () =>
        fixture.adminPrisma.season.update({
          where: { id: 'season-integration' },
          data: { overrideState: 'SEASON_POST_MATCH' },
        }),
    ],
  ] as const)(
    '시즌에서 뺄 수 없으면 탈퇴시키지 않고 이유 %s와 시즌 끝을 남기며, 스스로 다시 하지 않는다',
    async (skipReason, arrange) => {
      await seed(MEMBER, true);
      await arrange();
      await suspend();
      const id = await ask();

      await sweep();

      const told = [
        { id, skippedAt: expect.any(Date) as Date, skipReason, seasonEndDate: await seasonEnd() },
      ];
      expect(await requests()).toEqual(told);
      await expectNothingWritten();

      // What stood in the way is gone, and only another request withdraws the member.
      await fixture.adminPrisma.activeMatch.deleteMany();
      await fixture.adminPrisma.season.update({
        where: { id: 'season-integration' },
        data: { overrideState: null },
      });
      await sweep();
      expect(await requests()).toEqual(told);
      await expectNothingWritten();

      await ask();
      await sweep();
      expect((await account()).deletedAt).not.toBeNull();
      expect(await requests()).toEqual([]);
    },
  );

  it.each([
    ['제재가 철회됨', () => lift()],
    [
      '정지가 끝남',
      () =>
        fixture.adminPrisma.userAccount.update({
          where: { id: MEMBER },
          data: { suspendedUntil: new Date(Date.now() - 1_000) },
        }),
    ],
  ])('처리하기 전에 %s이면 시즌도 계정도 그대로 두고 요청을 지운다', async (_name, reopen) => {
    await seed(MEMBER, true);
    await suspend(new Date(Date.now() + DAY_MS));
    await ask();
    await reopen();

    const result = await sweep();

    expect(result.failedTasks).toEqual([]);
    expect(await requests()).toEqual([]);
    await expectNothingWritten();
  });

  it('참여 철회를 쓰기 직전에 제재가 철회되면 참여도 그대로다', async () => {
    await seed(MEMBER, true);
    await suspend();
    await ask();
    const seasons = fixture.app.get<SeasonContextPort>(SEASON_CONTEXT_PORT, { strict: false });
    const read = seasons.getCurrentSeasonContext.bind(seasons);
    vi.spyOn(seasons, 'getCurrentSeasonContext').mockImplementation(async (...args) => {
      const context = await read(...args);
      await lift();
      return context;
    });

    await sweep();

    expect(await requests()).toEqual([]);
    await expectNothingWritten();
  });

  it('참여를 철회한 뒤 탈퇴하기 전에 제한이 풀리면 계정은 남고 그 사실을 알린다', async () => {
    await seed(MEMBER, true);
    await suspend();
    const id = await ask();
    afterDeregistration(() => lift());

    await sweep();

    expect(await account()).toEqual({ deletedAt: null, status: 'ACTIVE' });
    expect(await participant()).toMatchObject({ participantStatus: 'WITHDRAWN' });
    expect(await requests()).toEqual([
      {
        id,
        skippedAt: expect.any(Date) as Date,
        skipReason: 'RESTRICTION_ENDED',
        seasonEndDate: await seasonEnd(),
      },
    ]);
  });

  it('요청하기 전에 스스로 시즌에서 나간 회원의 제한이 풀렸으면 알릴 것이 없어 요청만 지운다', async () => {
    await seed(MEMBER, true);
    await fixture.adminPrisma.seasonParticipant.update({
      where: { id: PARTICIPANT },
      data: {
        participantStatus: 'WITHDRAWN',
        participationIntent: 'DECLINED',
        withdrawnAt: new Date(Date.now() - DAY_MS),
      },
    });
    await ask();

    await sweep();

    expect(await requests()).toEqual([]);
    expect(await account()).toMatchObject({ deletedAt: null });
  });

  it('참여를 철회한 뒤 탈퇴가 실패하면 요청이 남고, 다음 실행이 탈퇴만 한다', async () => {
    await seed(MEMBER, true);
    await suspend();
    const id = await ask();
    await fixture.adminPrisma.$executeRawUnsafe(
      `CREATE FUNCTION fail_anchor() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected anchor failure'; END $$`,
    );
    await fixture.adminPrisma.$executeRawUnsafe(
      'CREATE TRIGGER fail_anchor BEFORE INSERT ON "RetainedIdentity" FOR EACH ROW EXECUTE FUNCTION fail_anchor()',
    );
    try {
      expect((await sweep()).failedTasks).toEqual([TASK]);
    } finally {
      await fixture.adminPrisma.$executeRawUnsafe('DROP TRIGGER fail_anchor ON "RetainedIdentity"');
      await fixture.adminPrisma.$executeRawUnsafe('DROP FUNCTION fail_anchor()');
    }
    expect(await requests()).toEqual([
      { id, skippedAt: null, skipReason: null, seasonEndDate: null },
    ]);
    expect(await account()).toMatchObject({ deletedAt: null });
    const left = await participant();
    expect(left.participantStatus).toBe('WITHDRAWN');

    expect((await sweep()).failedTasks).toEqual([]);

    expect((await account()).deletedAt).not.toBeNull();
    expect((await participant()).withdrawnAt).toEqual(left.withdrawnAt);
    expect(await fixture.adminPrisma.seasonParticipantLifecycleEvent.count()).toBe(1);
    expect(await requests()).toEqual([]);
  });

  it('준비 단계의 예상 밖 오류는 실패로 남고 다음 실행이 다시 한다', async () => {
    await seed(MEMBER, true);
    await suspend();
    await ask();
    vi.spyOn(
      fixture.app.get(SeasonParticipantsService),
      'deregisterRestrictedMember',
    ).mockRejectedValueOnce(new Error('injected'));

    expect((await sweep()).failedTasks).toEqual([TASK]);
    expect(await requests()).toMatchObject([{ skippedAt: null }]);
    await expectNothingWritten();

    expect((await sweep()).failedTasks).toEqual([]);
    expect((await account()).deletedAt).not.toBeNull();
  });

  describe('건너뛴 결과를 지우는 때', () => {
    const states = {
      '아직 제한됨': () => Promise.resolve(),
      '제한이 풀림': () => lift(),
      탈퇴함: () =>
        fixture.adminPrisma.userAccount.update({
          where: { id: MEMBER },
          data: { deletedAt: new Date() },
        }),
    };

    it.each([
      ['ACTIVE_MATCH', '아직 제한됨', 'running', true],
      ['ACTIVE_MATCH', '아직 제한됨', 'ended', true],
      ['ACTIVE_MATCH', '제한이 풀림', 'running', false],
      ['ACTIVE_MATCH', '탈퇴함', 'running', false],
      ['SEASON_STAGE', '아직 제한됨', 'running', true],
      ['SEASON_STAGE', '아직 제한됨', 'ended', true],
      ['SEASON_STAGE', '제한이 풀림', 'running', false],
      ['SEASON_STAGE', '탈퇴함', 'running', false],
      ['RESTRICTION_ENDED', '아직 제한됨', 'running', true],
      ['RESTRICTION_ENDED', '제한이 풀림', 'running', true],
      ['RESTRICTION_ENDED', '탈퇴함', 'running', false],
      ['RESTRICTION_ENDED', '아직 제한됨', 'ended', false],
      ['RESTRICTION_ENDED', '제한이 풀림', 'ended', false],
    ] as const)('%s, %s, season %s: 남음 %s', async (reason, state, season, stays) => {
      await seed(MEMBER, true);
      await suspend();
      const today = formatKstDate(new Date());
      const id = await skipped(reason, season === 'ended' ? subtractDays(today, 1) : today);
      await states[state]();

      const result = await sweep();

      expect(result.failedTasks).toEqual([]);
      expect((await requests()).map((request) => request.id)).toEqual(stays ? [id] : []);
      // A result never withdraws the member or the participation, whatever the account is by then.
      expect(await participant()).toEqual({ participantStatus: 'ACTIVE', withdrawnAt: null });
      expect(await fixture.adminPrisma.retainedIdentity.count()).toBe(0);
    });
  });

  async function skipped(skipReason: AccountDeletionSkipReason, seasonEndDate = '2027-02-28') {
    const id = randomUUID();
    await fixture.adminPrisma.safetyRetentionRequest.create({
      data: {
        id,
        kind: 'ACCOUNT_DELETION',
        targetUserId: MEMBER,
        operatorAuditEventId: AUDIT_ID,
        requestedAt: new Date(Date.now() - DAY_MS),
        skippedAt: new Date(Date.now() - DAY_MS),
        skipReason,
        seasonEndDate: new Date(seasonEndDate),
      },
    });
    return id;
  }

  function afterDeregistration(work: () => Promise<unknown>) {
    const service = fixture.app.get(SeasonParticipantsService);
    const run = service.deregisterRestrictedMember.bind(service);
    vi.spyOn(service, 'deregisterRestrictedMember').mockImplementation(async (...args) => {
      const answer = await run(...args);
      await work();
      return answer;
    });
  }
});
