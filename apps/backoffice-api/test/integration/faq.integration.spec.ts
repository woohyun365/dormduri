import { randomUUID } from 'node:crypto';
import {
  backofficeFaqArticleDetailResponseSchema,
  backofficeFaqArticleListResponseSchema,
  backofficeSupportInquiryStatsResponseSchema,
  type BackofficeFaqArticleDetailResponse,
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

type Article = BackofficeFaqArticleDetailResponse['article'];

/** One of the eleven articles the first copy migration put in: its id is words, not a UUID. */
const FIRST_COPY_ID = 'support-signup-eligibility';
const FIRST_COPY_COUNT = 11;

/**
 * Backoffice FAQ articles against real PostgreSQL as `dormduri_backoffice` with the grant table applied (README §12). The
 * fake app clock only moves sessions and re-authentication.
 */
describe('backoffice FAQ', () => {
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
    category: 'OTHER',
    question: '시험 질문인가요?',
    answer: '시험 답입니다.',
    placements: [{ surface: 'SUPPORT_CENTER', sortOrder: 500 }],
    ...overrides,
  });

  // Every answer is parsed with the shared contract the BFF parses it with.
  const articleOf = (response: { body: unknown }): Article =>
    backofficeFaqArticleDetailResponseSchema.parse(response.body).article;

  const post = (path: string, body: object, operator = editor) =>
    test.http.post(path).set(bearer(operator.token)).send(body);
  const put = (path: string, body: object, operator = editor) =>
    test.http.put(path).set(bearer(operator.token)).send(body);
  const get = (path: string, operator = editor) => test.http.get(path).set(bearer(operator.token));

  const create = async (overrides: Record<string, unknown> = {}): Promise<Article> =>
    articleOf(await post('/faq/articles', content(overrides)).expect(200));
  const setPublication = (article: Article, published: boolean, operator = editor) =>
    post(
      `/faq/articles/${article.id}/publication`,
      { published, expectedUpdatedAt: article.updatedAt },
      operator,
    );
  const publishedArticle = async (overrides: Record<string, unknown> = {}): Promise<Article> =>
    articleOf(await setPublication(await create(overrides), true).expect(200));

  /** What members read on a surface (apps/api support-faq.repository.ts reads with the same condition and order). */
  const shown = async (surface: string): Promise<string[]> => {
    const { rows } = await sandbox.admin.query<{ articleId: string }>(
      `SELECT p."articleId" FROM ${sandbox.table('SupportFaqPlacement')} p
       JOIN ${sandbox.table('SupportFaqArticle')} a ON a."id" = p."articleId"
       WHERE p."surface" = $1::"SupportFaqSurface" AND a."published" ORDER BY p."sortOrder", p."articleId"`,
      [surface],
    );
    return rows.map((row) => row.articleId);
  };

  const auditOf = async (articleId: string) => {
    const { rows } = await sandbox.admin.query<{
      action: string;
      actorAccountId: string;
      targetType: string;
      result: string;
      requestId: string | null;
      metadata: Record<string, unknown>;
    }>(
      `SELECT "action", "actorAccountId", "targetType", "result", "requestId", "metadata"
       FROM ${sandbox.table('AdminAuditEvent')} WHERE "targetId" = $1 ORDER BY "occurredAt", "id"`,
      [articleId],
    );
    return rows;
  };
  const actionsOf = async (articleId: string) =>
    (await auditOf(articleId)).map((event) => event.action);

  const grantRole = (operator: RegisteredOperator, role: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
      [randomUUID(), operator.accountId, role],
    );

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_faq');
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

  it('writes a draft members do not see and replaces its content and placements whole (FO-09)', async () => {
    const draft = await create({
      placements: [
        { surface: 'LANDING', sortOrder: 7 },
        { surface: 'SUPPORT_CENTER', sortOrder: 501 },
      ],
    });
    expect(draft).toMatchObject({
      published: false,
      placements: [
        { surface: 'SUPPORT_CENTER', sortOrder: 501 },
        { surface: 'LANDING', sortOrder: 7 },
      ],
    });
    expect(await shown('LANDING')).not.toContain(draft.id);

    const saved = articleOf(
      await put(`/faq/articles/${draft.id}`, {
        ...content({
          category: 'SEASON',
          question: '고친 질문인가요?',
          placements: [{ surface: 'SUPPORT_CENTER', sortOrder: 502 }],
        }),
        expectedUpdatedAt: draft.updatedAt,
      }).expect(200),
    );
    expect(saved).toMatchObject({
      id: draft.id,
      category: 'SEASON',
      question: '고친 질문인가요?',
      published: false,
      placements: [{ surface: 'SUPPORT_CENTER', sortOrder: 502 }],
      createdAt: draft.createdAt,
    });
    expect(Date.parse(saved.updatedAt)).toBeGreaterThan(Date.parse(draft.updatedAt));
    expect(articleOf(await get(`/faq/articles/${draft.id}`).expect(200))).toEqual(saved);
    expect(await actionsOf(draft.id)).toEqual(['FAQ_DRAFT_CREATE', 'FAQ_DRAFT_UPDATE']);
  });

  it('publishes where the article is placed, takes it down and publishes it again (FO-09)', async () => {
    const live = await publishedArticle({ placements: [{ surface: 'LANDING', sortOrder: 900 }] });
    expect(live.published).toBe(true);
    expect((await shown('LANDING')).at(-1)).toBe(live.id);
    expect(await shown('SUPPORT_CENTER')).not.toContain(live.id);

    const down = articleOf(await setPublication(live, false).expect(200));
    expect(down).toMatchObject({ published: false, placements: live.placements });
    expect(await shown('LANDING')).not.toContain(live.id);
    // Asking for the state it is already in is a request on an old screen.
    await setPublication(down, false).expect(409);

    articleOf(await setPublication(down, true).expect(200));
    expect(await shown('LANDING')).toContain(live.id);
    expect(await actionsOf(live.id)).toEqual([
      'FAQ_DRAFT_CREATE',
      'FAQ_PUBLISH',
      'FAQ_WITHDRAW',
      'FAQ_PUBLISH',
    ]);
  });

  it('changes an article of the first copy in place, only through the published route', async () => {
    const live = articleOf(await get(`/faq/articles/${FIRST_COPY_ID}`).expect(200));
    expect(live).toMatchObject({ id: FIRST_COPY_ID, published: true });
    const change = {
      category: live.category,
      question: live.question,
      answer: '고친 답입니다.',
      placements: live.placements,
      expectedUpdatedAt: live.updatedAt,
    };
    await put(`/faq/articles/${FIRST_COPY_ID}`, change).expect(409);

    const changed = articleOf(
      await put(`/faq/articles/${FIRST_COPY_ID}/published`, change).expect(200),
    );
    expect(changed).toMatchObject({ answer: '고친 답입니다.', published: true });
    expect(await shown('SUPPORT_CENTER')).toContain(FIRST_COPY_ID);
    expect(await actionsOf(FIRST_COPY_ID)).toEqual(['FAQ_PUBLISHED_UPDATE']);

    // The published route does not reach a draft.
    const draft = await create();
    await put(`/faq/articles/${draft.id}/published`, {
      ...content(),
      expectedUpdatedAt: draft.updatedAt,
    }).expect(409);
  });

  it('refuses every write on an article that changed since it was read, and leaves no audit row', async () => {
    const draft = await create();
    const save = (answer: string) =>
      put(`/faq/articles/${draft.id}`, {
        ...content({ answer }),
        expectedUpdatedAt: draft.updatedAt,
      });
    const answers = await Promise.all([save('첫 창'), save('둘째 창')]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    const kept = articleOf(answers.find((answer) => answer.status === 200)!);

    await save('늦은 저장').expect(409);
    const refused = await setPublication(draft, true);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('conflict');
    expect(articleOf(await get(`/faq/articles/${draft.id}`).expect(200))).toEqual(kept);
    expect(await actionsOf(draft.id)).toEqual(['FAQ_DRAFT_CREATE', 'FAQ_DRAFT_UPDATE']);
  });

  it('does not save over a change another window commits while the save waits', async () => {
    const draft = await create();
    await sandbox.admin.query('BEGIN');
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('SupportFaqArticle')} SET "answer" = '먼저 저장', "updatedAt" = now() + interval '1 second' WHERE "id" = $1`,
      [draft.id],
    );
    const late = put(`/faq/articles/${draft.id}`, {
      ...content({ answer: '나중 저장', placements: [] }),
      expectedUpdatedAt: draft.updatedAt,
    }).then((answer) => answer);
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
    expect((await late).status).toBe(409);
    expect(articleOf(await get(`/faq/articles/${draft.id}`).expect(200))).toMatchObject({
      answer: '먼저 저장',
      placements: draft.placements,
    });
    expect(await actionsOf(draft.id)).toEqual(['FAQ_DRAFT_CREATE']);
  });

  it('refuses an operator without the FAQ permissions (FO-10)', async () => {
    const draft = await create();
    let other = await inviteOperator(test, await fresh(owner), 'support@backoffice.test');
    await grantRole(other, 'SUPPORT_OPERATOR');
    test.clock.advance(61_000);
    other = await fresh(other);
    const change = { ...content(), expectedUpdatedAt: draft.updatedAt };
    for (const refused of [
      await get('/faq/articles', other),
      await get(`/faq/articles/${draft.id}`, other),
      await get('/faq/inquiry-stats', other),
      await post('/faq/articles', content(), other),
      await put(`/faq/articles/${draft.id}`, change, other),
      await put(`/faq/articles/${draft.id}/published`, change, other),
      await setPublication(draft, true, other),
    ]) {
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('permission_denied');
    }
    expect(await actionsOf(draft.id)).toEqual(['FAQ_DRAFT_CREATE']);
  });

  it('asks for a passkey within five minutes before what members read changes (FO-09)', async () => {
    const draft = await create();
    const live = await publishedArticle();
    test.clock.advance(5 * 60_000 + 1);
    const change = (article: Article) => ({ ...content(), expectedUpdatedAt: article.updatedAt });
    for (const refused of [
      await setPublication(draft, true),
      await setPublication(live, false),
      await put(`/faq/articles/${live.id}/published`, change(live)),
    ]) {
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('reauthentication_required');
    }
    expect(await actionsOf(live.id)).toEqual(['FAQ_DRAFT_CREATE', 'FAQ_PUBLISH']);
    // A draft is written without one.
    await put(`/faq/articles/${draft.id}`, change(draft)).expect(200);
  });

  it('writes who, what and on which article, never its question or answer', async () => {
    const live = await publishedArticle();
    const changed = articleOf(
      await put(`/faq/articles/${live.id}/published`, {
        ...content({ category: 'BUG', placements: [{ surface: 'LANDING', sortOrder: 901 }] }),
        expectedUpdatedAt: live.updatedAt,
      }).expect(200),
    );
    await setPublication(changed, false).expect(200);
    const events = await auditOf(live.id);
    expect(events.map((event) => event.action)).toEqual([
      'FAQ_DRAFT_CREATE',
      'FAQ_PUBLISH',
      'FAQ_PUBLISHED_UPDATE',
      'FAQ_WITHDRAW',
    ]);
    for (const event of events) {
      expect(event).toMatchObject({
        actorAccountId: editor.accountId,
        targetType: 'SUPPORT_FAQ_ARTICLE',
        result: 'SUCCEEDED',
      });
      expect(event.requestId).not.toBeNull();
      expect(JSON.stringify(event.metadata)).not.toContain('시험');
    }
    expect(events[2]!.metadata).toEqual({
      category: 'BUG',
      published: true,
      supportCenterOrder: null,
      landingOrder: 901,
    });
  });

  it('lists every article without its answer in the order members see, and narrows it', async () => {
    const nowhere = await create({ category: 'BUG', placements: [] });
    const list = async (query = '') =>
      backofficeFaqArticleListResponseSchema.parse(
        (await get(`/faq/articles${query}`).expect(200)).body,
      ).articles;

    const all = await list();
    expect(all.length).toBeGreaterThan(FIRST_COPY_COUNT);
    expect(all[0]!.id).toBe(FIRST_COPY_ID);
    expect(all.at(-1)!.placements).toEqual([]);
    expect(all.map((row) => row.id)).toContain(nowhere.id);
    expect(JSON.stringify(all)).not.toContain('"answer"');

    const landing = await list('?surface=LANDING&published=true');
    expect(landing.map((row) => row.id)).toEqual(await shown('LANDING'));
    const bugs = await list('?category=BUG&published=false');
    expect(bugs.map((row) => row.id)).toContain(nowhere.id);
    expect(bugs.every((row) => row.category === 'BUG' && !row.published)).toBe(true);
    await get('/faq/articles?surface=HOME').expect(400);
  });

  it('answers not_found for an id it does not have or cannot take', async () => {
    await get(`/faq/articles/${randomUUID()}`).expect(404);
    await get('/faq/articles/Not%20an%20id').expect(404);
    await post(`/faq/articles/${randomUUID()}/publication`, {
      published: true,
      expectedUpdatedAt: new Date().toISOString(),
    }).expect(404);
  });

  it('counts the inquiries of a period by category and by the article they came from, and nothing of a member', async () => {
    const memberId = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized") VALUES ($1, 'm@example.test', 'm@example.test')`,
      [memberId],
    );
    const other = await create({ question: '집계 질문인가요?' });
    const write = (category: string, daysAgo: number, articleId: string | null) =>
      sandbox.admin.query(
        `INSERT INTO ${sandbox.table('SupportTicket')} ("id", "requesterUserId", "category", "subject", "sourceFaqArticleId", "createdAt")
         VALUES ($1, $2, $3::"SupportTicketCategory", '비밀 제목', $4, now() - make_interval(days => $5))`,
        [randomUUID(), memberId, category, articleId, daysAgo],
      );
    await write('ACCOUNT', 1, FIRST_COPY_ID);
    await write('ACCOUNT', 6, FIRST_COPY_ID);
    await write('SEASON', 2, other.id);
    await write('SEASON', 3, null);
    await write('ACCOUNT', 20, other.id);
    await write('ACCOUNT', 20, other.id);
    await write('BUG', 60, null);
    await write('BUG', 91, FIRST_COPY_ID);

    const read = async (query: string) =>
      backofficeSupportInquiryStatsResponseSchema.parse(
        (await get(`/faq/inquiry-stats${query}`).expect(200)).body,
      );
    const counts = (stats: Awaited<ReturnType<typeof read>>) => ({
      categories: Object.fromEntries(
        stats.categories
          .filter((line) => line.ticketCount > 0)
          .map((line) => [line.category, line.ticketCount]),
      ),
      articles: stats.faqArticles.map((line) => [line.articleId, line.ticketCount]),
    });

    const week = await read('?days=7');
    expect(Date.parse(week.to) - Date.parse(week.from)).toBe(7 * 24 * 60 * 60_000);
    expect(counts(week)).toEqual({
      categories: { ACCOUNT: 2, SEASON: 2 },
      articles: [
        [FIRST_COPY_ID, 2],
        [other.id, 1],
      ],
    });
    // Without a period it reads thirty days; the article with more inquiries comes first.
    const month = await read('');
    expect(month.days).toBe(30);
    expect(counts(month)).toEqual({
      categories: { ACCOUNT: 4, SEASON: 2 },
      articles: [
        [other.id, 3],
        [FIRST_COPY_ID, 2],
      ],
    });
    expect(counts(await read('?days=90')).categories).toEqual({ ACCOUNT: 4, SEASON: 2, BUG: 1 });
    expect(JSON.stringify(month)).not.toContain('비밀');
    expect(JSON.stringify(month)).not.toContain(memberId);
    await get('/faq/inquiry-stats?days=14').expect(400);
  });
});
