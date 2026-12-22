import { randomUUID } from 'node:crypto';
import {
  backofficeNoticeDetailResponseSchema,
  backofficeNoticeListResponseSchema,
  type BackofficeNoticeDetailResponse,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  loginWithPasskey,
  reauthenticate,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

type Notice = BackofficeNoticeDetailResponse['notice'];

const HOUR_MS = 60 * 60_000;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

/**
 * Backoffice notices against real PostgreSQL as `dormduri_backoffice` with the grant table applied (README §9). Publication
 * times follow the database clock; the fake app clock only moves sessions and re-authentication.
 */
describe('backoffice notices', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let owner: RegisteredOperator;
  let editor: RegisteredOperator;

  const fresh = async (operator: RegisteredOperator): Promise<RegisteredOperator> => {
    const next = { ...operator, token: await loginWithPasskey(test, operator) };
    await reauthenticate(test, next);
    return next;
  };

  const content = (overrides: Record<string, unknown> = {}) => ({
    title: '시험 공지',
    summary: '시험 공지 요약',
    body: '시험 공지 본문',
    severity: 'WARNING',
    expiresAt: null,
    maintenanceStartsAt: null,
    maintenanceEndsAt: null,
    ...overrides,
  });

  // Every answer is parsed with the shared contract the BFF parses it with.
  const noticeOf = (response: { body: unknown }): Notice =>
    backofficeNoticeDetailResponseSchema.parse(response.body).notice;

  const post = (path: string, body: object, operator = editor) =>
    test.http.post(path).set(bearer(operator.token)).send(body);
  const put = (path: string, body: object, operator = editor) =>
    test.http.put(path).set(bearer(operator.token)).send(body);
  const get = (path: string, operator = editor) => test.http.get(path).set(bearer(operator.token));

  const createDraft = async (overrides: Record<string, unknown> = {}): Promise<Notice> =>
    noticeOf(await post('/notices', { publishedAt: null, ...content(overrides) }).expect(200));

  const publish = (notice: Notice, publishedAt: string | null = null, operator = editor) =>
    post(`/notices/${notice.id}/publish`, { revision: notice.revision, publishedAt }, operator);

  const publishedNotice = async (
    overrides: Record<string, unknown> = {},
    publishedAt: string | null = null,
  ): Promise<Notice> =>
    noticeOf(await publish(await createDraft(overrides), publishedAt).expect(200));

  const row = async (noticeId: string) => {
    const { rows } = await sandbox.admin.query<{
      status: string;
      revision: number;
      title: string;
      publishedAt: Date | null;
    }>(
      `SELECT "status", "revision", "title", "publishedAt" FROM ${sandbox.table('GlobalNotice')} WHERE "id" = $1`,
      [noticeId],
    );
    return rows[0] ?? null;
  };

  /** Whether members read it now (apps/api global-notice.repository.ts reads with the same condition). */
  const visible = async (noticeId: string): Promise<boolean> => {
    const { rows } = await sandbox.admin.query(
      `SELECT 1 FROM ${sandbox.table('GlobalNotice')} WHERE "id" = $1 AND "status" = 'PUBLISHED'
         AND "publishedAt" <= now() AND ("expiresAt" IS NULL OR "expiresAt" > now())`,
      [noticeId],
    );
    return rows.length === 1;
  };

  const auditOf = async (noticeId: string) => {
    const { rows } = await sandbox.admin.query<{
      action: string;
      actorType: string;
      actorAccountId: string;
      sessionId: string | null;
      accessPath: string;
      targetType: string;
      result: string;
      requestId: string | null;
      metadata: Record<string, unknown>;
      occurredAt: Date;
    }>(
      `SELECT "action", "actorType", "actorAccountId", "sessionId", "accessPath", "targetType", "result",
              "requestId", "metadata", "occurredAt"
       FROM ${sandbox.table('AdminAuditEvent')} WHERE "targetId" = $1 ORDER BY "occurredAt", "id"`,
      [noticeId],
    );
    return rows;
  };
  const actionsOf = async (noticeId: string) =>
    (await auditOf(noticeId)).map((event) => event.action);

  const grantRole = (operator: RegisteredOperator, role: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
      [randomUUID(), operator.accountId, role],
    );

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_notices');
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    editor = await inviteOperator(test, owner, 'content@backoffice.test');
    await grantRole(editor, 'CONTENT_EDITOR');
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  beforeEach(async () => {
    test.clock.advance(61_000);
    editor = await fresh(editor);
  });

  it('writes a draft members do not see, replaces it whole and discards the row (FO-01)', async () => {
    const planned = fromNow(-HOUR_MS);
    const draft = await createDraft({ publishedAt: planned, expiresAt: fromNow(-HOUR_MS / 2) });
    // A draft keeps times that passed; a UUID id is what the path and the BFF take.
    expect(draft).toMatchObject({
      status: 'DRAFT',
      revision: 1,
      publishedAt: planned,
      createdByName: 'Operator',
      updatedByName: 'Operator',
    });
    expect(draft.id).toMatch(/^[0-9a-f-]{36}$/u);
    expect(await visible(draft.id)).toBe(false);

    const saved = noticeOf(
      await put(`/notices/${draft.id}`, {
        ...content({ title: '고친 공지', severity: 'INFO' }),
        publishedAt: null,
        revision: 1,
      }).expect(200),
    );
    expect(saved).toMatchObject({
      title: '고친 공지',
      severity: 'INFO',
      publishedAt: null,
      expiresAt: null,
      revision: 2,
    });
    expect(noticeOf(await get(`/notices/${draft.id}`).expect(200))).toEqual(saved);

    const discarded = await post(`/notices/${draft.id}/discard`, { revision: 2 }).expect(204);
    expect(discarded.text).toBe('');
    expect(await row(draft.id)).toBeNull();
    await get(`/notices/${draft.id}`).expect(404);
    expect(await actionsOf(draft.id)).toEqual([
      'NOTICE_DRAFT_CREATE',
      'NOTICE_DRAFT_UPDATE',
      'NOTICE_DRAFT_DISCARD',
    ]);
  });

  it('publishes now at the database time and withdraws for good (FO-02, FO-03)', async () => {
    const live = await publishedNotice();
    expect(live).toMatchObject({ status: 'PUBLISHED', revision: 2, withdrawnAt: null });
    expect(await visible(live.id)).toBe(true);

    const withdrawn = noticeOf(
      await post(`/notices/${live.id}/withdraw`, { revision: 2 }).expect(200),
    );
    expect(withdrawn).toMatchObject({
      status: 'WITHDRAWN',
      revision: 3,
      publishedAt: live.publishedAt,
    });
    expect(withdrawn.withdrawnAt).not.toBeNull();
    expect(await visible(live.id)).toBe(false);
    // A withdrawn notice is read only: a new notice says it again.
    for (const refused of [
      await publish(withdrawn),
      await put(`/notices/${live.id}/published`, { ...content(), revision: 3 }),
      await post(`/notices/${live.id}/discard`, { revision: 3 }),
      await post(`/notices/${live.id}/withdraw`, { revision: 3 }),
    ]) {
      expect(refused.status).toBe(409);
      expect(refused.body.error.code).toBe('conflict');
    }
    expect(await actionsOf(live.id)).toEqual([
      'NOTICE_DRAFT_CREATE',
      'NOTICE_PUBLISH',
      'NOTICE_WITHDRAW',
    ]);
  });

  it('schedules a start ahead and cancels it back to a draft with its planned start (FO-04)', async () => {
    const start = fromNow(HOUR_MS);
    const scheduled = await publishedNotice({}, start);
    expect(scheduled).toMatchObject({ status: 'PUBLISHED', publishedAt: start });
    expect(await visible(scheduled.id)).toBe(false);
    // A scheduled notice is cancelled, never withdrawn.
    await post(`/notices/${scheduled.id}/withdraw`, { revision: 2 }).expect(409);

    const draft = noticeOf(
      await post(`/notices/${scheduled.id}/cancel-schedule`, { revision: 2 }).expect(200),
    );
    expect(draft).toMatchObject({ status: 'DRAFT', publishedAt: start, revision: 3 });
    // The planned start arrives: a draft still is not read by members.
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('GlobalNotice')} SET "publishedAt" = now() - interval '1 second' WHERE "id" = $1`,
      [draft.id],
    );
    expect(await visible(draft.id)).toBe(false);
    expect(await actionsOf(draft.id)).toEqual([
      'NOTICE_DRAFT_CREATE',
      'NOTICE_PUBLISH',
      'NOTICE_SCHEDULE_CANCEL',
    ]);
  });

  it('refuses to cancel a schedule that started (FO-04)', async () => {
    const live = await publishedNotice();
    const refused = await post(`/notices/${live.id}/cancel-schedule`, { revision: 2 });
    expect(refused.status).toBe(409);
    expect(await visible(live.id)).toBe(true);
  });

  it('changes a live notice in the same row and keeps its start (FO-05)', async () => {
    const live = await publishedNotice();
    const changed = noticeOf(
      await put(`/notices/${live.id}/published`, {
        ...content({ title: '고친 게시 공지', severity: 'CRITICAL', expiresAt: fromNow(HOUR_MS) }),
        revision: 2,
      }).expect(200),
    );
    expect(changed).toMatchObject({
      id: live.id,
      title: '고친 게시 공지',
      severity: 'CRITICAL',
      status: 'PUBLISHED',
      publishedAt: live.publishedAt,
      revision: 3,
    });
    expect(await visible(live.id)).toBe(true);
    // The draft route does not reach a published notice.
    await put(`/notices/${live.id}`, { ...content(), publishedAt: null, revision: 3 }).expect(409);
    expect((await row(live.id))?.title).toBe('고친 게시 공지');
  });

  it('refuses every change once the publication ended', async () => {
    const live = await publishedNotice({ expiresAt: fromNow(HOUR_MS) });
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('GlobalNotice')}
       SET "publishedAt" = now() - interval '2 hours', "expiresAt" = now() - interval '1 hour' WHERE "id" = $1`,
      [live.id],
    );
    await put(`/notices/${live.id}/published`, { ...content(), revision: 2 }).expect(409);
    await post(`/notices/${live.id}/withdraw`, { revision: 2 }).expect(409);
    await post(`/notices/${live.id}/cancel-schedule`, { revision: 2 }).expect(409);
    expect(await actionsOf(live.id)).toEqual(['NOTICE_DRAFT_CREATE', 'NOTICE_PUBLISH']);
  });

  it('takes a maintenance notice only with both times in order (FO-06)', async () => {
    const maintenance = { severity: 'MAINTENANCE', maintenanceStartsAt: fromNow(HOUR_MS) };
    for (const times of [
      { maintenanceEndsAt: null },
      { maintenanceEndsAt: maintenance.maintenanceStartsAt },
    ]) {
      await post('/notices', {
        ...content({ ...maintenance, ...times }),
        publishedAt: null,
      }).expect(400);
    }
    const end = fromNow(3 * HOUR_MS);
    const notice = await publishedNotice({
      ...maintenance,
      maintenanceEndsAt: end,
      expiresAt: end,
    });
    expect(notice).toMatchObject({ maintenanceEndsAt: end, expiresAt: end, status: 'PUBLISHED' });
  });

  it('refuses publication times that passed as an invalid request, without a change', async () => {
    const draft = await createDraft();
    const ended = await createDraft({ expiresAt: fromNow(-1_000) });
    const early = await createDraft({ expiresAt: fromNow(HOUR_MS) });
    for (const refused of [
      await publish(draft, fromNow(-1_000)),
      await publish(ended),
      await publish(early, fromNow(2 * HOUR_MS)),
    ]) {
      expect(refused.status).toBe(400);
      expect(refused.body.error.code).toBe('invalid_request');
    }
    const live = await publishedNotice();
    await put(`/notices/${live.id}/published`, {
      ...content({ expiresAt: fromNow(-1_000) }),
      revision: 2,
    }).expect(400);
    const scheduled = await publishedNotice({}, fromNow(2 * HOUR_MS));
    await put(`/notices/${scheduled.id}/published`, {
      ...content({ expiresAt: fromNow(HOUR_MS) }),
      revision: 2,
    }).expect(400);

    expect(await row(draft.id)).toMatchObject({ status: 'DRAFT', revision: 1 });
    expect(await row(live.id)).toMatchObject({ status: 'PUBLISHED', revision: 2 });
    expect(await actionsOf(ended.id)).toEqual(['NOTICE_DRAFT_CREATE']);
    // A notice that changed since is a conflict before its times are judged.
    await post(`/notices/${draft.id}/publish`, {
      revision: 7,
      publishedAt: fromNow(-1_000),
    }).expect(409);
  });

  it('refuses an operator without the notice permissions (FO-07)', async () => {
    const draft = await createDraft();
    let other = await inviteOperator(test, await fresh(owner), 'legal@backoffice.test');
    await grantRole(other, 'LEGAL_EDITOR');
    test.clock.advance(61_000);
    other = await fresh(other);
    for (const refused of [
      await get('/notices', other),
      await get(`/notices/${draft.id}`, other),
      await post('/notices', { ...content(), publishedAt: null }, other),
      await put(`/notices/${draft.id}`, { ...content(), publishedAt: null, revision: 1 }, other),
      await post(`/notices/${draft.id}/discard`, { revision: 1 }, other),
      await publish(draft, null, other),
      await post(`/notices/${draft.id}/cancel-schedule`, { revision: 1 }, other),
      await put(`/notices/${draft.id}/published`, { ...content(), revision: 1 }, other),
      await post(`/notices/${draft.id}/withdraw`, { revision: 1 }, other),
    ]) {
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('permission_denied');
    }
    expect(await row(draft.id)).toMatchObject({ status: 'DRAFT', revision: 1 });
  });

  it('asks for a passkey within five minutes before what members read changes (FO-08)', async () => {
    const draft = await createDraft();
    const scheduled = await publishedNotice({}, fromNow(HOUR_MS));
    const live = await publishedNotice();
    test.clock.advance(5 * 60_000 + 1);
    for (const refused of [
      await publish(draft),
      await post(`/notices/${scheduled.id}/cancel-schedule`, { revision: 2 }),
      await put(`/notices/${live.id}/published`, { ...content(), revision: 2 }),
      await post(`/notices/${live.id}/withdraw`, { revision: 2 }),
    ]) {
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('reauthentication_required');
    }
    expect(await row(live.id)).toMatchObject({ status: 'PUBLISHED', revision: 2 });
    // A draft is written without one.
    await put(`/notices/${draft.id}`, { ...content(), publishedAt: null, revision: 1 }).expect(200);

    await reauthenticate(test, editor);
    await post(`/notices/${live.id}/withdraw`, { revision: 2 }).expect(200);
  });

  it('writes who, from where, what, on which notice and how it ended, never its text (FO-11)', async () => {
    const start = fromNow(HOUR_MS);
    const end = fromNow(2 * HOUR_MS);
    const startedAt = Date.now();
    const scheduled = await publishedNotice({ severity: 'CRITICAL', expiresAt: end }, start);
    // Every other action on the same notice, then a discarded draft: each leaves the same six facts.
    await post(`/notices/${scheduled.id}/cancel-schedule`, { revision: 2 }).expect(200);
    await put(`/notices/${scheduled.id}`, {
      ...content({ severity: 'CRITICAL', expiresAt: end }),
      publishedAt: null,
      revision: 3,
    }).expect(200);
    await post(`/notices/${scheduled.id}/publish`, { revision: 4, publishedAt: null }).expect(200);
    await put(`/notices/${scheduled.id}/published`, {
      ...content({ severity: 'CRITICAL', expiresAt: end, title: '고친 공지' }),
      revision: 5,
    }).expect(200);
    await post(`/notices/${scheduled.id}/withdraw`, { revision: 6 }).expect(200);
    const discarded = await createDraft();
    await post(`/notices/${discarded.id}/discard`, { revision: 1 }).expect(204);
    const events = await auditOf(scheduled.id);
    expect(events.map((event) => event.action)).toEqual([
      'NOTICE_DRAFT_CREATE',
      'NOTICE_PUBLISH',
      'NOTICE_SCHEDULE_CANCEL',
      'NOTICE_DRAFT_UPDATE',
      'NOTICE_PUBLISH',
      'NOTICE_PUBLISHED_UPDATE',
      'NOTICE_WITHDRAW',
    ]);
    const discardEvents = await auditOf(discarded.id);
    expect(discardEvents.map((event) => event.action)).toEqual([
      'NOTICE_DRAFT_CREATE',
      'NOTICE_DRAFT_DISCARD',
    ]);
    for (const event of [...events, ...discardEvents]) {
      // The audit time is the database clock; the test clock only bounds it loosely.
      expect(event.occurredAt.getTime()).toBeGreaterThan(startedAt - 60_000);
      expect(event.occurredAt.getTime()).toBeLessThan(Date.now() + 60_000);
      expect(event).toMatchObject({
        actorType: 'ADMIN',
        actorAccountId: editor.accountId,
        accessPath: 'SSM_PORT_FORWARD',
        targetType: 'GLOBAL_NOTICE',
        result: 'SUCCEEDED',
      });
      expect(event.sessionId).not.toBeNull();
      expect(event.requestId).not.toBeNull();
      expect(JSON.stringify(event.metadata)).not.toContain('시험');
    }
    expect(events[0]!.metadata).toEqual({
      severity: 'CRITICAL',
      revision: 1,
      publishedAt: null,
      expiresAt: end,
    });
    expect(events[1]!.metadata).toEqual({
      severity: 'CRITICAL',
      revision: 2,
      publishedAt: start,
      expiresAt: end,
    });
  });

  it('keeps one of two saves of the same revision and no audit row of the other', async () => {
    const draft = await createDraft();
    const save = (title: string) =>
      put(`/notices/${draft.id}`, { ...content({ title }), publishedAt: null, revision: 1 });
    const answers = await Promise.all([save('첫 창'), save('둘째 창')]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    const kept = noticeOf(answers.find((answer) => answer.status === 200)!);
    expect(await row(draft.id)).toMatchObject({ title: kept.title, revision: 2 });
    expect(await actionsOf(draft.id)).toEqual(['NOTICE_DRAFT_CREATE', 'NOTICE_DRAFT_UPDATE']);
    // The window that lost asks again with the old revision: still a conflict.
    await save('늦은 저장').expect(409);
  });

  it('does not discard a draft another window saves while the discard waits', async () => {
    const draft = await createDraft();
    await sandbox.admin.query('BEGIN');
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('GlobalNotice')} SET "title" = '먼저 저장', "revision" = 2 WHERE "id" = $1`,
      [draft.id],
    );
    // The discard reads revision 1, then waits for the row until the save commits.
    const discard = post(`/notices/${draft.id}/discard`, { revision: 1 }).then((answer) => answer);
    try {
      await expect
        .poll(async () => {
          const { rows } = await sandbox.admin.query(
            'SELECT 1 FROM pg_locks WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))',
          );
          return rows.length;
        })
        .toBeGreaterThan(0);
    } finally {
      await sandbox.admin.query('COMMIT');
    }
    expect((await discard).status).toBe(409);
    expect(await row(draft.id)).toMatchObject({ title: '먼저 저장', revision: 2 });
    expect(await actionsOf(draft.id)).toEqual(['NOTICE_DRAFT_CREATE']);
  });

  it('withdraws or changes a live notice once when both are asked at the same time', async () => {
    const live = await publishedNotice();
    const answers = await Promise.all([
      post(`/notices/${live.id}/withdraw`, { revision: 2 }),
      put(`/notices/${live.id}/published`, { ...content({ title: '동시 수정' }), revision: 2 }),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect((await row(live.id))?.revision).toBe(3);
    expect(await actionsOf(live.id)).toHaveLength(3);
  });

  it('answers not_found for an id it does not have or cannot take', async () => {
    await get(`/notices/${randomUUID()}`).expect(404);
    await get('/notices/cmabc123').expect(404);
    await put(`/notices/${randomUUID()}`, {
      ...content(),
      publishedAt: null,
      revision: 1,
    }).expect(404);
    await post(`/notices/${randomUUID()}/withdraw`, { revision: 1 }).expect(404);
  });

  it('lists newest first without the body, filtered, and pages past rows of the same moment', async () => {
    const critical = [];
    for (const title of ['하나', '둘', '셋']) {
      critical.push(await createDraft({ title, severity: 'CRITICAL' }));
    }
    // One moment for all three, so only the id orders them across the page break.
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('GlobalNotice')} SET "createdAt" = date_trunc('milliseconds', now()) WHERE "id" = ANY($1)`,
      [critical.map((notice) => notice.id)],
    );
    const expected = critical
      .map((notice) => notice.id)
      .sort()
      .reverse();
    const query = 'status=DRAFT&severity=CRITICAL&limit=2';
    const first = backofficeNoticeListResponseSchema.parse(
      (await get(`/notices?${query}`).expect(200)).body,
    );
    expect(first.items.map((notice) => notice.id)).toEqual(expected.slice(0, 2));
    expect(first.items[0]).not.toHaveProperty('body');
    expect(first.pageInfo.hasNextPage).toBe(true);
    // A save between the pages does not move the rest.
    const next = critical.find((notice) => notice.id === expected[2])!;
    await put(`/notices/${next.id}`, {
      ...content({ severity: 'CRITICAL' }),
      publishedAt: null,
      revision: 1,
    }).expect(200);
    const second = backofficeNoticeListResponseSchema.parse(
      (
        await get(
          `/notices?${query}&cursor=${encodeURIComponent(first.pageInfo.nextCursor!)}`,
        ).expect(200)
      ).body,
    );
    expect(second.items.map((notice) => notice.id)).toEqual(expected.slice(2));
    expect(second.pageInfo).toEqual({ hasNextPage: false, nextCursor: null });

    const published = await publishedNotice({ severity: 'INFO' });
    const byStatus = backofficeNoticeListResponseSchema.parse(
      (await get('/notices?status=PUBLISHED&limit=100').expect(200)).body,
    );
    expect(byStatus.items[0]!.id).toBe(published.id);
    expect(new Set(byStatus.items.map((notice) => notice.status))).toEqual(new Set(['PUBLISHED']));

    const refused = await get('/notices?cursor=not-a-cursor');
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('invalid_request');
  });
});
