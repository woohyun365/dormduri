import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma, PrismaClient } from '@repo/database/client';
import {
  globalNoticeBannerResponseSchema,
  globalNoticeDetailResponseSchema,
  globalNoticeDismissalListResponseSchema,
  globalNoticeListResponseSchema,
} from '@repo/shared/notices';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import {
  GLOBAL_NOTICE_CACHE_TTL_MS,
  GlobalNoticeCache,
} from '#engagement/notices/cache/global-notice.cache.js';
import { WITHDRAWN_NOTICE_RECORD_MS } from '#engagement/notices/queries/global-notice-dismissal.query.js';
import { GlobalNoticeRepository } from '#engagement/notices/repositories/global-notice.repository.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { resolveIntegrationDatabaseRoleMode } from '#api-test/integration/_support/integration-db-roles.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';

const SECOND_MS = 1_000;
const HOUR_MS = 60 * 60 * SECOND_MS;

describe('Notices integration', () => {
  const suite = useIntegrationTestSuite('notices_integration');
  // The app role reads the notices and does not write them.
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });

  afterAll(async () => {
    await admin?.$disconnect();
  });

  beforeEach(() => {
    suite.app.get(GlobalNoticeCache).clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const http = () => request(suite.app.getHttpServer() as Parameters<typeof request>[0]);

  /** Moves the database time the API reads and the monotonic clock of the cache together, by hand. */
  async function stopClocks() {
    const start = await suite.prisma.getDatabaseNow();
    const clock = { start, elapsedMs: 0 };
    vi.spyOn(performance, 'now').mockImplementation(() => 1_000_000 + clock.elapsedMs);
    vi.spyOn(suite.prisma, 'getDatabaseNow').mockImplementation(() =>
      Promise.resolve(new Date(start.getTime() + clock.elapsedMs)),
    );
    return clock;
  }

  function seedNotice(
    id: string,
    publishedAt: Date | null,
    data: Partial<Prisma.GlobalNoticeUncheckedCreateInput> = {},
  ) {
    return admin.globalNotice.create({
      data: {
        id,
        title: `제목 ${id}`,
        summary: `요약 ${id}`,
        body: `본문 ${id}`,
        severity: 'WARNING',
        status: 'PUBLISHED',
        publishedAt,
        ...data,
      },
    });
  }

  async function listIds(query = '') {
    const response = await http().get(`/api/notices${query}`).expect(200);
    return globalNoticeListResponseSchema.parse(response.body).items.map((item) => item.id);
  }

  async function bannerIds() {
    const response = await http().get('/api/notices/banner').expect(200);
    return globalNoticeBannerResponseSchema.parse(response.body).items.map((item) => item.id);
  }

  async function detailStatus(id: string) {
    return (await http().get(`/api/notices/${id}`)).status;
  }

  /** What a visitor sees of one notice: in the list, in the banner answer, and its own page. */
  async function visibility(id: string) {
    return {
      list: (await listIds()).includes(id),
      banner: (await bannerIds()).includes(id),
      detail: await detailStatus(id),
    };
  }

  const SHOWN = { list: true, banner: true, detail: 200 };
  const HIDDEN = { list: false, banner: false, detail: 404 };

  async function signIn(userId: string) {
    await seedBaseSeasonFixtures(suite.prisma);
    return signInMember(userId);
  }

  async function signInMember(userId: string) {
    await seedRegisteredAssignedParticipant(suite.prisma, {
      userId,
      participantId: `participant-${userId}`,
      email: `${userId}@kangwon.ac.kr`,
      nickname: `공지-${userId}`,
    });
    const issued = await suite.app
      .get(AuthSessionService)
      .issueAuthResult(userId, `${userId}@kangwon.ac.kr`, false);
    return issued.accessToken;
  }

  function dismiss(token: string, noticeId: string) {
    return http()
      .post('/api/notices/dismissals')
      .set('Authorization', `Bearer ${token}`)
      .send({ noticeId });
  }

  async function dismissedIds(token: string) {
    const response = await http()
      .get('/api/notices/dismissals')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return globalNoticeDismissalListResponseSchema.parse(response.body).noticeIds;
  }

  it('로그인 없이 게시 중인 공지만 최신순으로 보고, 초안·예약·내린·끝난 공지는 어디에도 없다', async () => {
    const { start } = await stopClocks();
    const before = (ms: number) => new Date(start.getTime() - ms);
    const after = (ms: number) => new Date(start.getTime() + ms);
    await seedNotice('older', before(2 * HOUR_MS), { severity: 'INFO' });
    await seedNotice('newer', before(HOUR_MS), {
      severity: 'MAINTENANCE',
      expiresAt: after(HOUR_MS),
      maintenanceStartsAt: after(2 * HOUR_MS),
      maintenanceEndsAt: after(3 * HOUR_MS),
    });
    await seedNotice('draft', null, { status: 'DRAFT' });
    await seedNotice('draft-with-start', before(HOUR_MS), { status: 'DRAFT' });
    await seedNotice('scheduled', after(HOUR_MS));
    await seedNotice('withdrawn', before(HOUR_MS), {
      status: 'WITHDRAWN',
      withdrawnAt: before(SECOND_MS),
    });
    await seedNotice('ended', before(2 * HOUR_MS), { expiresAt: start });

    const list = await http().get('/api/notices').expect(200);
    const parsed = globalNoticeListResponseSchema.parse(list.body);
    expect(parsed.items.map((item) => item.id)).toEqual(['newer', 'older']);
    expect(parsed.items[0]).toMatchObject({
      severity: 'MAINTENANCE',
      maintenanceStartsAt: after(2 * HOUR_MS).toISOString(),
      maintenanceEndsAt: after(3 * HOUR_MS).toISOString(),
    });
    expect(JSON.stringify(list.body)).not.toContain('본문');
    expect(await bannerIds()).toEqual(['newer']);

    const detail = await http().get('/api/notices/newer').expect(200);
    expect(globalNoticeDetailResponseSchema.parse(detail.body).notice).toMatchObject({
      body: '본문 newer',
      maintenanceStartsAt: after(2 * HOUR_MS).toISOString(),
    });
    for (const id of ['draft', 'draft-with-start', 'scheduled', 'withdrawn', 'ended', 'missing']) {
      const response = await http().get(`/api/notices/${id}`).expect(404);
      expect((response.body as { code: string }).code, id).toBe('GLOBAL_NOTICE_NOT_FOUND');
    }
  });

  it('띠 묶음은 안내를 빼고 급한 중요도부터, 같은 중요도는 최신순으로 스물까지 준다', async () => {
    const { start } = await stopClocks();
    const before = (minutes: number) => new Date(start.getTime() - minutes * 60_000);
    const times = { maintenanceStartsAt: start, maintenanceEndsAt: new Date(start.getTime() + 1) };
    await seedNotice('info', before(1), { severity: 'INFO' });
    await seedNotice('warning-new', before(2));
    await seedNotice('critical-old', before(9), { severity: 'CRITICAL' });
    await seedNotice('critical-new', before(8), { severity: 'CRITICAL' });
    await seedNotice('maintenance', before(3), { severity: 'MAINTENANCE', ...times });
    await seedNotice('warning-old', before(10));

    expect(await bannerIds()).toEqual([
      'critical-new',
      'critical-old',
      'maintenance',
      'warning-new',
      'warning-old',
    ]);
    expect(await listIds('?severity=CRITICAL')).toEqual(['critical-new', 'critical-old']);

    for (let index = 0; index < 20; index += 1) {
      await seedNotice(`more-${String(index)}`, before(20 + index));
    }
    suite.app.get(GlobalNoticeCache).clear();
    expect(await bannerIds()).toHaveLength(20);
  });

  it('예약한 공지는 앞서 읽은 답이 남아 있어도 게시 시작 시각에 보이고 게시 끝 시각에 사라진다', async () => {
    const clock = await stopClocks();
    const at = (ms: number) => new Date(clock.start.getTime() + ms);
    await seedNotice('scheduled', at(10 * SECOND_MS), { expiresAt: at(25 * SECOND_MS) });

    expect(await visibility('scheduled')).toEqual(HIDDEN);
    clock.elapsedMs = 10 * SECOND_MS - 1;
    expect(await visibility('scheduled')).toEqual(HIDDEN);
    clock.elapsedMs = 10 * SECOND_MS;
    expect(await visibility('scheduled')).toEqual(SHOWN);
    clock.elapsedMs = 25 * SECOND_MS - 1;
    expect(await visibility('scheduled')).toEqual(SHOWN);
    clock.elapsedMs = 25 * SECOND_MS;
    expect(await visibility('scheduled')).toEqual(HIDDEN);
  });

  it('다음 쪽에 하나 남은 공지가 끝나면 그 시각에 첫 쪽의 다음 쪽 표시도 사라진다', async () => {
    const clock = await stopClocks();
    const at = (ms: number) => new Date(clock.start.getTime() + ms);
    await seedNotice('first-page', at(-HOUR_MS));
    await seedNotice('next-page', at(-2 * HOUR_MS), { expiresAt: at(10 * SECOND_MS) });
    const hasNextPage = async () => {
      const response = await http().get('/api/notices?limit=1').expect(200);
      return globalNoticeListResponseSchema.parse(response.body).pageInfo.hasNextPage;
    };

    expect(await hasNextPage()).toBe(true);
    clock.elapsedMs = 10 * SECOND_MS - 1;
    expect(await hasNextPage()).toBe(true);
    clock.elapsedMs = 10 * SECOND_MS;
    expect(await hasNextPage()).toBe(false);
  });

  it('시작 20초 전에 읽고 10초 전에 취소한 예약은 그 시각이 와도 보이지 않는다', async () => {
    const clock = await stopClocks();
    await seedNotice('cancelled', new Date(clock.start.getTime() + 20 * SECOND_MS));
    expect(await visibility('cancelled')).toEqual(HIDDEN);

    clock.elapsedMs = 10 * SECOND_MS;
    await admin.globalNotice.update({ where: { id: 'cancelled' }, data: { status: 'DRAFT' } });

    clock.elapsedMs = 20 * SECOND_MS;
    expect(await visibility('cancelled')).toEqual(HIDDEN);
  });

  it('바로 올린 공지, 고친 공지, 내린 공지는 늦어도 30초 안에 반영된다', async () => {
    const clock = await stopClocks();
    const shownTitle = async () => {
      const response = await http().get('/api/notices/notice').expect(200);
      return globalNoticeDetailResponseSchema.parse(response.body).notice.title;
    };
    expect(await listIds()).toEqual([]);
    expect(await bannerIds()).toEqual([]);

    await seedNotice('notice', clock.start);
    clock.elapsedMs = GLOBAL_NOTICE_CACHE_TTL_MS - 1;
    expect(await listIds()).toEqual([]);
    clock.elapsedMs = GLOBAL_NOTICE_CACHE_TTL_MS;
    expect(await visibility('notice')).toEqual(SHOWN);

    await admin.globalNotice.update({ where: { id: 'notice' }, data: { title: '고친 제목' } });
    expect(await shownTitle()).toBe('제목 notice');
    clock.elapsedMs += GLOBAL_NOTICE_CACHE_TTL_MS;
    expect(await shownTitle()).toBe('고친 제목');
    expect(await visibility('notice')).toEqual(SHOWN);

    await admin.globalNotice.update({
      where: { id: 'notice' },
      data: { status: 'WITHDRAWN', withdrawnAt: clock.start },
    });
    clock.elapsedMs += GLOBAL_NOTICE_CACHE_TTL_MS;
    expect(await visibility('notice')).toEqual(HIDDEN);
  });

  it('같은 순간의 같은 읽기는 DB 읽기 하나를 함께 쓴다', async () => {
    await seedNotice('notice', new Date(Date.now() - HOUR_MS));
    const repository = suite.app.get(GlobalNoticeRepository);
    const reads = [
      vi.spyOn(repository, 'listPublished'),
      vi.spyOn(repository, 'listBanner'),
      vi.spyOn(repository, 'findPublishedById'),
    ];

    const responses = await Promise.all(
      ['/api/notices', '/api/notices/banner', '/api/notices/notice'].flatMap((path) =>
        Array.from({ length: 10 }, () => http().get(path)),
      ),
    );

    expect(responses.map((response) => response.status)).toEqual(Array(30).fill(200));
    for (const read of reads) expect(read).toHaveBeenCalledTimes(1);
  });

  it('회원이 닫은 공지는 계정에 한 번 기록되고 목록·상세에는 남는다', async () => {
    const token = await signIn('user-a');
    const start = await suite.prisma.getDatabaseNow();
    await seedNotice('warning', new Date(start.getTime() - 2 * HOUR_MS));
    await seedNotice('info', new Date(start.getTime() - HOUR_MS), { severity: 'INFO' });
    expect(await dismissedIds(token)).toEqual([]);

    const first = await dismiss(token, 'warning').expect(204);
    expect(first.text).toBe('');
    await dismiss(token, 'info').expect(204);
    const rows = () => admin.noticeDismissal.findMany({ orderBy: { noticeId: 'asc' } });
    const recorded = await rows();
    expect(recorded.map((row) => [row.userId, row.noticeId])).toEqual([
      ['user-a', 'info'],
      ['user-a', 'warning'],
    ]);

    await dismiss(token, 'warning').expect(204);
    expect(await rows()).toEqual(recorded);
    expect(await dismissedIds(token)).toEqual(['info', 'warning']);
    expect(await listIds()).toEqual(['info', 'warning']);
    expect(await detailStatus('warning')).toBe(200);
  });

  it('닫기 기록 읽기는 요청한 회원이 닫은 공지만 준다', async () => {
    const [tokenA, tokenB] = [await signIn('user-a'), await signInMember('user-b')];
    const start = await suite.prisma.getDatabaseNow();
    const closed = [
      ['both', tokenA],
      ['both', tokenB],
      ['only-a', tokenA],
      ['only-b', tokenB],
    ] as const;
    for (const [index, id] of ['both', 'only-a', 'only-b'].entries()) {
      await seedNotice(id, new Date(start.getTime() - (index + 1) * HOUR_MS));
    }
    for (const [id, token] of closed) await dismiss(token, id).expect(204);

    expect(await dismissedIds(tokenA)).toEqual(['both', 'only-a']);
    expect(await dismissedIds(tokenB)).toEqual(['both', 'only-b']);
  });

  it('닫은 공지를 내려도 앞서 읽은 띠에 남은 동안은 닫기 기록에 있고 그 뒤에 빠진다', async () => {
    const clock = await stopClocks();
    const [tokenA, tokenB] = [await signIn('user-a'), await signInMember('user-b')];
    await seedNotice('closed', new Date(clock.start.getTime() - HOUR_MS));
    expect(await bannerIds()).toEqual(['closed']);
    await dismiss(tokenA, 'closed').expect(204);

    await admin.globalNotice.update({
      where: { id: 'closed' },
      data: { status: 'WITHDRAWN', withdrawnAt: clock.start },
    });
    clock.elapsedMs = GLOBAL_NOTICE_CACHE_TTL_MS - 1;
    expect(await bannerIds()).toEqual(['closed']);
    expect(await dismissedIds(tokenA)).toEqual(['closed']);
    expect(await dismissedIds(tokenB)).toEqual([]);

    clock.elapsedMs = WITHDRAWN_NOTICE_RECORD_MS;
    expect(await bannerIds()).toEqual([]);
    expect(await dismissedIds(tokenA)).toEqual([]);
    expect(await admin.noticeDismissal.count()).toBe(1);
  });

  it('보이지 않는 공지와 없는 공지는 닫을 수 없고 같은 404를 받으며, 공지를 지우면 닫기 기록도 지워진다', async () => {
    const token = await signIn('user-a');
    const start = await suite.prisma.getDatabaseNow();
    const past = new Date(start.getTime() - HOUR_MS);
    await seedNotice('draft', null, { status: 'DRAFT' });
    await seedNotice('scheduled', new Date(start.getTime() + HOUR_MS));
    await seedNotice('withdrawn', past, { status: 'WITHDRAWN', withdrawnAt: start });
    await seedNotice('ended', past, { expiresAt: start });
    await seedNotice('shown', past);

    for (const id of ['draft', 'scheduled', 'withdrawn', 'ended', 'missing']) {
      const response = await dismiss(token, id).expect(404);
      expect((response.body as { code: string }).code, id).toBe('GLOBAL_NOTICE_NOT_FOUND');
    }
    expect(await admin.noticeDismissal.count()).toBe(0);

    await dismiss(token, 'shown').expect(204);
    expect(await admin.noticeDismissal.count()).toBe(1);
    await admin.globalNotice.delete({ where: { id: 'shown' } });
    expect(await admin.noticeDismissal.count()).toBe(0);
  });

  it('닫기 기록은 로그인한 회원만 읽고 쓰며 요청 본문을 검사한다', async () => {
    await http().get('/api/notices/dismissals').expect(401);
    await http().post('/api/notices/dismissals').send({ noticeId: 'notice' }).expect(401);

    const token = await signIn('user-a');
    for (const body of [{}, { noticeId: ' ' }, { noticeId: 'notice', userId: 'user-b' }]) {
      const response = await http()
        .post('/api/notices/dismissals')
        .set('Authorization', `Bearer ${token}`)
        .send(body)
        .expect(400);
      expect((response.body as { code: string }).code, JSON.stringify(body)).toBe(
        'INVALID_REQUEST_BODY',
      );
    }
  });

  it('DB는 상태·게시 창·점검 시각이 어긋난 공지를 받지 않는다', async () => {
    const start = new Date('2026-07-03T00:00:00.000Z');
    const later = new Date('2026-07-03T01:00:00.000Z');
    const rejected: [
      string,
      Date | null,
      Partial<Prisma.GlobalNoticeUncheckedCreateInput>,
      string,
    ][] = [
      ['게시인데 시작 시각이 없음', null, {}, 'published_start'],
      [
        '내림인데 시작 시각이 없음',
        null,
        { status: 'WITHDRAWN', withdrawnAt: later },
        'published_start',
      ],
      ['내림인데 내린 시각이 없음', start, { status: 'WITHDRAWN' }, 'withdrawn_time'],
      ['게시인데 내린 시각이 있음', start, { withdrawnAt: later }, 'withdrawn_time'],
      ['게시 끝이 시작과 같음', start, { expiresAt: start }, 'publication_window'],
      [
        '점검인데 시각이 없음',
        start,
        { severity: 'MAINTENANCE', maintenanceStartsAt: start },
        'maintenance_times',
      ],
      [
        '점검 끝이 시작과 같음',
        start,
        { severity: 'MAINTENANCE', maintenanceStartsAt: start, maintenanceEndsAt: start },
        'maintenance_times',
      ],
      ['점검이 아닌데 시각이 있음', start, { maintenanceEndsAt: later }, 'maintenance_times'],
    ];
    for (const [name, publishedAt, data, constraint] of rejected) {
      await expect(seedNotice('rejected', publishedAt, data), name).rejects.toThrow(
        `GlobalNotice_${constraint}_check`,
      );
    }
    expect(await admin.globalNotice.count()).toBe(0);
  });

  it.skipIf(resolveIntegrationDatabaseRoleMode() !== 'separated')(
    '사용자 API의 DB 권한은 공지를 읽기만 하고 닫기 기록은 읽고 더하기만 한다',
    async () => {
      await seedNotice('notice', new Date('2026-07-03T00:00:00.000Z'));
      await expect(suite.prisma.globalNotice.count()).resolves.toBe(1);
      await expect(suite.prisma.noticeDismissal.count()).resolves.toBe(0);
      for (const write of [
        () => suite.prisma.globalNotice.create({ data: { title: 'a', summary: 'a', body: 'a' } }),
        () => suite.prisma.globalNotice.updateMany({ data: { title: '바꾼 제목' } }),
        () => suite.prisma.globalNotice.deleteMany(),
        () => suite.prisma.noticeDismissal.updateMany({ data: { dismissedAt: new Date(0) } }),
      ]) {
        await expect(write()).rejects.toThrow(/permission denied/);
      }
    },
  );
});
