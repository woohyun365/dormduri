import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Prisma, PrismaClient } from '@repo/database/client';
import {
  enforcementNoticeDetailResponseSchema,
  enforcementNoticeListResponseSchema,
  safetyRecordSummarySchema,
  safetyRecordYearsSchema,
} from '@repo/safety-contract';
import request from 'supertest';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';

const SEASON_ID = 'season-integration';
const at = (hour: number) => new Date(Date.UTC(2026, 11, 20, hour));
const FAR_FUTURE = new Date(Date.UTC(2100, 0, 1));
const INTERNAL_TEXT = '운영자만 보는 사유';

describe('enforcement ledger integration', () => {
  let prisma: PrismaService;
  // The API role only reads the ledgers, so the cases write them on the admin connection.
  let adminPrisma: PrismaClient;
  let authSessionService: AuthSessionService;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('ss_enforcement');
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
    for (const name of ['viewer', 'other']) {
      await seedRegisteredAssignedParticipant(prisma, {
        userId: `${name}-user`,
        participantId: `${name}-participant`,
        email: `${name}@kangwon.ac.kr`,
        nickname: name === 'viewer' ? '뷰어' : '다른이',
      });
    }
  });

  async function authorization(name: string) {
    const { accessToken } = await authSessionService.issueAuthResult(
      `${name}-user`,
      `${name}@kangwon.ac.kr`,
      false,
    );
    return `Bearer ${accessToken}`;
  }

  async function get(path: string, name = 'viewer') {
    return request(httpServer)
      .get(path)
      .set('Authorization', await authorization(name));
  }

  // The operator fields hold a text that no answer to a member may carry.
  function sanction(
    id: string,
    createdAt: Date,
    data: Partial<Prisma.SanctionCreateManyInput> = {},
  ): Prisma.SanctionCreateManyInput {
    return {
      id,
      targetUserId: 'viewer-user',
      kind: 'WARNING',
      severity: 'MINOR',
      reason: 'OTHER',
      reportCaseId: 'internal-report',
      seasonId: SEASON_ID,
      startsAt: createdAt,
      stepOverrideReason: INTERNAL_TEXT,
      operatorAuditEventId: 'internal-audit',
      createdAt,
      ...data,
    };
  }

  function measure(
    id: string,
    createdAt: Date,
    data: Partial<Prisma.ContentMeasureCreateManyInput> = {},
  ): Prisma.ContentMeasureCreateManyInput {
    return {
      id,
      targetUserId: 'viewer-user',
      targetType: 'SEASON_PROFILE_INTRO',
      targetId: `text-of-${id}`,
      seasonId: SEASON_ID,
      reason: 'OTHER',
      reportCaseId: 'internal-report',
      hiddenAt: createdAt,
      deletionDueAt: new Date(createdAt.getTime() + 30 * 86_400_000),
      operatorAuditEventId: 'internal-audit',
      createdAt,
      ...data,
    };
  }

  const listIds = async (query = '') => {
    const response = await get(`/api/enforcements?${query}`);
    expect(response.status).toBe(200);
    const body = enforcementNoticeListResponseSchema.parse(response.body);
    return { ids: body.items.map(({ id }) => id), next: body.pageInfo.nextCursor };
  };

  const detail = async (noticeId: string) => {
    const response = await get(`/api/enforcements/${encodeURIComponent(noticeId)}`);
    expect(response.status).toBe(200);
    return enforcementNoticeDetailResponseSchema.parse(response.body).notice;
  };

  it('조치 하나를 본인에게 보이고 신고·운영자 사유·감사 id는 보이지 않는다', async () => {
    await adminPrisma.sanction.create({
      data: sanction('restriction', at(1), {
        kind: 'CONTENT_RESTRICTION',
        severity: 'MAJOR',
        endsAt: FAR_FUTURE,
        participantId: 'viewer-participant',
      }),
    });
    await adminPrisma.contentMeasure.create({
      data: measure('note', at(2), { targetType: 'MATCH_REQUEST_NOTE' }),
    });

    const restriction = await detail('sanction.restriction');
    expect(restriction).toMatchObject({
      actionType: 'CONTENT_RESTRICTION',
      reasonCategory: 'OTHER',
      status: 'ACTIVE',
      effectiveFrom: at(1).toISOString(),
      effectiveUntil: FAR_FUTURE.toISOString(),
      seasonLabel: expect.any(String) as string,
      scope: 'SEASON_MATCHING',
      policyBasis: 'VIOLATING_CONTENT',
      appeal: null,
    });

    const note = await detail('content-measure.note');
    expect(note).toMatchObject({
      actionType: 'CONTENT_HIDDEN',
      status: 'ACTIVE',
      effectiveFrom: at(2).toISOString(),
      effectiveUntil: null,
      seasonLabel: expect.any(String) as string,
      scope: 'MATCH_REQUEST_NOTE',
      policyBasis: 'REPORTED_CONTENT_UNDER_REVIEW',
    });

    const list = await get('/api/enforcements');
    for (const body of [restriction, note, list.body]) {
      expect(JSON.stringify(body)).not.toMatch(/internal-|운영자만|severity|MAJOR|text-of/u);
    }
  });

  it('남의 조치·없는 조치·형식이 다른 id는 같은 404다', async () => {
    await adminPrisma.sanction.create({
      data: sanction('others', at(1), { targetUserId: 'other-user' }),
    });
    await adminPrisma.contentMeasure.create({
      data: measure('others', at(1), { targetUserId: 'other-user' }),
    });

    const messages = new Set<string>();
    for (const id of [
      'sanction.others',
      'content-measure.others',
      'sanction.missing',
      'content-measure.missing',
      'season-participant:viewer-participant',
      'sanction.',
    ]) {
      const response = await get(`/api/enforcements/${encodeURIComponent(id)}`);
      expect(response.status, id).toBe(404);
      const body = response.body as { code: string; message: string };
      expect(body.code, id).toBe('ENFORCEMENT_NOTICE_NOT_FOUND');
      messages.add(body.message);
    }
    expect(messages.size).toBe(1);
    expect((await get('/api/enforcements/sanction.others', 'other')).status).toBe(200);
  });

  it('철회·끝난 제재와 복원·삭제된 글은 끝난 조치이고 안내와 경고는 진행 중이 아니다', async () => {
    await adminPrisma.sanction.createMany({
      data: [
        sanction('feedback', at(1), { kind: 'FEEDBACK' }),
        sanction('warning', at(2)),
        sanction('ended', at(3), { kind: 'SUSPENSION', endsAt: at(4) }),
        sanction('revoked', at(4), {
          kind: 'PERMANENT_BAN',
          revokedAt: at(5),
          revokeReason: INTERNAL_TEXT,
        }),
        sanction('banned', at(5), { kind: 'PERMANENT_BAN' }),
        sanction('suspended', at(6), { kind: 'SUSPENSION', endsAt: FAR_FUTURE }),
      ],
    });
    await adminPrisma.contentMeasure.createMany({
      data: [
        measure('restored', at(7), { status: 'RESTORED', closedAt: at(8) }),
        measure('deleted', at(8), { status: 'DELETED', closedAt: at(9) }),
        measure('hidden', at(9)),
      ],
    });

    const active = ['content-measure.hidden', 'sanction.suspended', 'sanction.banned'];
    const closed = [
      'content-measure.deleted',
      'content-measure.restored',
      'sanction.revoked',
      'sanction.ended',
      'sanction.warning',
      'sanction.feedback',
    ];
    expect((await listIds('status=ACTIVE')).ids).toEqual(active);
    expect((await listIds('status=ENDED')).ids).toEqual(closed);

    // The answer names the same state that the filter asked the database for.
    const response = await get('/api/enforcements');
    const { items } = enforcementNoticeListResponseSchema.parse(response.body);
    expect(items.filter(({ status }) => status === 'ACTIVE').map(({ id }) => id)).toEqual(active);
    expect(items).toHaveLength(active.length + closed.length);
    expect(items.find(({ id }) => id === 'sanction.revoked')?.effectiveUntil).toBe(
      at(5).toISOString(),
    );
    expect(items.find(({ id }) => id === 'content-measure.restored')?.effectiveUntil).toBe(
      at(8).toISOString(),
    );
  });

  it('철회한 제재의 끝은 원래 끝과 철회 가운데 이른 시각이고 제한이 없는 조치는 끝 시각이 없다', async () => {
    const revoked = { revokedAt: at(5), revokeReason: INTERNAL_TEXT };
    await adminPrisma.sanction.createMany({
      data: [
        sanction('over', at(1), { kind: 'SUSPENSION', endsAt: at(3), ...revoked }),
        sanction('cut-short', at(1), { kind: 'SUSPENSION', endsAt: at(9), ...revoked }),
        sanction('warning', at(1), revoked),
        sanction('feedback', at(1), { kind: 'FEEDBACK', ...revoked }),
      ],
    });

    expect((await detail('sanction.over')).effectiveUntil).toBe(at(3).toISOString());
    expect((await detail('sanction.cut-short')).effectiveUntil).toBe(at(5).toISOString());
    expect((await detail('sanction.warning')).effectiveUntil).toBeNull();
    expect((await detail('sanction.feedback')).effectiveUntil).toBeNull();
  });

  it('운영자가 되돌린 조치에만 어떻게 끝났는지가 있고 그 이유와 감사 번호는 없다', async () => {
    const revoked = {
      revokedAt: at(5),
      revokeReason: INTERNAL_TEXT,
      revokeAuditEventId: 'internal-audit',
    };
    await adminPrisma.sanction.createMany({
      data: [
        sanction('warning', at(1)),
        sanction('over', at(1), { kind: 'SUSPENSION', endsAt: at(3) }),
        sanction('revoked', at(1), revoked),
        sanction('replaced', at(1), { ...revoked, replacedBySanctionId: 'warning' }),
      ],
    });
    await adminPrisma.contentMeasure.createMany({
      data: [
        measure('hidden', at(1)),
        measure('deleted', at(1), { status: 'DELETED', closedAt: at(5) }),
        measure('restored', at(1), {
          status: 'RESTORED',
          closedAt: at(5),
          restoreReason: INTERNAL_TEXT,
          restoreAuditEventId: 'internal-audit',
        }),
      ],
    });

    const response = await get('/api/enforcements');
    const { items } = enforcementNoticeListResponseSchema.parse(response.body);

    expect(
      Object.fromEntries(items.flatMap(({ id, closure }) => (closure ? [[id, closure]] : []))),
    ).toEqual({
      'sanction.revoked': 'REVOKED',
      'sanction.replaced': 'REPLACED',
      'content-measure.restored': 'RESTORED',
    });
    expect((await detail('sanction.replaced')).closure).toBe('REPLACED');
    expect(await detail('sanction.warning')).not.toHaveProperty('closure');
    expect(response.text).not.toContain(INTERNAL_TEXT);
    expect(response.text).not.toContain('internal-audit');
  });

  it('제재와 임시조치를 한 줄로 이어 같은 시각의 행도 쪽 사이에서 빠지거나 겹치지 않는다', async () => {
    await adminPrisma.sanction.createMany({
      data: [
        sanction('a', at(3)),
        sanction('b', at(3)),
        sanction('c', at(1)),
        sanction('others', at(3), { targetUserId: 'other-user' }),
      ],
    });
    await adminPrisma.contentMeasure.createMany({
      data: [measure('a', at(3)), measure('b', at(3)), measure('z', at(4)), measure('y', at(2))],
    });
    const expected = [
      'content-measure.z',
      'sanction.b',
      'sanction.a',
      'content-measure.b',
      'content-measure.a',
      'content-measure.y',
      'sanction.c',
    ];

    expect(await listIds('limit=50')).toEqual({ ids: expected, next: null });
    for (const limit of [1, 2, 3]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page = await listIds(
          `limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        );
        expect(page.ids.length).toBeLessThanOrEqual(limit);
        seen.push(...page.ids);
        cursor = page.next;
      } while (cursor);
      expect(seen, `limit ${limit}`).toEqual(expected);
    }
  });

  it('시즌·시즌 밖·진행 상태 거름은 함께 걸리고 요약의 조치 수는 그 가운데 끝난 행을 센다', async () => {
    await adminPrisma.sanction.createMany({
      data: [
        sanction('season', at(1)),
        sanction('season-active', at(2), { kind: 'SUSPENSION', endsAt: FAR_FUTURE }),
        sanction('no-season', at(3), { seasonId: null }),
        sanction('others', at(4), { targetUserId: 'other-user', seasonId: null }),
      ],
    });
    await adminPrisma.contentMeasure.createMany({
      data: [measure('season', at(5)), measure('gone', at(6), { seasonId: 'season-that-is-gone' })],
    });

    expect((await listIds(`seasonId=${SEASON_ID}`)).ids).toEqual([
      'content-measure.season',
      'sanction.season-active',
      'sanction.season',
    ]);
    expect((await listIds(`seasonId=${SEASON_ID}&status=ENDED`)).ids).toEqual(['sanction.season']);
    const first = await listIds('seasonScope=OUTSIDE_SEASON&limit=1');
    expect(first.ids).toEqual(['content-measure.gone']);
    expect(
      await listIds(
        `seasonScope=OUTSIDE_SEASON&limit=1&cursor=${encodeURIComponent(first.next ?? '')}`,
      ),
    ).toEqual({ ids: ['sanction.no-season'], next: null });

    const summary = safetyRecordSummarySchema.parse((await get('/api/records/summary')).body);
    expect(summary.seasons).toMatchObject([{ seasonId: SEASON_ID, enforcementCount: 1 }]);
    expect(summary.outsideSeason.enforcementCount).toBe(1);
  });

  it('연도 거름은 두 장부의 시작한 날을 한국 시간으로 보고, 늦게 적은 조치도 시작한 해에 둔다', async () => {
    const newYear = new Date('2026-12-31T15:00:00.000Z');
    const lastMoment = new Date(newYear.getTime() - 1);
    await adminPrisma.sanction.createMany({
      data: [
        sanction('this-year', newYear),
        sanction('last-year', lastMoment),
        sanction('written-late', newYear, { startsAt: new Date('2025-06-01T00:00:00.000Z') }),
        sanction('others', at(1), { targetUserId: 'other-user' }),
      ],
    });
    await adminPrisma.contentMeasure.createMany({
      data: [measure('this-year', newYear), measure('last-year', at(1))],
    });

    expect(new Set((await listIds('year=2027')).ids)).toEqual(
      new Set(['content-measure.this-year', 'sanction.this-year']),
    );
    expect((await listIds('year=2025')).ids).toEqual(['sanction.written-late']);
    expect((await listIds('year=2026&status=ENDED')).ids).toEqual(['sanction.last-year']);
    const first = await listIds('year=2026&limit=1');
    expect(first.ids).toEqual(['sanction.last-year']);
    expect(
      await listIds(`year=2026&limit=1&cursor=${encodeURIComponent(first.next ?? '')}`),
    ).toEqual({ ids: ['content-measure.last-year'], next: null });
    expect(safetyRecordYearsSchema.parse((await get('/api/records/years')).body).years).toEqual([
      2027, 2026, 2025,
    ]);
  });

  it('상세의 이의 문의는 이 조치를 가리키는 본인 문의 가운데 가장 늦은 하나다', async () => {
    await adminPrisma.sanction.create({ data: sanction('one', at(1)) });
    const ticket = (id: string, createdAt: Date, data: object = {}) => ({
      id,
      requesterUserId: 'viewer-user',
      category: 'APPEAL' as const,
      appealCategory: 'SANCTION' as const,
      subject: '이의',
      relatedEntityId: 'sanction.one',
      createdAt,
      ...data,
    });
    await prisma.supportTicket.createMany({
      data: [
        ticket('old', at(4), { status: 'RESOLVED' }),
        ticket('latest', at(5), { appealCategory: 'TEMPORARY_RESTRICTION' }),
        ticket('report-appeal', at(6), { appealCategory: 'REPORT_RESULT' }),
        ticket('of-other-notice', at(7), { relatedEntityId: 'content-measure.one' }),
        ticket('of-other-member', at(8), { requesterUserId: 'other-user' }),
      ],
    });

    expect((await detail('sanction.one')).appeal).toEqual({
      id: 'latest',
      status: 'OPEN',
      submittedAt: at(5).toISOString(),
    });
  });

  it('이의 문의는 본인 조치의 고지 id만 받는다', async () => {
    await adminPrisma.sanction.createMany({
      data: [sanction('own', at(1)), sanction('others', at(1), { targetUserId: 'other-user' })],
    });
    await adminPrisma.contentMeasure.create({ data: measure('own', at(1)) });
    const appeal = async (relatedEntityId: string, appealCategory: string) =>
      request(httpServer)
        .post('/api/support/tickets')
        .set('Authorization', await authorization('viewer'))
        .send({
          category: 'APPEAL',
          appealCategory,
          relatedEntityId,
          subject: '이의 신청',
          body: '다시 확인해 주세요.',
        });

    expect((await appeal('sanction.own', 'SANCTION')).status).toBe(201);
    expect((await appeal('content-measure.own', 'TEMPORARY_RESTRICTION')).status).toBe(201);
    for (const id of ['sanction.others', 'content-measure.others', 'sanction.missing']) {
      const response = await appeal(id, 'SANCTION');
      expect(response.body, id).toMatchObject({
        code: 'SUPPORT_RELATED_ENFORCEMENT_NOTICE_NOT_FOUND',
      });
    }
    expect((await detail('sanction.own')).appeal?.status).toBe('OPEN');
  });

  it('결과가 나온 이의가 있는 조치는 상세가 그 이의를 보이고 다시 신청하면 거절한다', async () => {
    await adminPrisma.sanction.create({ data: sanction('own', at(1)) });
    const appeal = async () =>
      request(httpServer)
        .post('/api/support/tickets')
        .set('Authorization', await authorization('viewer'))
        .send({
          category: 'APPEAL',
          appealCategory: 'SANCTION',
          relatedEntityId: 'sanction.own',
          subject: '이의 신청',
          body: '다시 확인해 주세요.',
        });
    expect((await appeal()).status).toBe(201);
    await prisma.supportTicket.updateMany({ data: { status: 'RESOLVED' } });
    const answered = (await detail('sanction.own')).appeal;

    const again = await appeal();

    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ code: 'SUPPORT_APPEAL_ALREADY_SUBMITTED' });
    expect(answered?.status).toBe('RESOLVED');
    expect((await detail('sanction.own')).appeal).toEqual(answered);
  });

  it('이의 결정은 상세에 남고, 그 결정으로 바뀐 조치만 새 이의를 받지 않는다', async () => {
    await adminPrisma.sanction.createMany({
      data: [
        sanction('appealed', at(1), {
          revokedAt: at(3),
          revokeReason: INTERNAL_TEXT,
          revokeAuditEventId: 'audit-decision',
          replacedBySanctionId: 'decided',
        }),
        sanction('decided', at(3), { operatorAuditEventId: 'audit-decision' }),
        sanction('changed', at(4), { operatorAuditEventId: 'audit-change' }),
      ],
    });
    const { id: ticketId } = await prisma.supportTicket.create({
      data: {
        requesterUserId: 'viewer-user',
        category: 'APPEAL',
        appealCategory: 'SANCTION',
        subject: '이의',
        relatedEntityId: 'sanction.appealed',
        status: 'CLOSED',
        createdAt: at(2),
        closedAt: at(3),
        appealOutcome: 'CHANGED',
        appealDecidedAt: at(3),
        appealAuditEventId: 'audit-decision',
      },
    });
    const appeal = async (relatedEntityId: string) =>
      request(httpServer)
        .post('/api/support/tickets')
        .set('Authorization', await authorization('viewer'))
        .send({
          category: 'APPEAL',
          appealCategory: 'SANCTION',
          relatedEntityId,
          subject: '이의 신청',
          body: '다시 확인해 주세요.',
        });
    const decision = { outcome: 'CHANGED', decidedAt: at(3).toISOString() };

    const appealed = await detail('sanction.appealed');
    expect(appealed.appeal).toEqual({
      id: ticketId,
      status: 'CLOSED',
      submittedAt: at(2).toISOString(),
      appealDecision: decision,
    });
    expect(appealed).not.toHaveProperty('fromAppealDecision');
    expect((await get(`/api/support/tickets/${ticketId}`)).body).toMatchObject({
      ticket: { appealDecision: decision },
    });

    const next = await detail('sanction.decided');
    expect(next).toMatchObject({ appeal: null, fromAppealDecision: true });
    expect(JSON.stringify([appealed, next])).not.toContain('audit-');
    const refused = await appeal('sanction.decided');
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'SUPPORT_APPEAL_DECISION_FINAL' });

    expect(await detail('sanction.changed')).not.toHaveProperty('fromAppealDecision');
    expect((await appeal('sanction.changed')).status).toBe(201);
  });

  it('사용자 API의 DB 역할은 제재 장부에 쓰지 못하고 참여 숨김 행은 읽지도 못한다', async () => {
    await expect(prisma.sanction.create({ data: sanction('own', at(1)) })).rejects.toThrow(
      /permission denied/u,
    );
    await expect(prisma.contentMeasure.create({ data: measure('own', at(1)) })).rejects.toThrow(
      /permission denied/u,
    );
    await expect(prisma.participantVisibilityHold.findFirst()).rejects.toThrow(
      /permission denied/u,
    );
  });

  it('DB는 종류와 기간이 맞지 않는 제재를 거부한다', async () => {
    const valid: Array<Partial<Prisma.SanctionCreateManyInput>> = [
      { kind: 'SUSPENSION', severity: 'CRITICAL' },
      { kind: 'SUSPENSION', endsAt: at(2) },
      { kind: 'CONTENT_RESTRICTION', endsAt: at(2) },
      { revokedAt: at(2), revokeReason: INTERNAL_TEXT },
    ];
    for (const [index, data] of valid.entries()) {
      await adminPrisma.sanction.create({ data: sanction(`valid-${index}`, at(1), data) });
    }

    const rejected: Array<[RegExp, Partial<Prisma.SanctionCreateManyInput>]> = [
      [/Sanction_period_check/u, { kind: 'SUSPENSION', endsAt: at(1) }],
      [/Sanction_period_check/u, { kind: 'SUSPENSION', severity: 'MAJOR' }],
      [/Sanction_period_check/u, { kind: 'CONTENT_RESTRICTION' }],
      [/Sanction_period_check/u, { kind: 'FEEDBACK', endsAt: at(2) }],
      [/Sanction_period_check/u, { kind: 'WARNING', endsAt: at(2) }],
      [/Sanction_period_check/u, { kind: 'PERMANENT_BAN', endsAt: at(2) }],
      [/Sanction_revoke_check/u, { revokedAt: at(2) }],
      [/Sanction_revoke_check/u, { revokeReason: INTERNAL_TEXT }],
      [/Sanction_scope_check/u, { participantId: 'viewer-participant', seasonId: null }],
    ];
    for (const [index, [constraint, data]] of rejected.entries()) {
      await expect(
        adminPrisma.sanction.create({ data: sanction(`rejected-${index}`, at(1), data) }),
        JSON.stringify(data),
      ).rejects.toThrow(constraint);
    }
  });

  it('DB는 상태와 끝난 시각이 맞지 않는 임시조치와 한 글의 두 번째 숨김을 거부한다', async () => {
    const sameText = { targetId: 'one-text' };
    await adminPrisma.contentMeasure.create({ data: measure('first', at(1), sameText) });
    await expect(
      adminPrisma.contentMeasure.create({ data: measure('second', at(2), sameText) }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await adminPrisma.contentMeasure.update({
      where: { id: 'first' },
      data: { status: 'RESTORED', closedAt: at(2) },
    });
    await adminPrisma.contentMeasure.create({ data: measure('second', at(3), sameText) });

    const rejected: Array<Partial<Prisma.ContentMeasureCreateManyInput>> = [
      { closedAt: at(2) },
      { status: 'RESTORED' },
      { status: 'DELETED' },
      { deletionDueAt: at(1) },
    ];
    for (const [index, data] of rejected.entries()) {
      await expect(
        adminPrisma.contentMeasure.create({ data: measure(`rejected-${index}`, at(1), data) }),
        JSON.stringify(data),
      ).rejects.toThrow(/ContentMeasure_status_check/u);
    }
  });

  it('DB는 되돌린 기록과 신고 없는 근거의 짝이 맞지 않는 행을 거부한다', async () => {
    const audit = 'internal-audit';
    await adminPrisma.sanction.create({
      data: sanction('direct', at(1), { reportCaseId: null, basis: INTERNAL_TEXT }),
    });
    const sanctions: Array<[RegExp, Partial<Prisma.SanctionCreateManyInput>]> = [
      [/Sanction_basis_check/u, { basis: INTERNAL_TEXT }],
      [/Sanction_revoke_record_check/u, { revokeAuditEventId: audit }],
      [/Sanction_revoke_record_check/u, { replacedBySanctionId: 'direct' }],
    ];
    for (const [index, [constraint, data]] of sanctions.entries()) {
      await expect(
        adminPrisma.sanction.create({ data: sanction(`mismatch-${index}`, at(1), data) }),
        JSON.stringify(data),
      ).rejects.toThrow(constraint);
    }
    const closed = { closedAt: at(2) };
    const measures: Array<Partial<Prisma.ContentMeasureCreateManyInput>> = [
      { restoreReason: INTERNAL_TEXT, restoreAuditEventId: audit },
      { status: 'RESTORED', ...closed, restoreReason: INTERNAL_TEXT },
      { status: 'DELETED', ...closed, restoreReason: INTERNAL_TEXT, restoreAuditEventId: audit },
    ];
    for (const [index, data] of measures.entries()) {
      await expect(
        adminPrisma.contentMeasure.create({ data: measure(`mismatch-${index}`, at(1), data) }),
        JSON.stringify(data),
      ).rejects.toThrow(/ContentMeasure_restore_check/u);
    }
  });

  it('DB는 종류와 맞지 않는 보존 요청과 한 회원의 두 번째 기다리는 탈퇴 요청을 거부한다', async () => {
    const request = (data: Partial<Prisma.SafetyRetentionRequestCreateManyInput>) =>
      adminPrisma.safetyRetentionRequest.create({
        data: {
          kind: 'ACCOUNT_DELETION',
          targetUserId: 'viewer-user',
          requestedAt: at(1),
          ...(data.kind && data.kind !== 'ACCOUNT_DELETION'
            ? {}
            : { operatorAuditEventId: 'internal-audit' }),
          ...data,
        },
      });
    const skipped = {
      skippedAt: at(2),
      skipReason: 'SEASON_STAGE',
      seasonEndDate: new Date('2027-02-28'),
    } as const;
    await request({});
    await request(skipped);
    await request({ targetUserId: 'other-user' });
    await request({ kind: 'HOLD_RELEASE' });
    await expect(request({})).rejects.toMatchObject({ code: 'P2002' });

    const rejected: Array<[RegExp, Partial<Prisma.SafetyRetentionRequestCreateManyInput>]> = [
      [/SafetyRetentionRequest_source_check/u, { kind: 'HOLD_PLACE' }],
      [/SafetyRetentionRequest_source_check/u, { reportCaseId: 'report' }],
      [/SafetyRetentionRequest_source_check/u, { operatorAuditEventId: null }],
      [
        /SafetyRetentionRequest_source_check/u,
        { kind: 'BLOCK_SETTLE', operatorAuditEventId: 'internal-audit' },
      ],
      [/SafetyRetentionRequest_skip_check/u, { kind: 'BLOCK_SETTLE', ...skipped }],
      [/SafetyRetentionRequest_skip_check/u, { ...skipped, skipReason: null }],
      [/SafetyRetentionRequest_skip_check/u, { ...skipped, seasonEndDate: null }],
    ];
    for (const [constraint, data] of rejected) {
      await expect(request(data), JSON.stringify(data)).rejects.toThrow(constraint);
    }
  });

  it('참여 숨김 행은 제재나 참여가 지워지면 함께 지워지고 놓은 시각이 건 시각보다 앞설 수 없다', async () => {
    await adminPrisma.sanction.createMany({
      data: [sanction('one', at(1)), sanction('two', at(1))],
    });
    const hold = (sanctionId: string, participantId: string, releasedAt: Date | null = null) =>
      adminPrisma.participantVisibilityHold.create({
        data: { sanctionId, participantId, kind: 'HIDE', placedAt: at(2), releasedAt },
      });
    await hold('one', 'viewer-participant');
    await hold('two', 'viewer-participant', at(2));
    await hold('two', 'other-participant', at(3));

    await expect(hold('one', 'other-participant', at(1))).rejects.toThrow(
      /ParticipantVisibilityHold_release_check/u,
    );
    await expect(hold('one', 'viewer-participant')).rejects.toMatchObject({ code: 'P2002' });

    const left = async () =>
      (
        await adminPrisma.participantVisibilityHold.findMany({ orderBy: { participantId: 'asc' } })
      ).map(({ sanctionId, participantId }) => `${sanctionId}/${participantId}`);
    await adminPrisma.sanction.delete({ where: { id: 'one' } });
    expect(await left()).toEqual(['two/other-participant', 'two/viewer-participant']);
    await adminPrisma.seasonParticipant.delete({ where: { id: 'viewer-participant' } });
    expect(await left()).toEqual(['two/other-participant']);
  });

  it('DB는 정지가 아닌 계정의 정지 끝 시각을 거부한다', async () => {
    const update = (data: Prisma.UserAccountUpdateInput) =>
      adminPrisma.userAccount.update({ where: { id: 'viewer-user' }, data });
    await update({ status: 'SUSPENDED', suspendedUntil: FAR_FUTURE });
    await update({ suspendedUntil: null });
    await update({ status: 'ACTIVE' });
    for (const status of ['ACTIVE', 'BANNED'] as const) {
      await expect(update({ status, suspendedUntil: FAR_FUTURE }), status).rejects.toThrow(
        /UserAccount_suspended_until_check/u,
      );
    }
  });
});
