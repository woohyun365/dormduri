import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@repo/database/client';
import { PrismaService, RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import { PrismaPoolMetricsService } from '#platform/observability/metrics/prisma-pool-metrics.service.js';
import { AuthAddressRecordEraser } from '#user/auth/application/auth-address-record-eraser.service.js';
import { AuthPasswordHasher } from '#user/auth/application/auth-password-hasher.service.js';
import { hashPassword } from '#user/auth/credentials/password-hashing/password-hash.js';
import { emailOf, useAccountRejoinFixture } from '../account-lifecycle/account-rejoin.fixture.js';
import { SIGNUP_PASSWORD, signupBody } from './auth-http-boundary.fixture.js';

const PEOPLE = 40;

// Many people finish signing up at the same moment while there are hardly any members (#1707). Their rows differ but
// share the same index pages, so none of them may fail or even be tried again because of another person's sign-up.
describe('Sign-up under concurrent submissions', () => {
  const fixture = useAccountRejoinFixture('signup_concurrency');
  const { suite, auth } = fixture;
  let conflicts: { retry: number; exhausted: number };

  beforeEach(() => {
    conflicts = { retry: 0, exhausted: 0 };
    vi.spyOn(
      suite.app.get(PrismaPoolMetricsService),
      'recordSerializableTransactionRetry',
    ).mockImplementation((outcome) => {
      conflicts[outcome] += 1;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Holds every submission after its password hash until `count` of them are there, so their transactions overlap. */
  async function meetBeforeTransaction(count: number) {
    const hash = await hashPassword(SIGNUP_PASSWORD);
    let arrived = 0;
    let open!: () => void;
    const together = new Promise<void>((resolve) => {
      open = resolve;
    });
    vi.spyOn(suite.app.get(AuthPasswordHasher), 'hashSignupPassword').mockImplementation(
      async () => {
        arrived += 1;
        if (arrived === count) open();
        await together;
        return hash;
      },
    );
  }

  /** Submits all at once and counts the answers by status and code. */
  async function submitTogether(
    submissions: readonly { email: string; grant: string; nickname: string }[],
  ) {
    await meetBeforeTransaction(submissions.length);
    auth.resetThrottles();
    const responses = await Promise.all(
      submissions.map(({ email, grant, nickname }) =>
        auth.signup(signupBody(email, { nickname }), grant),
      ),
    );
    const answers: Record<string, number> = {};
    for (const response of responses) {
      const { code } = response.body as { code?: string };
      const answer = [response.status, code].filter(Boolean).join(' ');
      answers[answer] = (answers[answer] ?? 0) + 1;
    }
    return answers;
  }

  it('회원이 없을 때 서로 다른 40명이 동시에 가입하면 모두 충돌 없이 가입한다', async () => {
    const submissions = [];
    for (let index = 0; index < PEOPLE; index += 1) {
      const email = `together-${index}@kangwon.ac.kr`;
      submissions.push({
        email,
        grant: await fixture.signupGrant(email),
        nickname: `동시가입${index}`,
      });
    }

    const answers = await submitTogether(submissions);

    expect({ answers, ...conflicts }).toEqual({
      answers: { 201: PEOPLE },
      retry: 0,
      exhausted: 0,
    });
    expect(await suite.prisma.userAccount.count()).toBe(PEOPLE);
    expect(await suite.prisma.authSession.count()).toBe(PEOPLE);
  }, 60_000);

  it('같은 이메일로 동시에 가입하면 하나만 되고 나머지는 이미 가입된 이메일로 답한다', async () => {
    const email = 'same-address@kangwon.ac.kr';
    const grant = await fixture.signupGrant(email);

    const answers = await submitTogether(
      // One grant may be submitted five times in ten minutes (AU-R116).
      Array.from({ length: 5 }, (_, index) => ({ email, grant, nickname: `같은주소${index}` })),
    );

    expect({ answers, ...conflicts }).toEqual({
      answers: { 201: 1, '201 AUTH_EMAIL_ALREADY_REGISTERED': 4 },
      retry: 0,
      exhausted: 0,
    });
    expect(await suite.prisma.userAccount.count()).toBe(1);
  });

  it('같은 닉네임으로 동시에 가입하면 하나만 되고 나머지의 인증은 쓰이지 않은 채 남는다', async () => {
    const submissions = [];
    for (let index = 0; index < 6; index += 1) {
      const email = `same-nickname-${index}@kangwon.ac.kr`;
      submissions.push({ email, grant: await fixture.signupGrant(email), nickname: '같은닉네임' });
    }

    const answers = await submitTogether(submissions);

    expect({ answers, ...conflicts }).toEqual({
      answers: { 201: 1, '201 AUTH_NICKNAME_ALREADY_TAKEN': 5 },
      retry: 0,
      exhausted: 0,
    });
    expect(await suite.prisma.userAccount.count()).toBe(1);
    expect(await suite.prisma.verificationCode.count({ where: { consumedAt: null } })).toBe(5);
  });

  describe('겹친 탈퇴와 차단 풀기', () => {
    const BLOCKER = 'blocker';
    const MEMBER = 'rejoining';
    const EMAIL = emailOf(MEMBER);

    /** Waits until one connection waits for what the transaction of this backend holds. */
    async function untilSomeoneWaitsFor(tx: Prisma.TransactionClient) {
      const [holder] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await vi.waitFor(
        async () => {
          const waiting = await auth.adminQuery(
            `SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))`,
            [holder?.pid],
          );
          expect(waiting).toBe(1);
        },
        { timeout: 10_000, interval: 20 },
      );
    }

    /**
     * Keeps the first transaction of `client` open after its work until what `meanwhile` starts waits for it. Returns
     * what `meanwhile` started.
     */
    function holdFirstTransaction<T>(
      client: PrismaService | RetentionWorkerPrismaService,
      meanwhile: () => Promise<T>,
    ): () => Promise<T> {
      const run = client.$transaction.bind(client) as unknown as (
        work: (tx: Prisma.TransactionClient) => Promise<unknown>,
        options?: object,
      ) => Promise<unknown>;
      let started: Promise<T> | null = null;
      vi.spyOn(client, '$transaction').mockImplementation(
        (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options?: object) => {
          if (started) return run(work, options);
          return run(async (tx) => {
            const result = await work(tx);
            if (!started) {
              started = meanwhile();
              await untilSomeoneWaitsFor(tx);
            }
            return result;
          }, options);
        },
      );
      return () => {
        if (!started) throw new Error('no transaction was held');
        return started;
      };
    }

    async function liftBlock() {
      const token = await fixture.accessToken(BLOCKER, emailOf(BLOCKER));
      return async () => {
        const response = await request(auth.server())
          .delete(`/api/blocks/${MEMBER}`)
          .set('Authorization', `Bearer ${token}`)
          .send({});
        return {
          status: response.status,
          deleted: (response.body as { deleted?: boolean }).deleted,
        };
      };
    }

    const signUpAgain = (grant: string) => async () => {
      const response = await auth.signup(signupBody(EMAIL), grant);
      return { status: response.status, code: (response.body as { code?: string }).code };
    };

    const openBlocks = () => suite.prisma.userBlock.count({ where: { unblockedAt: null } });
    const copies = () =>
      suite.prisma.userBlock.count({ where: { carriedFromBlockId: { not: null } } });

    describe('검토 중인 신고가 있는 회원이 탈퇴하는 동안', () => {
      let signedUp: () => Promise<{ status: number; code?: string }>;

      beforeEach(async () => {
        // The proof of the address is older than the account; an address with an account gets none.
        const grant = await fixture.signupGrant(EMAIL);
        await fixture.seedMember(MEMBER);
        await fixture.seedOpenReport(MEMBER);
        signedUp = holdFirstTransaction(
          suite.app.get(RetentionWorkerPrismaService),
          signUpAgain(grant),
        );
      });

      it('같은 이메일로 가입하면 탈퇴가 지운 인증을 쓰지 못한다', async () => {
        await fixture.withdraw(MEMBER);

        expect(await signedUp()).toEqual({
          status: 201,
          code: 'AUTH_SIGNUP_EMAIL_VERIFICATION_REQUIRED',
        });
        expect(await suite.prisma.userAccount.count({ where: { deletedAt: null } })).toBe(0);
      });

      it('인증이 남아 있어도 탈퇴가 남긴 재가입 제한을 지나치지 않는다', async () => {
        const { subjectKey } = await suite.prisma.verificationCode.findFirstOrThrow();
        vi.spyOn(suite.app.get(AuthAddressRecordEraser), 'eraseInTransaction').mockResolvedValue(
          subjectKey,
        );

        await fixture.withdraw(MEMBER);

        expect(await signedUp()).toEqual({ status: 201, code: 'AUTH_EMAIL_ALREADY_REGISTERED' });
        expect(await suite.prisma.userAccount.count({ where: { deletedAt: null } })).toBe(0);
        // Nothing of the refused sign-up is saved.
        expect(await suite.prisma.verificationCode.count({ where: { consumedAt: null } })).toBe(1);
      });
    });

    describe('차단당한 회원이 탈퇴한 뒤', () => {
      let grant: string;
      let lift: Awaited<ReturnType<typeof liftBlock>>;

      beforeEach(async () => {
        await fixture.seedMember(BLOCKER);
        await fixture.seedMember(MEMBER);
        await fixture.seedBlock(BLOCKER, MEMBER);
        await fixture.withdraw(MEMBER);
        grant = await fixture.signupGrant(EMAIL);
        lift = await liftBlock();
      });

      it('차단 풀기가 끝나기 전에 가입하면 풀린 차단을 잇지 않는다', async () => {
        const signedUp = holdFirstTransaction(suite.prisma, signUpAgain(grant));

        expect(await lift()).toEqual({ status: 200, deleted: true });

        expect(await signedUp()).toEqual({ status: 201, code: undefined });
        expect({ open: await openBlocks(), copies: await copies() }).toEqual({
          open: 0,
          copies: 0,
        });
      });

      it('가입이 끝나기 전에 차단을 풀면 가입에 이어진 차단도 함께 지운다', async () => {
        const lifted = holdFirstTransaction(suite.prisma, lift);

        expect(await signUpAgain(grant)()).toEqual({ status: 201, code: undefined });

        expect(await lifted()).toEqual({ status: 200, deleted: true });
        expect({ open: await openBlocks(), copies: await copies() }).toEqual({
          open: 0,
          copies: 0,
        });
      });

      it('같은 차단을 두 요청이 함께 풀면 한 번만 풀고 기록도 하나다', async () => {
        const second = holdFirstTransaction(suite.prisma, lift);

        expect(await lift()).toEqual({ status: 200, deleted: true });
        const first = await suite.prisma.userBlock.findFirstOrThrow();

        expect(await second()).toEqual({ status: 200, deleted: false });
        const event = await suite.prisma.userBlockEvent.findMany({
          where: { eventType: 'UNBLOCKED' },
        });
        expect(event).toHaveLength(1);
        expect(event[0]?.occurredAt).toEqual(first.unblockedAt);
        expect((await suite.prisma.userBlock.findFirstOrThrow()).unblockedAt).toEqual(
          first.unblockedAt,
        );
      });
    });
  });
});
