import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { realtimeTicketResponseSchema } from '@repo/shared/realtime';
import { SyntheticAccountService } from '#user/account-lifecycle/synthetic-accounts/synthetic-account.service.js';
import type { SyntheticAccountKind } from '#user/account-lifecycle/synthetic-accounts/synthetic-account.commands.js';
import {
  hashPassword,
  verifyPasswordHash,
} from '#user/auth/credentials/password-hashing/password-hash.js';
import {
  findActiveMemberContext,
  findMemberContext,
  listVerifiedMembersOnCampus,
} from '#user/members/context/member-context.reader.js';
import { buildRoommateSearchCandidateWhere } from '#matching/roommate-search/candidates/roommate-search-candidate.query.js';
import { buildRegistrationCompleteParticipantWhere } from '#matching/season-participants/policies/registration-complete-participant.prisma-policy.js';
import { useAccountLifecycleIntegrationFixture } from '#api-test/integration/_support/account-lifecycle.fixture.js';
import {
  DEFAULT_LIFESTYLE,
  toCompleteLifestyleColumnData,
} from '#api-test/integration/_support/fixtures/lifestyle-profile.fixture.js';

const SYNTHETIC_PASSWORD = 'Synthetic2468';
const SYNTHETIC_EMAIL = 'success+owner-check@simulator.amazonses.com';
const SYNTHETIC_NOT_ALLOWED = 'AUTH_SYNTHETIC_ACCOUNT_NOT_ALLOWED';

/**
 * Synthetic accounts (D-ADB10) against PostgreSQL with the user API role: the commands that create one and set its
 * password, the guard that keeps its session on the allowed routes (catalog VO-22, node A part), and the member
 * reads that leave it out (catalog VO-15, node A part).
 */
describe('synthetic account integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('synthetic_account');

  function syntheticAccounts() {
    return fixture.app.get(SyntheticAccountService);
  }

  async function createSynthetic(
    input: { kind?: SyntheticAccountKind; email?: string; nickname?: string } = {},
  ) {
    return syntheticAccounts().create({
      kind: input.kind ?? 'SYNTHETIC_OWNER_CHECK',
      email: input.email ?? SYNTHETIC_EMAIL,
      nickname: input.nickname ?? '운영자점검1',
      gender: 'M',
      campus: 'CHUNCHEON',
      collegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
      birthYear: 2000,
      passwordHash: await hashPassword(SYNTHETIC_PASSWORD),
    });
  }

  function login(email: string, password: string) {
    return request(fixture.httpServer)
      .post('/auth/login')
      .send({ email, password, rememberMe: false });
  }

  async function signIn(email: string, password: string) {
    const response = await login(email, password).expect(200);
    const body = response.body as { success: boolean; accessToken: string };
    expect(body.success, JSON.stringify(body)).toBe(true);
    return body.accessToken;
  }

  function changeEvents(userId: string) {
    return fixture.prisma.accountChangeEvent.findMany({
      where: { userId },
      select: { type: true, actorType: true, actorUserId: true, metadata: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  describe('commands', () => {
    it('만들기는 계정·credential·기본 정보·identity와 system 변경 기록을 함께 남기고 그 계정은 로그인된다', async () => {
      const { userId } = await createSynthetic();

      const account = await fixture.prisma.userAccount.findUniqueOrThrow({
        where: { id: userId },
        include: {
          passwordCredential: true,
          profileBasics: true,
          displayIdentity: true,
          academicIdentity: true,
        },
      });
      expect(account).toMatchObject({
        email: SYNTHETIC_EMAIL,
        emailNormalized: SYNTHETIC_EMAIL,
        kind: 'SYNTHETIC_OWNER_CHECK',
        status: 'ACTIVE',
        deletedAt: null,
        profileBasics: { gender: 'M', campus: 'CHUNCHEON' },
        displayIdentity: { nickname: '운영자점검1', nicknameNormalized: '운영자점검1' },
        academicIdentity: { collegeCode: 'CHUNCHEON_ARTS_ENGINEERING', birthYear: 2000 },
      });
      await expect(
        verifyPasswordHash(account.passwordCredential!.passwordHash, SYNTHETIC_PASSWORD),
      ).resolves.toBe(true);
      expect(await changeEvents(userId)).toEqual([
        {
          type: 'SYNTHETIC_ACCOUNT_CREATED',
          actorType: 'SYSTEM',
          actorUserId: null,
          metadata: { kind: 'SYNTHETIC_OWNER_CHECK' },
        },
      ]);

      await signIn(SYNTHETIC_EMAIL, SYNTHETIC_PASSWORD);
    });

    it('같은 메일 주소나 닉네임의 계정이 있으면 만들지 않는다', async () => {
      await createSynthetic();

      await expect(createSynthetic({ nickname: '운영자점검2' })).rejects.toMatchObject({
        reason: 'EMAIL_TAKEN',
      });
      await expect(
        createSynthetic({ email: 'success+cron@simulator.amazonses.com' }),
      ).rejects.toMatchObject({ reason: 'NICKNAME_TAKEN' });
      expect(await fixture.prisma.userAccount.count()).toBe(1);
      expect(await fixture.prisma.accountChangeEvent.count()).toBe(1);
    });

    it('비밀번호 다시 두기는 모든 기기 session을 끊고 새 비밀번호로만 로그인되게 한다', async () => {
      const { userId } = await createSynthetic({ kind: 'SYNTHETIC_UNATTENDED' });
      const firstDevice = await signIn(SYNTHETIC_EMAIL, SYNTHETIC_PASSWORD);
      const secondDevice = await signIn(SYNTHETIC_EMAIL, SYNTHETIC_PASSWORD);

      await expect(
        syntheticAccounts().resetPassword({
          email: SYNTHETIC_EMAIL,
          passwordHash: await hashPassword('Rotated13579'),
        }),
      ).resolves.toEqual({ userId });

      for (const accessToken of [firstDevice, secondDevice]) {
        const session = await request(fixture.httpServer)
          .get('/auth/session')
          .set('Authorization', `Bearer ${accessToken}`)
          .expect(200);
        expect((session.body as { authenticated: boolean }).authenticated).toBe(false);
      }
      expect(await fixture.prisma.authSession.count({ where: { userId, revokedAt: null } })).toBe(
        0,
      );
      const oldPassword = await login(SYNTHETIC_EMAIL, SYNTHETIC_PASSWORD).expect(200);
      expect((oldPassword.body as { success: boolean }).success).toBe(false);
      await signIn(SYNTHETIC_EMAIL, 'Rotated13579');
      expect((await changeEvents(userId)).map((event) => [event.type, event.actorType])).toEqual([
        ['SYNTHETIC_ACCOUNT_CREATED', 'SYSTEM'],
        ['SYNTHETIC_PASSWORD_RESET', 'SYSTEM'],
      ]);
    });

    it('회원 계정은 합성 계정 command로 비밀번호를 바꾸지 않는다', async () => {
      await fixture.seedVerifiedUser({
        userId: 'member-a',
        email: 'member-a@kangwon.ac.kr',
        nickname: '회원가',
      });
      const before = await fixture.prisma.userPasswordCredential.findUniqueOrThrow({
        where: { userId: 'member-a' },
      });

      await expect(
        syntheticAccounts().resetPassword({
          email: 'member-a@kangwon.ac.kr',
          passwordHash: await hashPassword('Rotated13579'),
        }),
      ).rejects.toMatchObject({ reason: 'NOT_SYNTHETIC_ACCOUNT' });

      await expect(
        fixture.prisma.userPasswordCredential.findUniqueOrThrow({ where: { userId: 'member-a' } }),
      ).resolves.toEqual(before);
      expect(await changeEvents('member-a')).toEqual([]);
    });
  });

  describe('route guard', () => {
    const allowedReads = [
      '/auth/session',
      '/auth/sessions',
      '/api/users/me',
      '/api/home/dashboard',
      '/api/support/tickets',
      '/api/notifications',
      '/api/notifications/unread-count',
    ];
    const deniedReads = [
      '/api/matches/overview',
      '/api/roommate-search/manifest',
      '/api/bookmarks',
      '/api/support/tickets/ticket-1',
      '/api/notices/dismissals',
      '/api/seasons/current/participation/selectable-dormitories',
    ];

    it('합성 계정 session은 허용 route만 닿고 나머지 route는 거부 code 하나를 받는다', async () => {
      await createSynthetic();
      const accessToken = await signIn(SYNTHETIC_EMAIL, SYNTHETIC_PASSWORD);

      for (const path of allowedReads) {
        const response = await request(fixture.httpServer)
          .get(path)
          .set('Authorization', `Bearer ${accessToken}`);
        expect(response.status, `${path} ${JSON.stringify(response.body)}`).toBe(200);
      }
      for (const path of deniedReads) {
        const response = await request(fixture.httpServer)
          .get(path)
          .set('Authorization', `Bearer ${accessToken}`);
        expect(response.status, path).toBe(403);
        expect((response.body as { code: string }).code, path).toBe(SYNTHETIC_NOT_ALLOWED);
      }
      // Writes on member features and account deletion are refused before their checks.
      for (const [path, body] of [
        ['/api/users/me/delete', { password: SYNTHETIC_PASSWORD }],
        ['/api/notices/dismissals', { noticeId: 'notice-1' }],
        ['/api/notifications/read', { notificationIds: ['notification-1'] }],
        ['/api/notifications/read-all', {}],
        ['/api/notifications/notification-1/read', {}],
        ['/api/notifications/hide', { notificationIds: ['notification-1'] }],
      ] as const) {
        const response = await request(fixture.httpServer)
          .post(path)
          .set('Authorization', `Bearer ${accessToken}`)
          .send(body);
        expect(response.status, path).toBe(403);
        expect((response.body as { code: string }).code, path).toBe(SYNTHETIC_NOT_ALLOWED);
      }
      // A synthetic account takes a realtime ticket (D-RT15); the namespace decides whether it connects.
      const ticketResponse = await request(fixture.httpServer)
        .post('/api/realtime/tickets')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(ticketResponse.status, JSON.stringify(ticketResponse.body)).toBe(201);
      expect(realtimeTicketResponseSchema.safeParse(ticketResponse.body).success).toBe(true);
      expect(
        await fixture.prisma.userAccount.count({
          where: { email: SYNTHETIC_EMAIL, deletedAt: null },
        }),
      ).toBe(1);
    });

    it('합성 계정은 자기 문의 목록만 읽고, 문의 상세·작성·이어 쓰기·메일 켜기와 끄기는 거부된다', async () => {
      const { userId } = await createSynthetic();
      await fixture.seedVerifiedUser({
        userId: 'member-a',
        email: 'member-a@kangwon.ac.kr',
        nickname: '회원가',
      });
      await fixture.prisma.supportTicket.createMany({
        data: [
          { id: 'ticket-own', requesterUserId: userId, category: 'OTHER', subject: '점검 문의' },
          { id: 'ticket-member', requesterUserId: 'member-a', category: 'OTHER', subject: '문의' },
        ],
      });
      const accessToken = await signIn(SYNTHETIC_EMAIL, SYNTHETIC_PASSWORD);

      const list = await request(fixture.httpServer)
        .get('/api/support/tickets')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect((list.body as { items: Array<{ id: string }> }).items.map((item) => item.id)).toEqual([
        'ticket-own',
      ]);

      for (const [method, path, body] of [
        ['get', '/api/support/tickets/ticket-own', undefined],
        ['post', '/api/support/tickets', { category: 'OTHER', subject: '문의', body: '본문' }],
        ['post', '/api/support/tickets/ticket-own/messages', { body: '본문' }],
        ['post', '/api/support/tickets/hide', { ticketIds: ['ticket-own'] }],
        [
          'patch',
          '/api/support/tickets/ticket-own/email-reply-consent',
          { emailReplyConsent: false },
        ],
        [
          'patch',
          '/api/support/tickets/ticket-own/email-reply-consent',
          { emailReplyConsent: true },
        ],
      ] as const) {
        const response = await request(fixture.httpServer)
          [method](path)
          .set('Authorization', `Bearer ${accessToken}`)
          .send(body);
        expect(response.status, `${method} ${path}`).toBe(403);
        expect((response.body as { code: string }).code, path).toBe(SYNTHETIC_NOT_ALLOWED);
      }
      expect(await fixture.prisma.supportTicket.count()).toBe(2);
      expect(await fixture.prisma.supportTicketMessage.count()).toBe(0);
    });

    it('회원 session은 같은 거부 route에 합성 계정 거부 code를 받지 않는다', async () => {
      await fixture.seedVerifiedUser({
        userId: 'member-a',
        email: 'member-a@kangwon.ac.kr',
        nickname: '회원가',
      });
      const accessToken = await fixture.issueAccessToken('member-a', 'member-a@kangwon.ac.kr');

      for (const path of deniedReads) {
        const response = await request(fixture.httpServer)
          .get(path)
          .set('Authorization', `Bearer ${accessToken}`);
        expect((response.body as { code?: string }).code, path).not.toBe(SYNTHETIC_NOT_ALLOWED);
      }
    });
  });

  describe('member reads leave synthetic accounts out', () => {
    async function seedRegisteredParticipant(userId: string, nickname: string) {
      const now = await fixture.prisma.getDatabaseNow();
      const participantId = `${userId}-participant`;
      await fixture.prisma.seasonParticipant.create({
        data: {
          id: participantId,
          seasonId: 'season-integration',
          userId,
          participationIntent: 'REGISTERED',
          registeredAt: now,
          dormitoryId: 'dasan',
          dormitorySelectionState: 'ASSIGNED',
          participantStatus: 'ACTIVE',
          campusCodeSnapshot: 'CHUNCHEON',
          genderSnapshot: 'M',
          joinedAt: now,
          activatedAt: now,
          profile: {
            create: {
              nicknameSnapshot: nickname,
              nicknameNormalizedSnapshot: nickname,
              ...toCompleteLifestyleColumnData(DEFAULT_LIFESTYLE),
              intro: `${nickname} 소개`,
              collegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
              grade: '3',
              mbti: 'INTJ',
              birthYear: 2000,
            },
          },
        },
      });
      return participantId;
    }

    // A member viewer (member-a), another member (member-b) and a synthetic account, all verified and registered
    // in the same building. Every read below returns member-b and never the synthetic account; the control turns the
    // synthetic account into a member account and sees it come back.
    async function seedPopulation() {
      for (const [userId, nickname] of [
        ['member-a', '회원가'],
        ['member-b', '회원나'],
      ] as const) {
        await fixture.seedVerifiedUser({ userId, email: `${userId}@kangwon.ac.kr`, nickname });
      }
      const { userId: syntheticId } = await createSynthetic();
      // Email verification is not what leaves the synthetic account out, so it gets one like the members.
      await fixture.prisma.userAccount.update({
        where: { id: syntheticId },
        data: { emailVerifiedAt: await fixture.prisma.getDatabaseNow() },
      });
      const viewerParticipantId = await seedRegisteredParticipant('member-a', '회원가');
      const memberParticipantId = await seedRegisteredParticipant('member-b', '회원나');
      const syntheticParticipantId = await seedRegisteredParticipant(syntheticId, '운영자점검1');
      return { syntheticId, viewerParticipantId, memberParticipantId, syntheticParticipantId };
    }

    async function memberReads(population: Awaited<ReturnType<typeof seedPopulation>>) {
      const prisma = fixture.prisma;
      const registrationComplete = await prisma.seasonParticipant.findMany({
        where: buildRegistrationCompleteParticipantWhere({
          seasonId: 'season-integration',
          registrationSnapshotParticipantIds: [
            population.viewerParticipantId,
            population.memberParticipantId,
            population.syntheticParticipantId,
          ],
        }),
        select: { userId: true },
        orderBy: { userId: 'asc' },
      });
      const candidates = await prisma.seasonParticipant.findMany({
        where: buildRoommateSearchCandidateWhere({
          viewerContext: {
            viewer: { id: 'member-a', gender: 'M', campus: 'CHUNCHEON' },
            viewerParticipant: { id: population.viewerParticipantId },
            viewerSelection: { dormitoryId: 'dasan' },
            currentSeasonId: 'season-integration',
          } as never,
          scope: 'SAME_BUILDING_ONLY',
        }),
        select: { userId: true },
        orderBy: { userId: 'asc' },
      });
      return {
        verifiedOnCampus: (await listVerifiedMembersOnCampus(prisma, 'CHUNCHEON')).map(
          (member) => member.id,
        ),
        registrationComplete: registrationComplete.map((row) => row.userId),
        candidates: candidates.map((row) => row.userId),
        counterpart: (await findActiveMemberContext(prisma, population.syntheticId))?.id ?? null,
      };
    }

    it('회원 목록 둘·집계와 후보 where 조각·다른 회원 단건 읽기는 합성 계정을 빼고 회원 종류면 넣는다', async () => {
      const population = await seedPopulation();
      const { syntheticId } = population;

      expect(await memberReads(population)).toEqual({
        verifiedOnCampus: ['member-a', 'member-b'],
        registrationComplete: ['member-a', 'member-b'],
        candidates: ['member-b'],
        counterpart: null,
      });
      // The account's own context still reads (the guard and its allowed routes need it).
      await expect(findMemberContext(fixture.prisma, syntheticId)).resolves.toMatchObject({
        id: syntheticId,
        kind: 'SYNTHETIC_OWNER_CHECK',
      });

      // Control: the same rows as a member account come back in every read.
      await fixture.prisma.userAccount.update({
        where: { id: syntheticId },
        data: { kind: 'MEMBER' },
      });
      const included = await memberReads(population);
      const sorted = (ids: string[]) => [...ids].sort();
      expect(included).toEqual({
        verifiedOnCampus: sorted(['member-a', 'member-b', syntheticId]),
        registrationComplete: sorted(['member-a', 'member-b', syntheticId]),
        candidates: sorted(['member-b', syntheticId]),
        counterpart: syntheticId,
      });
    });
  });
});
