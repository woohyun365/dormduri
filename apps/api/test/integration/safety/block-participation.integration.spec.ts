import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  blockListResponseSchema,
  createBlockResponseSchema,
} from '@repo/shared/social-safety/block';
import type { Prisma } from '@repo/database/client';
import request from 'supertest';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';

// Which season participations a block counts: who may block, who can be blocked, and whose nickname the block list shows.
describe('Block participation integration', () => {
  let prisma: PrismaService;
  let authSessionService: AuthSessionService;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('block_participation');
    cleanupDb = sandbox.cleanup;
    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    prisma = prismaService;
    authSessionService = app.get(AuthSessionService);
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    await closeApp?.();
    await cleanupDb?.();
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await seedBaseSeasonFixtures(prisma);
    for (const [name, nickname] of [
      ['viewer', '뷰어'],
      ['target', '타겟'],
    ] as const) {
      await seedRegisteredAssignedParticipant(prisma, {
        userId: `${name}-user`,
        participantId: `${name}-participant`,
        email: `${name}@kangwon.ac.kr`,
        nickname,
      });
    }
  });

  async function authorization() {
    const issued = await authSessionService.issueAuthResult(
      'viewer-user',
      'viewer@kangwon.ac.kr',
      false,
    );
    return `Bearer ${issued.accessToken}`;
  }

  async function block() {
    return request(httpServer)
      .post('/api/blocks/target-user')
      .set('Authorization', await authorization())
      .send({ note: null });
  }

  async function listedTarget() {
    const response = await request(httpServer)
      .get('/api/blocks')
      .set('Authorization', await authorization())
      .expect(200);
    const [item] = blockListResponseSchema.parse(response.body).items;
    return { visibility: item?.visibility, displayName: item?.displayName };
  }

  // Answers of a refused block carry no hint of which rule refused it.
  const expectNotBlockable = async () => {
    const refused = await block();
    expect(refused.status).toBe(404);
    expect(refused.body).toMatchObject({ code: 'TARGET_NOT_BLOCKABLE' });
  };

  const at = new Date('2026-06-08T00:00:00.000Z');
  const absent: Array<[string, Prisma.SeasonParticipantUncheckedUpdateInput]> = [
    ['운영자가 숨긴', { hiddenByAdminAt: at }],
    ['비활성화된', { deactivatedAt: at }],
    ['시즌을 떠난', { participantStatus: 'WITHDRAWN', withdrawnAt: at }],
    ['시즌이 끝난', { participantStatus: 'EXPIRED', expiredAt: at }],
  ];

  it.each(absent)(
    '%s 상대는 차단할 수 없고, 앞서 차단한 목록에서는 이름을 숨긴다',
    async (_, data) => {
      expect(createBlockResponseSchema.parse((await block()).body).created).toBe(true);
      await expect(listedTarget()).resolves.toEqual({ visibility: 'VISIBLE', displayName: '타겟' });

      await prisma.seasonParticipant.update({ where: { id: 'target-participant' }, data });

      await expect(listedTarget()).resolves.toEqual({
        visibility: 'NO_LONGER_VISIBLE',
        displayName: null,
      });
      await expectNotBlockable();
    },
  );

  it.each(absent)('%s 회원은 상대를 차단할 수 없다', async (_, data) => {
    await prisma.seasonParticipant.update({ where: { id: 'viewer-participant' }, data });

    await expectNotBlockable();
    await expect(prisma.userBlock.count()).resolves.toBe(0);
  });

  it('성별이 다른 상대와 시즌 참여가 없는 상대는 차단할 수 없다', async () => {
    const { genderSnapshot } = await prisma.seasonParticipant.findUniqueOrThrow({
      where: { id: 'target-participant' },
    });
    await prisma.seasonParticipant.update({
      where: { id: 'target-participant' },
      data: { genderSnapshot: genderSnapshot === 'M' ? 'F' : 'M' },
    });
    await expectNotBlockable();

    await prisma.seasonParticipantProfile.deleteMany({
      where: { participantId: 'target-participant' },
    });
    await prisma.seasonParticipant.delete({ where: { id: 'target-participant' } });
    await expectNotBlockable();
    await expect(prisma.userBlock.count()).resolves.toBe(0);
  });

  it('캠퍼스가 시즌을 운영하지 않으면 차단할 수 없고, 목록은 시즌 날짜만 보고 이름을 보인다', async () => {
    expect((await block()).status).toBe(201);
    await prisma.campusMaster.updateMany({ data: { isOperated: false } });

    await expectNotBlockable();
    await expect(listedTarget()).resolves.toEqual({ visibility: 'VISIBLE', displayName: '타겟' });
  });
});
