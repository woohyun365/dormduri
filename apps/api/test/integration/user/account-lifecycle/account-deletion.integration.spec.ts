import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { useAccountLifecycleIntegrationFixture } from '#api-test/integration/_support/account-lifecycle.fixture.js';

describe('account deletion integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('account_delete');

  it('current season registered participant는 계정 삭제 요청 대신 시즌 참여 철회 또는 시즌 종료 후 재시도를 안내받는다', async () => {
    await fixture.seedVerifiedUser({
      userId: 'user-a',
      email: 'user-a@kangwon.ac.kr',
      nickname: '유저가',
      withParticipant: true,
    });
    const accessToken = await fixture.issueAccessToken('user-a', 'user-a@kangwon.ac.kr');

    const response = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(409);

    const body = response.body as { code: string; seasonState: string };
    expect(body.code).toBe('ACCOUNT_DELETION_BLOCKED_BY_SEASON_PARTICIPATION');
    expect(body.seasonState).toBe('SEASON_MATCHING');
  });

  it('탈퇴 수락은 모든 기기 session을 끊고 그 뒤 같은 비밀번호 로그인은 실패한다', async () => {
    const email = 'multi-device@kangwon.ac.kr';
    await fixture.seedVerifiedUser({
      userId: 'user-multi-device',
      email,
      nickname: '여러기기유저',
    });
    const login = () =>
      request(fixture.httpServer)
        .post('/auth/login')
        .send({ email, password: 'Pass1234', rememberMe: false })
        .expect(200);
    const devices: string[] = [];
    for (let device = 0; device < 2; device += 1) {
      const body = (await login()).body as { success: boolean; accessToken: string };
      expect(body.success).toBe(true);
      devices.push(body.accessToken);
    }

    await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${devices[0]}`)
      .send({ password: 'Pass1234' })
      .expect(201);

    for (const accessToken of devices) {
      const session = await request(fixture.httpServer)
        .get('/auth/session')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
      expect((session.body as { authenticated: boolean }).authenticated).toBe(false);
      await request(fixture.httpServer)
        .get('/api/users/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(401);
    }
    expect(
      await fixture.prisma.authSession.count({
        where: { userId: 'user-multi-device', revokedAt: null },
      }),
    ).toBe(0);
    expect(
      await fixture.prisma.userPasswordCredential.count({ where: { userId: 'user-multi-device' } }),
    ).toBe(0);
    const afterDeletion = (await login()).body as { success: boolean; code: string };
    expect(afterDeletion).toMatchObject({ success: false, code: 'AUTH_INVALID_CREDENTIALS' });
    const events = await fixture.prisma.accountChangeEvent.findMany({
      where: { userId: 'user-multi-device' },
      select: { type: true, actorType: true, actorUserId: true },
    });
    expect(events).toEqual([
      { type: 'DELETION_REQUESTED', actorType: 'USER', actorUserId: 'user-multi-device' },
    ]);
  });

  it('탈퇴 수락은 그 회원의 기본 정보 행과 닫은 안내 행을 지우고 다른 회원 행은 둔다', async () => {
    await fixture.adminPrisma.globalNotice.create({
      data: { id: 'notice-1', title: '제목', summary: '요약', body: '본문' },
    });
    for (const userId of ['user-leaving', 'user-staying']) {
      await fixture.seedVerifiedUser({
        userId,
        email: `${userId}@kangwon.ac.kr`,
        nickname: userId === 'user-leaving' ? '떠나는유저' : '남는유저',
      });
      await fixture.adminPrisma.userDismissedNotice.create({
        data: { userId, noticeKey: 'integration-notice' },
      });
      await fixture.adminPrisma.noticeDismissal.create({
        data: { userId, noticeId: 'notice-1' },
      });
    }
    const accessToken = await fixture.issueAccessToken(
      'user-leaving',
      'user-leaving@kangwon.ac.kr',
    );

    await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);

    const remaining = async (userId: string) => ({
      basics: await fixture.adminPrisma.userProfileBasics.count({ where: { userId } }),
      dismissedNotices: await fixture.adminPrisma.userDismissedNotice.count({ where: { userId } }),
      closedNotices: await fixture.adminPrisma.noticeDismissal.count({ where: { userId } }),
    });
    await expect(remaining('user-leaving')).resolves.toEqual({
      basics: 0,
      dismissedNotices: 0,
      closedNotices: 0,
    });
    await expect(remaining('user-staying')).resolves.toEqual({
      basics: 1,
      dismissedNotices: 1,
      closedNotices: 1,
    });
  });

  it('탈퇴 수락은 그 회원의 닉네임 검토 기록을 상태와 관계없이 지우고 다른 회원 기록은 둔다', async () => {
    for (const userId of ['user-leaving', 'user-staying']) {
      await fixture.seedVerifiedUser({
        userId,
        email: `${userId}@kangwon.ac.kr`,
        nickname: userId === 'user-leaving' ? '떠나는유저' : '남는유저',
      });
      await fixture.adminPrisma.nicknameReviewItem.createMany({
        data: [
          { userId, detectedAt: new Date('2026-12-01T00:00:00.000Z') },
          {
            userId,
            status: 'DISMISSED',
            detectedAt: new Date('2026-11-01T00:00:00.000Z'),
            closedAt: new Date('2026-11-02T00:00:00.000Z'),
            operatorAuditEventId: `audit-${userId}`,
            dismissedIdentityUpdatedAt: new Date('2026-10-01T00:00:00.000Z'),
            dismissedTermIds: ['term-1'],
          },
        ],
      });
    }
    const accessToken = await fixture.issueAccessToken(
      'user-leaving',
      'user-leaving@kangwon.ac.kr',
    );

    await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);

    await expect(
      fixture.adminPrisma.nicknameReviewItem.groupBy({ by: ['userId'], _count: { _all: true } }),
    ).resolves.toEqual([{ userId: 'user-staying', _count: { _all: 2 } }]);
  });

  it('계정 삭제 요청은 현재 비밀번호가 틀리면 계정을 비식별화하지 않는다', async () => {
    await fixture.seedVerifiedUser({
      userId: 'user-password-mismatch',
      email: 'password-mismatch@kangwon.ac.kr',
      nickname: '비밀번호검증유저',
    });
    const accessToken = await fixture.issueAccessToken(
      'user-password-mismatch',
      'password-mismatch@kangwon.ac.kr',
    );

    const response = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Wrong1234' })
      .expect(400);

    expect((response.body as { code: string }).code).toBe('ACCOUNT_DELETION_PASSWORD_MISMATCH');
    const user = await fixture.prisma.userAccount.findUniqueOrThrow({
      where: { id: 'user-password-mismatch' },
    });
    expect(user.deletedAt).toBeNull();
  });

  it('등록 전 season profile draft는 계정 삭제 수락 시 current profile 식별/생활패턴 필드를 비식별화한다', async () => {
    await fixture.seedVerifiedUser({
      userId: 'user-draft-profile',
      email: 'draft-profile@kangwon.ac.kr',
      nickname: '드래프트유저',
    });
    await fixture.prisma.seasonParticipant.create({
      data: {
        id: 'user-draft-profile-participant',
        seasonId: 'season-integration',
        userId: 'user-draft-profile',
        participationIntent: 'UNDECIDED',
        dormitorySelectionState: 'NOT_SELECTED',
        participantStatus: 'DRAFT',
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
      },
    });
    await fixture.prisma.seasonParticipantProfile.create({
      data: {
        participantId: 'user-draft-profile-participant',
        nicknameSnapshot: '드래프트유저',
        nicknameNormalizedSnapshot: '드래프트유저',
        bedtime: 'BETWEEN_22_24',
        wakeTime: 'BETWEEN_07_08',
        smokingBehavior: 'NO',
        relationshipStyle: 'CLOSE',
        intro: '등록 전 소개',
        grade: '2',
        mbti: 'INTJ',
        birthYear: 2000,
      },
    });
    const accessToken = await fixture.issueAccessToken(
      'user-draft-profile',
      'draft-profile@kangwon.ac.kr',
    );

    await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);

    const draftProfile = await fixture.prisma.seasonParticipantProfile.findUniqueOrThrow({
      where: { participantId: 'user-draft-profile-participant' },
    });
    expect(draftProfile.nicknameSnapshot).toBe('탈퇴한 사용자');
    expect(draftProfile.nicknameNormalizedSnapshot.startsWith('deleted-')).toBe(true);
    expect(draftProfile.intro).toBe('');
    expect(draftProfile.bedtime).toBeNull();
    expect(draftProfile.wakeTime).toBeNull();
    expect(draftProfile.smokingBehavior).toBeNull();
    expect(draftProfile.relationshipStyle).toBeNull();
    expect(draftProfile.collegeCode).toBeNull();
    expect(draftProfile.grade).toBeNull();
    expect(draftProfile.mbti).toBeNull();
    expect(draftProfile.birthYear).toBeNull();

    const seasonHistoryCount = await fixture.prisma.seasonParticipantProfileHistory.count({
      where: { participantId: 'user-draft-profile-participant' },
    });
    expect(seasonHistoryCount).toBe(0);
  });

  it('숨긴 소개를 가진 회원이 탈퇴하면 소개와 함께 숨긴 시각도 지운다', async () => {
    const userId = 'user-hidden-intro';
    const email = 'hidden-intro@kangwon.ac.kr';
    await fixture.seedVerifiedUser({ userId, email, nickname: '숨긴소개' });
    await fixture.prisma.seasonParticipant.create({
      data: {
        id: `${userId}-participant`,
        seasonId: 'season-integration',
        userId,
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
        profile: {
          create: {
            nicknameSnapshot: '숨긴소개',
            nicknameNormalizedSnapshot: '숨긴소개',
            intro: '숨긴 소개 원문',
            introHiddenAt: await fixture.prisma.getDatabaseNow(),
          },
        },
      },
    });

    await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${await fixture.issueAccessToken(userId, email)}`)
      .send({ password: 'Pass1234' })
      .expect(201);

    await expect(
      fixture.prisma.seasonParticipantProfile.findUniqueOrThrow({
        where: { participantId: `${userId}-participant` },
      }),
    ).resolves.toMatchObject({ intro: '', introHiddenAt: null });
  });
});
