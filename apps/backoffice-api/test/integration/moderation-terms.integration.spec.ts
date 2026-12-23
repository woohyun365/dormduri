import { randomUUID } from 'node:crypto';
import {
  moderationTermListResponseSchema,
  moderationTermWriteResponseSchema,
  type ModerationTerm,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminAuditWriter } from '../../src/audit/admin-audit-writer.js';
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
import { moderationData, type ModerationData } from '../support/moderation-data.js';

/**
 * The word list against real PostgreSQL as `dormduri_backoffice` with the grant table applied (README §14). The fake app
 * clock only moves sessions and re-authentication.
 */
describe('backoffice word list', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ModerationData;
  let owner: RegisteredOperator;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;

  const grantRole = (operator: RegisteredOperator, role: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
      [randomUUID(), operator.accountId, role],
    );
  const list = (query = '', operator = support) =>
    test.http.get(`/moderation/terms${query}`).set(bearer(operator.token));
  const create = (body: object = {}, operator = support) =>
    test.http
      .post('/moderation/terms')
      .set(bearer(operator.token))
      .send({
        term: '나쁜말',
        category: 'BLOCKED_TEXT',
        matchMode: 'INCLUDES',
        surface: 'ALL',
        reason: 'REVIEW_FINDING',
        ...body,
      });
  const update = (term: ModerationTerm, body: object = {}, operator = support) =>
    test.http
      .put(`/moderation/terms/${term.id}`)
      .set(bearer(operator.token))
      .send({
        category: term.category,
        matchMode: term.matchMode,
        surface: term.surface,
        isActive: term.isActive,
        expectedUpdatedAt: term.updatedAt,
        reason: 'POLICY_UPDATE',
        ...body,
      });
  const written = (response: { body: unknown }) =>
    moderationTermWriteResponseSchema.parse(response.body);
  const listed = (response: { body: unknown }) =>
    moderationTermListResponseSchema.parse(response.body);
  const errorCode = (response: { body: unknown }) =>
    (response.body as { error: { code: string } }).error.code;
  const termRows = async () =>
    (
      await sandbox.admin.query<{ id: string }>(
        `SELECT "id", "matchMode", "surface", "isActive", "updatedAt" FROM ${sandbox.table('ModerationTerm')} ORDER BY "id"`,
      )
    ).rows;

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_terms');
    data = moderationData(sandbox);
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    await grantRole(support, 'SUPPORT_OPERATOR');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await grantRole(editor, 'CONTENT_EDITOR');
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  beforeEach(async () => {
    await data.clear();
    await sandbox.admin.query(
      `DELETE FROM ${sandbox.table('AdminAuditEvent')} WHERE "action" IN ('MODERATION_TERM_CREATE', 'MODERATION_TERM_UPDATE', 'NICKNAME_RECHECK')`,
    );
    test.clock.advance(61_000);
    support = { ...support, token: await loginWithPasskey(test, support) };
    await reauthenticate(test, support);
  });

  it('금칙어를 더하면 판정과 같은 정규화로 저장하고 말 없이 감사를 남긴 뒤 모든 닉네임을 다시 본다', async () => {
    const found = await data.member({ nickname: '참나쁜 말이야' });
    const other = await data.member({ nickname: '좋은말' });

    const { term, recheck } = written(await create({ term: ' 나쁜 말! ' }).expect(200));

    expect(term).toMatchObject({ term: '나쁜 말!', source: 'OPERATIONS', isActive: true });
    const { rows } = await sandbox.admin.query<{
      normalizedTerm: string;
      referenceKey: string | null;
    }>(
      `SELECT "normalizedTerm", "referenceKey" FROM ${sandbox.table('ModerationTerm')} WHERE "id" = $1`,
      [term.id],
    );
    expect(rows).toEqual([{ normalizedTerm: '나쁜말', referenceKey: null }]);
    expect(recheck).toMatchObject({ checkedCount: 2, openedCount: 1, clearedCount: 0 });
    expect(await data.statuses(found)).toEqual(['OPEN']);
    expect(await data.statuses(other)).toEqual([]);

    const [audit] = await data.audits('MODERATION_TERM_CREATE');
    expect(audit).toMatchObject({
      actorAccountId: support.accountId,
      targetType: 'MODERATION_TERM',
      targetId: term.id,
      result: 'SUCCEEDED',
      reason: 'REVIEW_FINDING',
      metadata: { category: 'BLOCKED_TEXT', matchMode: 'INCLUDES', surface: 'ALL', isActive: true },
    });
    expect(JSON.stringify(audit)).not.toContain('나쁜');
    expect(await data.audits('NICKNAME_RECHECK')).toMatchObject([
      {
        actorAccountId: support.accountId,
        targetType: null,
        targetId: null,
        requestId: audit?.requestId,
        metadata: { checkedCount: 2, openedCount: 1, clearedCount: 0 },
      },
    ]);
  });

  it('운영 금칙어의 적용 방식을 고치고 끄면 걸렸던 회원의 열린 검토가 닫힌다', async () => {
    const found = await data.member({ nickname: '참나쁜말이야' });
    const { term } = written(await create().expect(200));

    const narrowed = written(
      await update(term, { matchMode: 'EXACT', surface: 'NICKNAME' }).expect(200),
    );
    expect(narrowed.term).toMatchObject({ id: term.id, matchMode: 'EXACT', surface: 'NICKNAME' });
    expect(Date.parse(narrowed.term.updatedAt)).toBeGreaterThan(Date.parse(term.updatedAt));
    expect(narrowed.recheck).toMatchObject({ openedCount: 0, clearedCount: 1 });
    expect(await data.statuses(found)).toEqual(['CLEARED']);

    const off = written(await update(narrowed.term, { isActive: false }).expect(200));
    expect(off.term.isActive).toBe(false);
    expect((await data.audits('MODERATION_TERM_UPDATE')).map((audit) => audit.metadata)).toEqual([
      { category: 'BLOCKED_TEXT', matchMode: 'EXACT', surface: 'NICKNAME', isActive: true },
      { category: 'BLOCKED_TEXT', matchMode: 'EXACT', surface: 'NICKNAME', isActive: false },
    ]);
  });

  it('없는 금칙어는 404, 기본 금칙어·다른 분류·그 사이 바뀐 행·이미 있는 말은 409이고 아무것도 남기지 않는다', async () => {
    const { term } = written(await create().expect(200));
    const { term: exact } = written(await create({ matchMode: 'EXACT' }).expect(200));
    const reference = await data.term({ term: '기본말', source: 'REFERENCE' });
    const reads = listed(await list().expect(200)).terms;
    const referenceTerm = reads.find(({ id }) => id === reference)!;
    const before = await termRows();
    const audits = async () => [
      ...(await data.audits('MODERATION_TERM_CREATE')),
      ...(await data.audits('MODERATION_TERM_UPDATE')),
      ...(await data.audits('NICKNAME_RECHECK')),
    ];
    const auditCount = (await audits()).length;

    expect(errorCode(await update({ ...term, id: randomUUID() }).expect(404))).toBe('not_found');
    for (const refused of [
      update(referenceTerm, { isActive: false }),
      update(term, { category: 'RESERVED_NICKNAME', surface: 'NICKNAME' }),
      update(term, { expectedUpdatedAt: new Date(Date.parse(term.updatedAt) - 1).toISOString() }),
      update(exact, { matchMode: 'INCLUDES' }),
      create({ term: '나쁜-말' }),
      create({ term: '기본 말' }),
    ]) {
      expect(errorCode(await refused.expect(409))).toBe('conflict');
    }

    expect(await termRows()).toEqual(before);
    expect(await audits()).toHaveLength(auditCount);
  });

  it('쓰기는 재인증을, 읽기와 쓰기는 금칙어 권한을 요구한다', async () => {
    const stale = { ...support, token: await loginWithPasskey(test, support) };
    test.clock.advance(6 * 60_000);
    const term: ModerationTerm = {
      id: randomUUID(),
      term: '나쁜말',
      category: 'BLOCKED_TEXT',
      matchMode: 'EXACT',
      surface: 'ALL',
      source: 'OPERATIONS',
      isActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    expect(errorCode(await create({}, stale).expect(403))).toBe('reauthentication_required');
    expect(errorCode(await update(term, {}, stale).expect(403))).toBe('reauthentication_required');
    await list('', stale).expect(200);

    editor = { ...editor, token: await loginWithPasskey(test, editor) };
    await reauthenticate(test, editor);
    for (const refused of [list('', editor), create({}, editor), update(term, {}, editor)]) {
      expect(errorCode(await refused.expect(403))).toBe('permission_denied');
    }
    expect(await termRows()).toEqual([]);
  });

  it('감사를 쓰지 못하면 금칙어도 저장하지 않는다', async () => {
    const audit = test.app.get(AdminAuditWriter);
    const record = vi.spyOn(audit, 'record').mockRejectedValue(new Error('audit down'));
    try {
      await create().expect(500);
    } finally {
      record.mockRestore();
    }
    expect(await termRows()).toEqual([]);
  });

  it('저장한 뒤 재검사가 실패하면 금칙어는 남고 recheck는 null이다', async () => {
    const audit = test.app.get(AdminAuditWriter);
    const real = audit.record.bind(audit);
    const record = vi
      .spyOn(audit, 'record')
      .mockImplementation((tx, row) =>
        row.action === 'NICKNAME_RECHECK' ? Promise.reject(new Error('audit down')) : real(tx, row),
      );
    const found = await data.member({ nickname: '참나쁜말이야' });
    try {
      const { term, recheck } = written(await create().expect(200));
      expect(recheck).toBeNull();
      expect(await termRows()).toMatchObject([{ id: term.id }]);
    } finally {
      record.mockRestore();
    }
    expect(await data.statuses(found)).toEqual([]);
  });

  it('목록은 새 것부터 쪽을 나누고 말·분류·자리·원천·사용 여부로 거른다', async () => {
    const ids: string[] = [];
    for (const input of [
      { term: '가나다' },
      { term: '나다라', category: 'RESERVED_NICKNAME', surface: 'NICKNAME' },
      { term: '다라마', source: 'REFERENCE', surface: 'INTRO' },
      { term: '라마바', isActive: false },
    ] as const) {
      ids.push(await data.term(input));
    }
    // Two terms of one write share their time, so the id orders them.
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('ModerationTerm')} SET "createdAt" = '2026-12-01T00:00:00Z'`,
    );
    const idsOf = async (query: string) =>
      listed(await list(query).expect(200)).terms.map(({ id }) => id);
    const newestFirst = [...ids].sort().reverse();

    const first = listed(await list('?limit=3').expect(200));
    expect(first.terms.map(({ id }) => id)).toEqual(newestFirst.slice(0, 3));
    const after = new URLSearchParams(first.nextPage ?? {}).toString();
    const second = listed(await list(`?limit=3&${after}`).expect(200));
    expect(second.terms.map(({ id }) => id)).toEqual(newestFirst.slice(3));
    expect(second.nextPage).toBeNull();

    const text = encodeURIComponent('나 다!');
    expect((await idsOf(`?text=${text}`)).sort()).toEqual([ids[0], ids[1]].sort());
    expect(await idsOf('?category=RESERVED_NICKNAME')).toEqual([ids[1]]);
    expect(await idsOf('?surface=INTRO')).toEqual([ids[2]]);
    expect(await idsOf('?source=REFERENCE')).toEqual([ids[2]]);
    expect(await idsOf('?active=false')).toEqual([ids[3]]);
  });
});
