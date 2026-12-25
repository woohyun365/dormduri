import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { RoommateSearchService } from '#matching/roommate-search/application/roommate-search.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { authContext } from '#api-test/integration/_support/fixtures/auth-context.fixture.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';

// A withdrawn member has no profile basics row: the account deletion transaction removes it. The four reads that show
// a withdrawn counterpart answer the same with or without that row, so each case reads once with the row, removes
// it, and reads again.
describe('Withdrawn counterpart reads integration', () => {
  let prisma: PrismaService;
  let authSessionService: AuthSessionService;
  let roommateSearchService: RoommateSearchService;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('withdrawn_counterpart_reads');
    cleanupDb = sandbox.cleanup;

    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    prisma = prismaService;
    authSessionService = app.get(AuthSessionService);
    roommateSearchService = app.get(RoommateSearchService);
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    if (closeApp) {
      await closeApp();
    }
    if (cleanupDb) {
      await cleanupDb();
    }
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await seedBaseSeasonFixtures(prisma);
    await seedRegisteredAssignedParticipant(prisma, {
      userId: 'viewer-user',
      participantId: 'viewer-participant',
      email: 'viewer@kangwon.ac.kr',
      nickname: '뷰어',
    });
    await seedRegisteredAssignedParticipant(prisma, {
      userId: 'target-user',
      participantId: 'target-participant',
      email: 'target@kangwon.ac.kr',
      nickname: '타겟',
    });
  });

  async function authHeader() {
    const issued = await authSessionService.issueAuthResult(
      'viewer-user',
      'viewer@kangwon.ac.kr',
      false,
    );
    return `Bearer ${issued.accessToken}`;
  }

  async function withdrawTarget() {
    await prisma.userAccount.update({
      where: { id: 'target-user' },
      data: { deletedAt: await prisma.getDatabaseNow() },
    });
  }

  interface ReadResult {
    status: number;
    body: unknown;
  }

  async function readWithAndWithoutTargetBasics(read: () => Promise<ReadResult>) {
    const withBasics = await read();
    await prisma.userProfileBasics.delete({ where: { userId: 'target-user' } });
    await expect(
      prisma.userProfileBasics.count({ where: { userId: 'target-user' } }),
    ).resolves.toBe(0);
    const withoutBasics = await read();
    return { withBasics, withoutBasics };
  }

  function errorCode(result: ReadResult) {
    return { status: result.status, code: (result.body as { code?: unknown }).code };
  }

  it('지난 매칭 상세는 기본 정보 행이 없는 탈퇴한 상대도 같은 비식별 결과로 돌려준다', async () => {
    const entry = await prisma.seasonMatchHistoryEntry.create({
      data: {
        seasonId: 'season-integration',
        viewerParticipantId: 'viewer-participant',
        counterpartParticipantId: 'target-participant',
        pairKey: 'target-participant:viewer-participant',
        entryType: 'MATCH',
        entryResult: 'MATCHED_SUCCESS',
        viewerRequested: true,
        counterpartNicknameSnapshot: '타겟',
        finalizedAt: await prisma.getDatabaseNow(),
      },
      select: { id: true },
    });
    await withdrawTarget();
    const authorization = await authHeader();

    const { withBasics, withoutBasics } = await readWithAndWithoutTargetBasics(async () => {
      const response = await request(httpServer)
        .get(`/api/matches/history/entries/${entry.id}/counterpart-profile`)
        .set('Authorization', authorization);
      return { status: response.status, body: response.body as unknown };
    });

    expect(withBasics.status).toBe(200);
    expect(withBasics.body).toMatchObject({
      detailState: 'TOMBSTONE',
      tombstone: {
        reason: 'TARGET_NO_LONGER_DISCOVERABLE',
        displayName: '탈퇴한 사용자',
      },
    });
    expect(withoutBasics).toEqual(withBasics);
  });

  it('공개 프로필 상세는 기본 정보 행이 없는 탈퇴한 상대도 같은 비식별 결과로 돌려준다', async () => {
    const search = await roommateSearchService.search(authContext('viewer-user'), {
      scope: 'SAME_BUILDING_ONLY',
      limit: 10,
    });
    const detailEntryToken = search.items.find(
      (item) => item.profileSummary.nickname === '타겟',
    )?.detailEntryToken;
    expect(detailEntryToken).toEqual(expect.any(String));
    await withdrawTarget();
    const authorization = await authHeader();

    const { withBasics, withoutBasics } = await readWithAndWithoutTargetBasics(async () => {
      const response = await request(httpServer)
        .get('/api/profiles/target-user')
        .query({ detailEntryToken })
        .set('Authorization', authorization);
      return { status: response.status, body: response.body as unknown };
    });

    expect(withBasics.status).toBe(200);
    expect(withBasics.body).toMatchObject({
      detailState: 'TOMBSTONE',
      tombstone: { displayName: '탈퇴한 사용자' },
    });
    expect(withoutBasics).toEqual(withBasics);
  });

  it('차단은 기본 정보 행이 없는 탈퇴한 상대도 같은 거부로 닫는다', async () => {
    await withdrawTarget();
    const authorization = await authHeader();

    const { withBasics, withoutBasics } = await readWithAndWithoutTargetBasics(async () => {
      const response = await request(httpServer)
        .post('/api/blocks/target-user')
        .set('Authorization', authorization)
        .send({});
      return { status: response.status, body: response.body as unknown };
    });

    expect(errorCode(withBasics)).toEqual({ status: 404, code: 'TARGET_NOT_BLOCKABLE' });
    expect(errorCode(withoutBasics)).toEqual(errorCode(withBasics));
    await expect(prisma.userBlock.count()).resolves.toBe(0);
  });

  it('북마크는 기본 정보 행이 없는 탈퇴한 상대도 같은 거부로 닫는다', async () => {
    await withdrawTarget();
    const authorization = await authHeader();

    const { withBasics, withoutBasics } = await readWithAndWithoutTargetBasics(async () => {
      const response = await request(httpServer)
        .post('/api/bookmarks/target-user')
        .set('Authorization', authorization);
      return { status: response.status, body: response.body as unknown };
    });

    expect(errorCode(withBasics)).toEqual({ status: 404, code: 'TARGET_NOT_BOOKMARKABLE' });
    expect(errorCode(withoutBasics)).toEqual(errorCode(withBasics));
    await expect(prisma.userBookmark.count()).resolves.toBe(0);
  });
});
