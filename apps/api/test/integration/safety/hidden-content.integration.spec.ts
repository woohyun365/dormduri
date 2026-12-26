import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import { enforcementNoticeDetailResponseSchema } from '@repo/safety-contract';
import {
  previousSeasonProfileResponseSchema,
  seasonProfileDraftResponseSchema,
} from '@repo/shared/season/participation';
import { roommateSearchResponseSchema } from '@repo/shared/roommate-search/contract';
import request from 'supertest';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { seedActiveMatchFixture } from '#api-test/integration/_support/fixtures/matches.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';

const SEASON_ID = 'season-integration';
const PAST_SEASON_ID = 'season-integration-past';
const HIDDEN_AT = new Date(Date.UTC(2026, 11, 20, 1));
const INTRO = '글쓴이 시즌 소개';
const PAST_INTRO = '글쓴이 지난 시즌 소개';
const NOTE = '글쓴이가 보낸 메시지';
const HIDDEN_INTRO_TEXT = '운영 정책에 따라 가린 소개입니다.';
const HIDDEN_MATCH_REQUEST_NOTE_TEXT = '운영 정책에 따라 가린 메시지입니다.';

const INTRO_MEASURE = {
  hiddenAt: HIDDEN_AT.toISOString(),
  enforcementNoticeId: 'content-measure.intro-measure',
};
const NOTE_MEASURE = {
  hiddenAt: HIDDEN_AT.toISOString(),
  enforcementNoticeId: 'content-measure.note-measure',
};

describe('hidden content integration', () => {
  let prisma: PrismaService;
  // The API role only reads the ledger, so the cases write it on the admin connection.
  let adminPrisma: PrismaClient;
  let authSessionService: AuthSessionService;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('ss_hidden');
    cleanupDb = sandbox.cleanup;
    adminPrisma = createIntegrationAdminPrisma(sandbox);
    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    prisma = prismaService;
    authSessionService = app.get(AuthSessionService);
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    await closeApp?.();
    await adminPrisma.$disconnect();
    await cleanupDb?.();
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await seedBaseSeasonFixtures(prisma);
    for (const [name, nickname] of [
      ['reader', '읽는이'],
      ['author', '글쓴이'],
    ] as const) {
      await seedRegisteredAssignedParticipant(prisma, {
        userId: `${name}-user`,
        participantId: `${name}-participant`,
        email: `${name}@kangwon.ac.kr`,
        nickname,
      });
    }
  });

  async function get(path: string, name: 'reader' | 'author') {
    const { accessToken } = await authSessionService.issueAuthResult(
      `${name}-user`,
      `${name}@kangwon.ac.kr`,
      false,
    );
    const response = await request(httpServer)
      .get(path)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(response.status, path).toBe(200);
    return response.body as unknown;
  }

  /** Hides the intro of a participation on its profile and on every copy, as the measure that hides it does. */
  async function hideIntro(participantId: string, measureId = 'intro-measure') {
    const { seasonId } = await prisma.seasonParticipant.findUniqueOrThrow({
      where: { id: participantId },
    });
    await prisma.seasonParticipantProfile.updateMany({
      where: { participantId },
      data: { introHiddenAt: HIDDEN_AT },
    });
    await prisma.seasonParticipantProfileHistory.updateMany({
      where: { participantId },
      data: { introHiddenAt: HIDDEN_AT },
    });
    await seedMeasure(measureId, 'SEASON_PROFILE_INTRO', participantId, seasonId);
  }

  async function seedMeasure(
    id: string,
    targetType: 'SEASON_PROFILE_INTRO' | 'MATCH_REQUEST_NOTE',
    targetId: string,
    seasonId = SEASON_ID,
  ) {
    await adminPrisma.contentMeasure.create({
      data: {
        id,
        targetUserId: 'author-user',
        targetType,
        targetId,
        seasonId,
        reason: 'OTHER',
        hiddenAt: HIDDEN_AT,
        deletionDueAt: new Date(HIDDEN_AT.getTime() + 30 * 86_400_000),
        operatorAuditEventId: 'internal-audit',
      },
    });
  }

  async function seedNoteFromAuthor(noteHiddenAt: Date | null) {
    const now = await prisma.getDatabaseNow();
    await prisma.matchRequest.create({
      data: {
        id: 'request-1',
        seasonId: SEASON_ID,
        pairKey: 'author-participant:reader-participant',
        pairMinParticipantId: 'author-participant',
        pairMaxParticipantId: 'reader-participant',
        requesterParticipantId: 'author-participant',
        receiverParticipantId: 'reader-participant',
        status: 'PENDING',
        note: NOTE,
        noteHiddenAt,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 86_400_000),
      },
    });
  }

  async function seedMatchHistoryEntry() {
    const now = await prisma.getDatabaseNow();
    await prisma.seasonMatchHistoryEntry.create({
      data: {
        id: 'entry-1',
        seasonId: SEASON_ID,
        viewerParticipantId: 'reader-participant',
        counterpartParticipantId: 'author-participant',
        pairKey: 'author-participant:reader-participant',
        entryType: 'MATCH',
        entryResult: 'MATCHED_SUCCESS',
        viewerRequested: true,
        counterpartNicknameSnapshot: '글쓴이',
        matchedAt: now,
        finalizedAt: now,
      },
    });
  }

  async function seedBookmark() {
    await prisma.userBookmark.create({
      data: {
        viewerUserId: 'reader-user',
        seasonId: SEASON_ID,
        targetUserId: 'author-user',
        targetParticipantId: 'author-participant',
        bookmarkedAt: await prisma.getDatabaseNow(),
      },
    });
  }

  /** The profile page opens with the token that the search result carries. */
  async function profilePath() {
    const { items } = roommateSearchResponseSchema.parse(
      await get('/api/roommate-search', 'reader'),
    );
    const token = items.find(
      ({ profileSummary }) => profileSummary.nickname === '글쓴이',
    )?.detailEntryToken;
    return `/api/profiles/author-user?detailEntryToken=${encodeURIComponent(token ?? '')}`;
  }

  const readings: Array<{
    name: string;
    path: string | (() => Promise<string>);
    seed: () => Promise<void>;
  }> = [
    { name: '공개 프로필', path: profilePath, seed: async () => {} },
    { name: '룸메 찾기', path: '/api/roommate-search', seed: async () => {} },
    { name: '북마크 목록', path: '/api/bookmarks', seed: seedBookmark },
    {
      name: '진행 중 매칭',
      path: '/api/matches/active',
      seed: () =>
        seedActiveMatchFixture(prisma, {
          activeMatchId: 'match-1',
          participantAId: 'author-participant',
          participantBId: 'reader-participant',
        }),
    },
    {
      name: '받은 매칭 요청',
      path: '/api/matches/overview',
      seed: () => seedNoteFromAuthor(null),
    },
    {
      name: '매칭 이력의 상대 프로필',
      path: '/api/matches/history/entries/entry-1/counterpart-profile',
      seed: seedMatchHistoryEntry,
    },
  ];

  it.each(readings)(
    '다른 회원은 $name 응답에서 숨긴 소개 대신 대체 문구를 받는다',
    async (reading) => {
      await reading.seed();
      const path = typeof reading.path === 'string' ? reading.path : await reading.path();
      const before = JSON.stringify(await get(path, 'reader'));
      const shows = before.includes(INTRO);

      await hideIntro('author-participant');
      const after = JSON.stringify(await get(path, 'reader'));
      expect(after).not.toContain(INTRO);
      expect(after).not.toMatch(/introMeasure|introHiddenAt|content-measure/u);
      // The replacement stands exactly where the original stood.
      expect(shows).toBe(true);
      expect(after.split(HIDDEN_INTRO_TEXT)).toHaveLength(before.split(INTRO).length);
    },
  );

  it('작성자는 시즌 프로필에서 원문과 임시조치 안내를 함께 받고 안내의 id로 그 조치를 연다', async () => {
    const read = async () =>
      seasonProfileDraftResponseSchema.parse(await get('/api/seasons/current/profile', 'author'));
    const before = await read();
    expect(before.intro).toBe(INTRO);
    expect(before).not.toHaveProperty('introMeasure');

    await hideIntro('author-participant');
    const after = await read();
    expect(after).toEqual({ ...before, introMeasure: INTRO_MEASURE });

    const { notice } = enforcementNoticeDetailResponseSchema.parse(
      await get(`/api/enforcements/${INTRO_MEASURE.enforcementNoticeId}`, 'author'),
    );
    expect(notice.id).toBe(INTRO_MEASURE.enforcementNoticeId);
  });

  it('등록 전 작성자가 숨긴 소개를 고쳐도 숨김은 풀리지 않고 안내가 남는다', async () => {
    await prisma.seasonParticipant.update({
      where: { id: 'author-participant' },
      data: {
        participationIntent: 'UNDECIDED',
        participantStatus: 'DRAFT',
        registeredAt: null,
        activatedAt: null,
      },
    });
    await hideIntro('author-participant');
    const { lifestyle, additional } = seasonProfileDraftResponseSchema.parse(
      await get('/api/seasons/current/profile', 'author'),
    );

    const { accessToken } = await authSessionService.issueAuthResult(
      'author-user',
      'author@kangwon.ac.kr',
      false,
    );
    const response = await request(httpServer)
      .put('/api/seasons/current/profile')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        lifestyle,
        intro: '고친 소개',
        additional: { grade: additional.grade, mbti: additional.mbti },
      });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(seasonProfileDraftResponseSchema.parse(response.body)).toMatchObject({
      intro: '고친 소개',
      introMeasure: INTRO_MEASURE,
    });
    await expect(
      prisma.seasonParticipantProfile.findUniqueOrThrow({
        where: { participantId: 'author-participant' },
      }),
    ).resolves.toMatchObject({ introHiddenAt: HIDDEN_AT });
  });

  it('작성자는 지난 시즌 프로필에서도 원문과 그 시즌 임시조치의 안내를 받는다', async () => {
    const season = await prisma.season.findUniqueOrThrow({ where: { id: SEASON_ID } });
    const year = 365 * 86_400_000;
    await prisma.season.create({
      data: {
        ...season,
        id: PAST_SEASON_ID,
        name: '지난 시즌',
        academicYear: season.academicYear - 1,
        preparationStartDate: new Date(season.preparationStartDate.getTime() - year),
        matchingStartDate: new Date(season.matchingStartDate.getTime() - year),
        seasonEndDate: new Date(season.seasonEndDate.getTime() - year),
      },
    });
    const participant = await prisma.seasonParticipant.findUniqueOrThrow({
      where: { id: 'author-participant' },
    });
    await prisma.seasonParticipant.create({
      data: { ...participant, id: 'author-past', seasonId: PAST_SEASON_ID },
    });
    const history = await prisma.seasonParticipantProfileHistory.findFirstOrThrow({
      where: { participantId: 'author-participant' },
    });
    await prisma.seasonParticipantProfileHistory.create({
      data: {
        ...history,
        id: 'author-past-history',
        participantId: 'author-past',
        seasonId: PAST_SEASON_ID,
        intro: PAST_INTRO,
      },
    });

    const read = async () =>
      previousSeasonProfileResponseSchema.parse(
        await get('/api/seasons/previous/profile', 'author'),
      );
    expect(JSON.stringify(await read())).not.toContain('introMeasure');

    // A measure on this season's intro says nothing about the past one.
    await hideIntro('author-participant', 'this-season');
    expect(JSON.stringify(await read())).not.toContain('introMeasure');

    await hideIntro('author-past');
    expect(await read()).toMatchObject({
      detailState: 'FULL',
      seasonId: PAST_SEASON_ID,
      intro: PAST_INTRO,
      introMeasure: INTRO_MEASURE,
    });
  });

  it('받은 사람은 숨긴 메시지 대신 대체 문구만, 보낸 사람은 원문과 안내를 받는다', async () => {
    await seedNoteFromAuthor(HIDDEN_AT);
    await seedMeasure('note-measure', 'MATCH_REQUEST_NOTE', 'request-1');

    for (const path of ['/api/matches/overview', '/api/matches/requests']) {
      const received = JSON.stringify(await get(path, 'reader'));
      expect(received, path).toContain(HIDDEN_MATCH_REQUEST_NOTE_TEXT);
      expect(received, path).not.toContain(NOTE);
      expect(received, path).not.toMatch(/noteMeasure|noteHiddenAt|content-measure/u);

      const sent = JSON.stringify(await get(path, 'author'));
      expect(sent, path).toContain(NOTE);
      expect(sent, path).toContain(`"noteMeasure":${JSON.stringify(NOTE_MEASURE)}`);
      expect(sent, path).not.toContain(HIDDEN_MATCH_REQUEST_NOTE_TEXT);
    }
  });

  it('숨기지 않은 메시지는 두 회원 모두 안내 없이 원문을 받는다', async () => {
    await seedNoteFromAuthor(null);
    for (const name of ['reader', 'author'] as const) {
      const body = JSON.stringify(await get('/api/matches/overview', name));
      expect(body, name).toContain(NOTE);
      expect(body, name).not.toContain('noteMeasure');
    }
  });
});
