import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '#platform/database/prisma.service.js';
import { BlockVisibilityQuery } from '#safety/blocks/queries/block-visibility.query.js';
import { SeasonCarryoverSourceRegistry } from '#user/account-lifecycle/ports/account-carryover-source.port.js';
import { capturePrismaQueryTrace } from '#api-test/integration/_support/integration-query-trace.js';
import { signupBody } from '../auth/auth-http-boundary.fixture.js';
import { DAY_MS, emailOf, useAccountRejoinFixture } from './account-rejoin.fixture.js';

// What a member who withdrew and signed up again still has from the withdrawn account (incident-enforcement.md IE-R10,
// data-retention.md DR-R27).
const effective = vi.hoisted(() => ({ at: new Date(0) }));
vi.mock('#compliance/retention/account-carryovers/withdrawal-records-effective-at.js', () => ({
  leavesWithdrawalRecords: (withdrawnAt: Date) => withdrawnAt.getTime() >= effective.at.getTime(),
}));

const THREE_YEARS_MS = 365 * 3 * DAY_MS;
const MEMBER = 'rejoining';
const EMAIL = emailOf(MEMBER);
const OTHER = 'other';

/** The JSON value without the given keys at any depth. */
function without(value: unknown, keys: readonly string[]): unknown {
  return JSON.parse(
    JSON.stringify(value, (key, item: unknown) => (keys.includes(key) ? undefined : item)),
  );
}

describe('Account rejoin', () => {
  const fixture = useAccountRejoinFixture('account_rejoin');

  beforeEach(async () => {
    effective.at = new Date(0);
    await fixture.seedMember(MEMBER);
    await fixture.seedMember(OTHER);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const hiddenFrom = async (viewerUserId: string, targetUserId: string) =>
    (
      await fixture.suite.app
        .get(BlockVisibilityQuery, { strict: false })
        .getExcludedTargetUserIds({ viewerUserId, targetUserIds: [targetUserId] })
    ).has(targetUserId);

  const copies = () =>
    fixture.suite.prisma.userBlock.findMany({
      where: { carriedFromBlockId: { not: null } },
      orderBy: { carriedFromBlockId: 'asc' },
    });

  async function callBlocks(method: 'get' | 'post' | 'delete', path = '') {
    const token = await fixture.accessToken(OTHER, emailOf(OTHER));
    const response = await request(fixture.auth.server())
      [method](`/api/blocks${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(method === 'get' ? undefined : {});
    // Every answer carries the time it was made.
    return { status: response.status, body: without(response.body, ['serverTime']) };
  }

  describe('두 계정을 잇는 행', () => {
    it('경고를 받은 회원이 탈퇴하면 두 계정을 잇는 행이 생기고 다시 가입한 계정에 묶인다', async () => {
      await fixture.seedSanction(MEMBER, 'WARNING');
      const withdrawnAt = await fixture.withdraw(MEMBER);

      const left = await fixture.carryovers();
      expect(left).toHaveLength(1);
      expect(left[0]).toMatchObject({
        withdrawnUserId: MEMBER,
        currentUserId: null,
        linkedAt: null,
        keepUntil: new Date(withdrawnAt.getTime() + THREE_YEARS_MS),
      });
      // The row names the address by its keyed hash only.
      expect(JSON.stringify(left)).not.toContain(EMAIL);

      const rejoined = await fixture.signUp(EMAIL);
      expect(await fixture.carryovers()).toMatchObject([
        { withdrawnUserId: MEMBER, currentUserId: rejoined, linkedAt: expect.any(Date) as Date },
      ]);
    });

    it('이을 것이 없는 회원의 탈퇴에는 생기지 않는다', async () => {
      await fixture.withdraw(MEMBER);

      expect(await fixture.carryovers()).toEqual([]);
    });

    it('시행 시각보다 앞선 탈퇴에는 이을 것이 있어도 생기지 않는다', async () => {
      effective.at = new Date((await fixture.suite.prisma.getDatabaseNow()).getTime() + DAY_MS);
      await fixture.seedSanction(MEMBER, 'WARNING');
      await fixture.withdraw(MEMBER);

      expect(await fixture.carryovers()).toEqual([]);
      // Nor when a report comes in after the rule applies.
      const report = await fixture.seedOpenReport(MEMBER);
      await fixture.requestRetention('HOLD_PLACE', MEMBER, report.id);
      await fixture.sweep();
      expect(await fixture.carryovers()).toEqual([]);
    });

    it('기한이 끝난 행은 다시 가입한 계정에 묶지 않는다', async () => {
      await fixture.seedSanction(MEMBER, 'WARNING');
      await fixture.withdraw(MEMBER);
      await fixture.admin.accountCarryover.updateMany({
        data: { keepUntil: await fixture.suite.prisma.getDatabaseNow() },
      });

      await fixture.signUp(EMAIL);

      expect(await fixture.carryovers()).toMatchObject([{ currentUserId: null, linkedAt: null }]);
    });

    it('다른 이메일로 가입한 계정에는 묶지 않는다', async () => {
      await fixture.seedSanction(MEMBER, 'WARNING');
      await fixture.withdraw(MEMBER);

      await fixture.signUp(emailOf('newcomer'));

      expect(await fixture.carryovers()).toMatchObject([{ currentUserId: null }]);
    });
  });

  describe('탈퇴한 뒤 접수된 신고', () => {
    it('정지로 끝나면 다시 가입한 계정에 앞 계정이 묶인다', async () => {
      await fixture.withdraw(MEMBER);
      expect(await fixture.carryovers()).toEqual([]);
      const report = await fixture.seedOpenReport(MEMBER);
      await fixture.requestRetention('HOLD_PLACE', MEMBER, report.id);
      await fixture.sweep();
      expect(await fixture.carryovers()).toHaveLength(1);

      await fixture.seedSanction(MEMBER, 'SUSPENSION', { endsInDays: 7 });
      await fixture.closeReport(report.id, 'ACTION_TAKEN');
      await fixture.requestRetention('BLOCK_SETTLE', MEMBER, report.id);
      await fixture.sweep();
      // The suspension ends, and with it the limit on a new account.
      await fixture.admin.registrationBlock.deleteMany({});

      const rejoined = await fixture.signUp(EMAIL);

      expect(await fixture.carryovers()).toMatchObject([
        { withdrawnUserId: MEMBER, currentUserId: rejoined },
      ]);
    });

    it('신고가 더 와도 행은 하나이고 기한은 탈퇴한 때부터 센다', async () => {
      const withdrawnAt = await fixture.withdraw(MEMBER);
      for (const reporter of ['first', 'second']) {
        const report = await fixture.seedOpenReport(MEMBER);
        await fixture.admin.reportCase.update({
          where: { id: report.id },
          data: { reporterUserId: reporter },
        });
        await fixture.requestRetention('HOLD_PLACE', MEMBER, report.id);
        await fixture.sweep();
      }

      expect(await fixture.carryovers()).toMatchObject([
        { withdrawnUserId: MEMBER, keepUntil: new Date(withdrawnAt.getTime() + THREE_YEARS_MS) },
      ]);
    });

    it('조치 없이 끝나면 그 요청을 처리하는 실행에서 지워진다', async () => {
      await fixture.withdraw(MEMBER);
      const report = await fixture.seedOpenReport(MEMBER);
      await fixture.requestRetention('HOLD_PLACE', MEMBER, report.id);
      await fixture.sweep();
      expect(await fixture.carryovers()).toHaveLength(1);

      await fixture.closeReport(report.id, 'NO_ACTION');
      await fixture.requestRetention('BLOCK_SETTLE', MEMBER, report.id);
      const sweep = await fixture.sweep();

      expect(await fixture.carryovers()).toEqual([]);
      // The request deleted it before the disposal task of the same run looked.
      expect(sweep.results['account-carryover']).toMatchObject({ disposedCount: 0 });
    });

    it('식별 기록이 이미 지워진 회원에게는 생기지 않는다', async () => {
      await fixture.withdraw(MEMBER);
      await fixture.admin.archiveJob.deleteMany({});
      await fixture.admin.retainedIdentity.deleteMany({});
      const report = await fixture.seedOpenReport(MEMBER);
      await fixture.requestRetention('HOLD_PLACE', MEMBER, report.id);
      await fixture.sweep();

      expect(await fixture.carryovers()).toEqual([]);
    });
  });

  describe('다른 회원이 건 차단', () => {
    it('탈퇴하고 다시 가입해도 두 회원은 서로 보이지 않고, 메모와 차단 사건은 옮기지 않는다', async () => {
      const block = await fixture.seedBlock(OTHER, MEMBER);
      await fixture.suite.prisma.userBlock.update({
        where: { id: block.id },
        data: { note: '메모' },
      });
      await fixture.withdraw(MEMBER);

      const rejoined = await fixture.signUp(EMAIL);

      expect(await hiddenFrom(OTHER, rejoined)).toBe(true);
      expect(await hiddenFrom(rejoined, OTHER)).toBe(true);
      expect(await copies()).toMatchObject([
        {
          blockerUserId: OTHER,
          blockedUserId: rejoined,
          blockedAt: block.blockedAt,
          note: null,
          unblockedAt: null,
          carriedFromBlockId: block.id,
        },
      ]);
      expect(await fixture.suite.prisma.userBlockEvent.count()).toBe(0);
    });

    it('탈퇴한 회원이 건 차단, 푼 차단, 탈퇴한 회원이 건 차단은 잇지 않는다', async () => {
      await fixture.seedMember('gone');
      await fixture.seedMember('lifted');
      await fixture.seedBlock(MEMBER, OTHER);
      const lifted = await fixture.seedBlock('lifted', MEMBER);
      await fixture.seedBlock('gone', MEMBER);
      await fixture.withdraw('gone');
      await fixture.seedSanction(MEMBER, 'WARNING');
      await fixture.withdraw(MEMBER);
      await fixture.suite.prisma.userBlock.update({
        where: { id: lifted.id },
        data: { unblockedAt: await fixture.suite.prisma.getDatabaseNow() },
      });

      await fixture.signUp(EMAIL);

      expect(await copies()).toEqual([]);
    });

    it('두 번 다시 가입한 계정에는 앞 계정 둘이 모두 묶이고 원래 차단마다 하나씩 이어진다', async () => {
      await fixture.seedMember('another');
      const first = await fixture.seedBlock(OTHER, MEMBER);
      await fixture.withdraw(MEMBER);
      const second = await fixture.signUp(EMAIL);
      const later = await fixture.seedBlock('another', second);
      await fixture.withdraw(second, { email: EMAIL });

      const third = await fixture.signUp(EMAIL, { nickname: '세번째가입' });

      expect(
        (await fixture.carryovers()).map(({ withdrawnUserId, currentUserId }) => [
          withdrawnUserId,
          currentUserId,
        ]),
      ).toEqual(
        expect.arrayContaining([
          [MEMBER, third],
          [second, third],
        ]),
      );
      const carried = (await copies()).filter(({ blockedUserId }) => blockedUserId === third);
      expect(new Set(carried.map(({ carriedFromBlockId }) => carriedFromBlockId))).toEqual(
        new Set([first.id, later.id]),
      );
      expect(carried).toHaveLength(2);
    });

    it('차단한 회원의 목록·개수·풀기 응답은 이어진 차단이 있든 없든 같다', async () => {
      await fixture.seedBlock(OTHER, MEMBER);
      await fixture.withdraw(MEMBER);
      const before = await callBlocks('get');
      const rejoined = await fixture.signUp(EMAIL);
      expect(await copies()).toHaveLength(1);

      const listed = await callBlocks('get');
      expect(listed.status).toBe(200);
      expect(listed).toEqual(before);
      // Lifting a block that the owner never made answers as for any member they do not block.
      expect(await callBlocks('delete', `/${rejoined}`)).toEqual(
        await callBlocks('delete', '/stranger'),
      );
      expect(await copies()).toHaveLength(1);
    });

    it('원래 차단을 풀면 이어진 차단도 사라진다', async () => {
      await fixture.seedBlock(OTHER, MEMBER);
      await fixture.withdraw(MEMBER);
      const rejoined = await fixture.signUp(EMAIL);
      expect(await hiddenFrom(OTHER, rejoined)).toBe(true);

      expect(await callBlocks('delete', `/${MEMBER}`)).toMatchObject({ status: 200 });

      expect(await hiddenFrom(OTHER, rejoined)).toBe(false);
      expect(await copies()).toEqual([]);
    });

    it('차단하기 응답은 상대에게 이어진 차단이 있든 없든 같다', async () => {
      await fixture.seedSeason('season', { endsInDays: 30 });
      await fixture.seedBlock(OTHER, MEMBER);
      await fixture.withdraw(MEMBER);
      const rejoined = await fixture.signUp(EMAIL);
      await fixture.seedMember('newcomer');
      for (const userId of [OTHER, rejoined, 'newcomer']) {
        await fixture.seedParticipant(userId, 'season');
      }
      expect(await copies()).toHaveLength(1);

      const own = ['id', 'blockedUserId', 'blockedAt'];
      const withCopy = await callBlocks('post', `/${rejoined}`);
      const withoutCopy = await callBlocks('post', '/newcomer');

      expect(withCopy).toMatchObject({ status: 201, body: { created: true } });
      expect(without(withCopy, own)).toEqual(without(withoutCopy, own));
    });

    it('이어진 차단이 있는 상대도 새로 차단할 수 있고 원래 차단은 그대로다', async () => {
      const original = await fixture.seedBlock(OTHER, MEMBER);
      await fixture.withdraw(MEMBER);
      const rejoined = await fixture.signUp(EMAIL);

      const own = await fixture.seedBlock(OTHER, rejoined);

      expect(own.carriedFromBlockId).toBeNull();
      // A second one of their own still meets the unique key.
      await expect(fixture.seedBlock(OTHER, rejoined)).rejects.toMatchObject({ code: 'P2002' });
      await fixture.suite.prisma.userBlock.delete({ where: { id: original.id } });
      expect(await copies()).toEqual([]);
      expect(await hiddenFrom(OTHER, rejoined)).toBe(true);
    });

    it('차단 풀기가 가입과 겹쳐도 이어진 차단만 남지 않는다', async () => {
      await fixture.seedBlock(OTHER, MEMBER);
      await fixture.withdraw(MEMBER);
      const grant = await fixture.signupGrant(EMAIL);
      const token = await fixture.accessToken(OTHER, emailOf(OTHER));
      const { prisma } = fixture.suite;
      // The block is lifted after the sign-up wrote its rows and before it commits. The lift waits for that commit, so
      // its answer is read after the sign-up.
      const run = prisma.runReadCommittedTransaction.bind(prisma);
      let lifted: Promise<request.Response> | null = null;
      vi.spyOn(prisma, 'runReadCommittedTransaction').mockImplementation((work, ...options) =>
        run(
          async (tx) => {
            const result = await work(tx);
            if (
              !lifted &&
              (await tx.userBlock.count({ where: { carriedFromBlockId: { not: null } } }))
            ) {
              lifted = Promise.resolve(
                request(fixture.auth.server())
                  .delete(`/api/blocks/${MEMBER}`)
                  .set('Authorization', `Bearer ${token}`)
                  .send({}),
              );
            }
            return result;
          },
          ...options,
        ),
      );

      const signedUp = await fixture.auth.signup(signupBody(EMAIL), grant);

      expect(signedUp.status).toBe(201);
      expect(lifted).not.toBeNull();
      expect((await lifted!).status).toBe(200);
      expect(await prisma.userBlock.count({ where: { unblockedAt: null } })).toBe(0);
      expect(await copies()).toEqual([]);
    });
  });

  describe('시즌 참여 철회', () => {
    it('다시 가입한 계정은 그 시즌에 다시 참여할 수 없다', async () => {
      await fixture.seedSeason('season-now', { endsInDays: 30 });
      await fixture.seedSeasonWithdrawal(MEMBER, 'season-now');
      await fixture.withdraw(MEMBER);

      const rejoined = await fixture.signUp(EMAIL);

      const token = await fixture.accessToken(rejoined, EMAIL);
      const response = await request(fixture.auth.server())
        .post('/api/seasons/current/participation/registration')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect({
        status: response.status,
        code: (response.body as { code?: string }).code,
      }).toEqual({ status: 409, code: 'SEASON_PARTICIPATION_REGISTRATION_NOT_ALLOWED' });
    });

    it('캠퍼스가 다른 시즌의 철회도 이어지고 끝난 시즌의 철회는 이어지지 않는다', async () => {
      await fixture.seedSeason('season-now', { endsInDays: 0 });
      await fixture.seedSeason('season-samcheok', { campus: 'SAMCHEOK', endsInDays: 30 });
      await fixture.seedSeason('season-past', { endsInDays: -1, year: 2025 });
      await fixture.seedSeasonWithdrawal(MEMBER, 'season-now');
      await fixture.seedSeasonWithdrawal(MEMBER, 'season-samcheok', 'SAMCHEOK');
      await fixture.seedSeasonWithdrawal(MEMBER, 'season-past');
      await fixture.withdraw(MEMBER);

      const rejoined = await fixture.signUp(EMAIL, { gender: 'F' });

      const participants = await fixture.suite.prisma.seasonParticipant.findMany({
        where: { userId: rejoined },
        orderBy: { seasonId: 'asc' },
        include: { profile: true, lifecycleEvents: true },
      });
      expect(participants).toMatchObject(
        [
          ['season-now', 'CHUNCHEON'],
          ['season-samcheok', 'SAMCHEOK'],
        ].map(([seasonId, campusCodeSnapshot]) => ({
          seasonId,
          campusCodeSnapshot,
          participationIntent: 'DECLINED',
          participantStatus: 'WITHDRAWN',
          registeredAt: null,
          dormitoryId: null,
          genderSnapshot: 'F',
          profile: null,
          lifecycleEvents: [
            {
              eventType: 'WITHDRAWN',
              actorType: 'SYSTEM',
              actorUserId: null,
              reason: 'CARRIED_OVER',
            },
          ],
        })),
      );
    });
  });

  describe('가입 응답', () => {
    /** The answer of a sign-up and every statement it ran, without what differs between any two accounts. */
    async function signUpTraced(email: string, nickname: string) {
      const grant = await fixture.signupGrant(email);
      const { result, events } = await capturePrismaQueryTrace(
        fixture.suite.app.get(PrismaService),
        () => fixture.auth.signup(signupBody(email, { nickname }), grant),
      );
      return {
        status: result.status,
        headers: Object.keys(result.headers).sort(),
        body: without(result.body, ['accessToken', 'renewalToken', 'id', 'email', 'nickname']),
        // Some reads run side by side, so their order is not the same in every run.
        statements: events.map(({ query }) => query).sort(),
      };
    }

    it('이을 것이 있든 없든 본문·상태·header와 실행한 SQL 문장이 같다', async () => {
      await fixture.seedSeason('season-now', { endsInDays: 30 });
      await fixture.seedSeasonWithdrawal(MEMBER, 'season-now');
      await fixture.seedSanction(MEMBER, 'WARNING');
      await fixture.seedBlock(OTHER, MEMBER);
      await fixture.withdraw(MEMBER);

      const newcomer = await signUpTraced(emailOf('newcomer'), '처음가입');
      const rejoined = await signUpTraced(EMAIL, '다시가입');

      expect(newcomer.status).toBe(201);
      expect(newcomer.statements.length).toBeGreaterThan(5);
      expect(rejoined).toEqual(newcomer);
      // The comparison means something only when this sign-up did carry records.
      expect(await copies()).toHaveLength(1);
    });

    it('잇기가 실패하면 가입 전체가 되돌아간다', async () => {
      await fixture.seedBlock(OTHER, MEMBER);
      await fixture.withdraw(MEMBER);
      const grant = await fixture.signupGrant(EMAIL);
      vi.spyOn(
        fixture.suite.app.get(SeasonCarryoverSourceRegistry, { strict: false }),
        'carryTx',
      ).mockRejectedValue(new Error('carry failed'));

      const response = await fixture.auth.signup(signupBody(EMAIL), grant);

      expect(response.status).toBe(500);
      expect(
        await fixture.suite.prisma.userAccount.count({ where: { emailNormalized: EMAIL } }),
      ).toBe(0);
      expect(await copies()).toEqual([]);
      expect(await fixture.carryovers()).toMatchObject([{ currentUserId: null }]);
    });
  });
});
