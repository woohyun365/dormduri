import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { AuthSessionService } from '../../../src/auth/sessions/auth-session.service.js';
import {
  CHAT_MATCH_THREAD_LIFECYCLE_PORT,
  type ChatMatchThreadLifecyclePort,
} from '../../../src/chat/application/ports/chat-match-thread-lifecycle.port.js';
import { ActiveMatchLifecycleEventWriter } from '../../../src/matches/active/lifecycle-events/active-match-lifecycle-event.writer.js';
import { ActiveMatchViewQuery } from '../../../src/matches/active/queries/active-match-view.query.js';
import { AcceptMatchRequestCommand } from '../../../src/matches/requests/commands/accept-match-request.command.js';
import { CreateMatchRequestCommand } from '../../../src/matches/requests/commands/create-match-request.command.js';
import { MatchRequestCreationEvaluator } from '../../../src/matches/requests/eligibility/match-request-creation.evaluator.js';
import { MatchRequestAcceptanceRepository } from '../../../src/matches/requests/persistence/match-request-acceptance.repository.js';
import { MatchRequestRepository } from '../../../src/matches/requests/persistence/match-request.repository.js';
import type { PrismaService } from '../../../src/platform/database/prisma.service.js';
import { SeasonParticipantsService } from '../../../src/season-participants/application/season-participants.service.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '../../../src/seasons/ports/season-context.port.js';
import { CreateBlockCommand } from '../../../src/social-safety/blocks/commands/create-block.command.js';
import { BlockTargetPolicyEvaluator } from '../../../src/social-safety/blocks/policies/block-target-policy.evaluator.js';
import { BlockPresenter } from '../../../src/social-safety/blocks/presenters/block.presenter.js';
import { BlockRepository } from '../../../src/social-safety/blocks/repositories/block.repository.js';
import { BlockSideEffectService } from '../../../src/social-safety/blocks/side-effects/block-side-effect.service.js';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { authContext } from '../_support/fixtures/auth-context.fixture.js';
import { seedBaseSeasonFixtures } from '../_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '../_support/fixtures/participants.fixture.js';

const SEASON_ID = 'season-integration';
const DAY_MS = 24 * 60 * 60 * 1_000;

const members = {
  a: { userId: 'user-a', participantId: 'participant-a', email: 'user-a@kangwon.ac.kr' },
  b: { userId: 'user-b', participantId: 'participant-b', email: 'user-b@kangwon.ac.kr' },
} as const;
type MemberKey = keyof typeof members;

const PAIR_KEY = [members.a.participantId, members.b.participantId].sort().join(':');

/** Where a test stops one transaction once so that another command can commit in between. */
type PausePoint =
  | { kind: 'transaction-start' }
  | {
      kind: 'transaction-call';
      model: string;
      method: string;
      when: 'before' | 'after';
    };

// Matching policy "사용자 차단": a match request is blocked at the source in both directions and the other side is
// not told about the block. The server holds this on its own, not only by hiding blocked members in the list.
describe('Match requests between members with an active block', () => {
  const suite = useIntegrationTestSuite('match_request_block');

  function server() {
    return suite.app.getHttpServer() as Parameters<typeof request>[0];
  }

  async function seedMembers() {
    await seedBaseSeasonFixtures(suite.prisma);
    await seedRegisteredAssignedParticipant(suite.prisma, {
      ...members.a,
      nickname: '유저가',
    });
    await seedRegisteredAssignedParticipant(suite.prisma, {
      ...members.b,
      nickname: '유저나',
    });
  }

  async function bearer(member: MemberKey) {
    const issued = await suite.app
      .get(AuthSessionService)
      .issueAuthResult(members[member].userId, members[member].email, false);
    return `Bearer ${issued.accessToken}`;
  }

  async function createRequest(from: MemberKey, to: MemberKey, expectedStatus: number) {
    const authorization = await bearer(from);
    return request(server())
      .post('/api/matches/requests')
      .set('Authorization', authorization)
      .send({ targetUserId: members[to].userId })
      .expect(expectedStatus);
  }

  async function block(blocker: MemberKey, blocked: MemberKey) {
    await request(server())
      .post(`/api/blocks/${members[blocked].userId}`)
      .set('Authorization', await bearer(blocker))
      .send({})
      .expect(201);
  }

  async function unblock(blocker: MemberKey, blocked: MemberKey) {
    await request(server())
      .delete(`/api/blocks/${members[blocked].userId}`)
      .set('Authorization', await bearer(blocker))
      .expect(200);
  }

  /** A block row without the block command's side effects: the pending request it would have cancelled stays. */
  async function insertBlockRowOnly(blocker: MemberKey, blocked: MemberKey) {
    await suite.prisma.userBlock.create({
      data: { blockerUserId: members[blocker].userId, blockedUserId: members[blocked].userId },
    });
  }

  async function seedTerminalRequest(input: {
    id: string;
    from: MemberKey;
    to: MemberKey;
    status: 'EXPIRED' | 'REJECTED';
    terminalAgoMs: number;
  }) {
    const now = await suite.prisma.getDatabaseNow();
    const terminalAt = new Date(now.getTime() - input.terminalAgoMs);
    const [pairMinParticipantId, pairMaxParticipantId] = [
      members.a.participantId,
      members.b.participantId,
    ].sort();
    await suite.prisma.matchRequest.create({
      data: {
        id: input.id,
        seasonId: SEASON_ID,
        pairKey: PAIR_KEY,
        pairMinParticipantId: pairMinParticipantId!,
        pairMaxParticipantId: pairMaxParticipantId!,
        requesterParticipantId: members[input.from].participantId,
        receiverParticipantId: members[input.to].participantId,
        status: input.status,
        terminalReason: input.status === 'EXPIRED' ? 'EXPIRED' : 'REJECTED_BY_RECEIVER',
        terminalAt,
        createdAt: new Date(terminalAt.getTime() - DAY_MS),
        expiresAt: new Date(terminalAt.getTime() + DAY_MS),
      },
    });
  }

  function pendingRequestCount() {
    return suite.prisma.matchRequest.count({
      where: { seasonId: SEASON_ID, pairKey: PAIR_KEY, status: 'PENDING' },
    });
  }

  function activeBlockCount() {
    return suite.prisma.userBlock.count({
      where: {
        unblockedAt: null,
        OR: [
          { blockerUserId: members.a.userId, blockedUserId: members.b.userId },
          { blockerUserId: members.b.userId, blockedUserId: members.a.userId },
        ],
      },
    });
  }

  /**
   * The suite's Prisma service, except that one point of the command's work waits for `between` (another command
   * that commits) before it goes on. Later passes, a retry of the transaction included, go straight through.
   */
  function prismaPausingOnce(pausePoint: PausePoint, between: () => Promise<void>): PrismaService {
    const real = suite.prisma;
    let paused = false;
    const pauseOnce = async () => {
      if (paused) return;
      paused = true;
      await between();
    };
    const pausingDelegate = (delegate: object, method: string, when: 'before' | 'after') =>
      new Proxy(delegate, {
        get(target, property) {
          const value: unknown = Reflect.get(target, property);
          if (property !== method || typeof value !== 'function') return value;
          return async (...args: unknown[]) => {
            if (when === 'before') await pauseOnce();
            const result: unknown = await (value as (...callArgs: unknown[]) => unknown).apply(
              target,
              args,
            );
            if (when === 'after') await pauseOnce();
            return result;
          };
        },
      });
    const pausingTx = (tx: object) =>
      pausePoint.kind === 'transaction-call'
        ? new Proxy(tx, {
            get(target, property) {
              const value: unknown = Reflect.get(target, property);
              return property === pausePoint.model
                ? pausingDelegate(value as object, pausePoint.method, pausePoint.when)
                : value;
            },
          })
        : tx;

    return new Proxy(real, {
      get(target, property) {
        if (property === 'runSerializableTransaction') {
          return async <T>(operation: (tx: object) => Promise<T>) => {
            if (pausePoint.kind === 'transaction-start') await pauseOnce();
            return target.runSerializableTransaction((tx) => operation(pausingTx(tx)));
          };
        }
        const value: unknown = Reflect.get(target, property);
        return typeof value === 'function' ? (value as () => unknown).bind(target) : value;
      },
    });
  }

  function createRequestCommand(prisma: PrismaService) {
    return new CreateMatchRequestCommand(
      prisma,
      suite.app.get(MatchRequestCreationEvaluator),
      suite.app.get(MatchRequestRepository),
    );
  }

  function acceptRequestCommand(prisma: PrismaService) {
    return new AcceptMatchRequestCommand(
      prisma,
      suite.app.get<SeasonContextPort>(SEASON_CONTEXT_PORT),
      suite.app.get(SeasonParticipantsService),
      suite.app.get<ChatMatchThreadLifecyclePort>(CHAT_MATCH_THREAD_LIFECYCLE_PORT),
      suite.app.get(ActiveMatchViewQuery),
      suite.app.get(MatchRequestAcceptanceRepository),
      suite.app.get(ActiveMatchLifecycleEventWriter),
    );
  }

  function createBlockCommand(prisma: PrismaService) {
    return new CreateBlockCommand(
      prisma,
      suite.app.get(BlockRepository),
      suite.app.get(BlockTargetPolicyEvaluator),
      suite.app.get(BlockSideEffectService),
      suite.app.get(BlockPresenter),
    );
  }

  describe('creation', () => {
    it.each([
      { blocker: 'a', blocked: 'b', from: 'a', to: 'b' },
      { blocker: 'a', blocked: 'b', from: 'b', to: 'a' },
      { blocker: 'b', blocked: 'a', from: 'a', to: 'b' },
      { blocker: 'b', blocked: 'a', from: 'b', to: 'a' },
    ] as const)(
      'when $blocker blocks $blocked, a request from $from to $to is refused without naming the block',
      async ({ blocker, blocked, from, to }) => {
        await seedMembers();
        await block(blocker, blocked);

        const response = await createRequest(from, to, 409);

        expect(response.body).toMatchObject({ code: 'MATCH_REQUEST_NOT_ALLOWED' });
        expect(JSON.stringify(response.body)).not.toMatch(/차단|block/iu);
        await expect(
          suite.prisma.matchRequest.count({ where: { seasonId: SEASON_ID, pairKey: PAIR_KEY } }),
        ).resolves.toBe(0);
      },
    );
  });

  describe('acceptance', () => {
    it.each([
      { blocker: 'a', blocked: 'b' },
      { blocker: 'b', blocked: 'a' },
    ] as const)(
      'when $blocker blocks $blocked after the accept call began, the locked re-check closes the request instead of matching',
      async ({ blocker, blocked }) => {
        await seedMembers();
        const created = await createRequest('a', 'b', 201);
        const requestId = (created.body as { request: { id: string } }).request.id;
        // The receiver's context is read before the transaction; the block lands after that and before the
        // transaction takes its locks. A pending request left behind by a block is the case this re-check guards.
        const command = acceptRequestCommand(
          prismaPausingOnce({ kind: 'transaction-start' }, () =>
            insertBlockRowOnly(blocker, blocked),
          ),
        );

        const result = await command.execute(authContext(members.b.userId), requestId);

        expect(result.activeMatch).toBeNull();
        expect(result.request).toMatchObject({ id: requestId, status: 'CANCELLED_BY_SYSTEM' });
        await expect(
          suite.prisma.matchRequest.findUniqueOrThrow({
            where: { id: requestId },
            select: { status: true, terminalReason: true },
          }),
        ).resolves.toEqual({
          status: 'CANCELLED_BY_SYSTEM',
          terminalReason: 'MATCH_PRECONDITION_FAILED',
        });
        await expect(
          suite.prisma.activeMatch.count({ where: { seasonId: SEASON_ID } }),
        ).resolves.toBe(0);
        await expect(
          suite.prisma.seasonParticipant.count({
            where: {
              id: { in: [members.a.participantId, members.b.participantId] },
              participantStatus: 'MATCHED',
            },
          }),
        ).resolves.toBe(0);
      },
    );
  });

  describe('a block and a request that run at the same time', () => {
    it('a block that commits while the request transaction is about to insert leaves no pending request', async () => {
      await seedMembers();
      const command = createRequestCommand(
        prismaPausingOnce(
          { kind: 'transaction-call', model: 'matchRequest', method: 'create', when: 'before' },
          () => block('b', 'a'),
        ),
      );

      await expect(
        command.execute(authContext(members.a.userId), { targetUserId: members.b.userId }),
      ).rejects.toMatchObject({ response: { code: 'MATCH_REQUEST_NOT_ALLOWED' } });

      await expect(activeBlockCount()).resolves.toBe(1);
      await expect(pendingRequestCount()).resolves.toBe(0);
    });

    it('a request that commits after the block transaction read the pending requests is cancelled by the block', async () => {
      await seedMembers();
      const command = createBlockCommand(
        prismaPausingOnce(
          { kind: 'transaction-call', model: 'matchRequest', method: 'findMany', when: 'after' },
          async () => {
            await createRequest('a', 'b', 201);
          },
        ),
      );

      const result = await command.execute({
        authUser: authContext(members.b.userId),
        targetUserId: members.a.userId,
        note: null,
      });

      expect(result).toMatchObject({ created: true });
      await expect(activeBlockCount()).resolves.toBe(1);
      await expect(pendingRequestCount()).resolves.toBe(0);
      await expect(
        suite.prisma.matchRequest.findMany({
          where: { seasonId: SEASON_ID, pairKey: PAIR_KEY },
          select: { status: true, terminalReason: true },
        }),
      ).resolves.toEqual([
        { status: 'CANCELLED_BY_SYSTEM', terminalReason: 'MATCH_PRECONDITION_FAILED' },
      ]);
    });
  });

  // Matching policy "차단과 다른 시스템의 독립성": a block and its release change neither the per-direction count of 5
  // nor the 2-day cooldown.
  describe('after the block is released', () => {
    it('the same direction can request again and the request the block cancelled still counts', async () => {
      await seedMembers();
      await createRequest('a', 'b', 201);
      await block('b', 'a');
      await createRequest('a', 'b', 409);

      await unblock('b', 'a');
      await createRequest('a', 'b', 201);

      await expect(
        suite.prisma.matchRequest.findMany({
          where: {
            seasonId: SEASON_ID,
            requesterParticipantId: members.a.participantId,
            receiverParticipantId: members.b.participantId,
          },
          orderBy: { createdAt: 'asc' },
          select: { status: true, terminalReason: true },
        }),
      ).resolves.toEqual([
        { status: 'CANCELLED_BY_SYSTEM', terminalReason: 'MATCH_PRECONDITION_FAILED' },
        { status: 'PENDING', terminalReason: null },
      ]);
    });

    it('a direction that used its 5 requests before the block stays used up, the other direction does not', async () => {
      await seedMembers();
      for (let index = 0; index < 5; index += 1) {
        await seedTerminalRequest({
          id: `used-request-${index}`,
          from: 'a',
          to: 'b',
          status: 'EXPIRED',
          terminalAgoMs: 10 * DAY_MS,
        });
      }
      await block('b', 'a');
      const whileBlocked = await createRequest('a', 'b', 409);
      expect(whileBlocked.body).toMatchObject({ code: 'MATCH_REQUEST_NOT_ALLOWED' });

      await unblock('b', 'a');
      const afterRelease = await createRequest('a', 'b', 409);
      expect(afterRelease.body).toMatchObject({ code: 'MATCH_REQUEST_DIRECTION_LIMIT_REACHED' });
      await createRequest('b', 'a', 201);
    });

    it('a cooldown that started before the block still runs after the release', async () => {
      await seedMembers();
      await seedTerminalRequest({
        id: 'rejected-request',
        from: 'a',
        to: 'b',
        status: 'REJECTED',
        terminalAgoMs: 60 * 60 * 1_000,
      });
      await block('b', 'a');
      const whileBlocked = await createRequest('a', 'b', 409);
      expect(whileBlocked.body).toMatchObject({ code: 'MATCH_REQUEST_NOT_ALLOWED' });

      await unblock('b', 'a');
      const afterRelease = await createRequest('a', 'b', 409);
      expect(afterRelease.body).toMatchObject({ code: 'MATCH_REQUEST_DIRECTION_COOLDOWN_ACTIVE' });
    });
  });
});
