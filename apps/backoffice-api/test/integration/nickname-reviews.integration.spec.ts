import { randomUUID } from 'node:crypto';
import {
  nicknameRecheckResponseSchema,
  nicknameReviewDismissResponseSchema,
  nicknameReviewListResponseSchema,
  type NicknameRecheck,
} from '@repo/shared/backoffice';
import { Client } from 'pg';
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
  adminDatabaseUrl,
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';
import { moderationData, type ModerationData } from '../support/moderation-data.js';

/**
 * The nickname check and its review list against real PostgreSQL as `dormduri_backoffice` with the grant table applied
 * (README §14).
 */
describe('backoffice nickname review', () => {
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
  const postRecheck = (operator = support) =>
    test.http.post('/moderation/nickname-reviews/recheck').set(bearer(operator.token)).send({});
  const recheck = async (): Promise<NicknameRecheck> =>
    nicknameRecheckResponseSchema.parse((await postRecheck().expect(200)).body).recheck;
  const getList = (query = '', operator = support) =>
    test.http.get(`/moderation/nickname-reviews${query}`).set(bearer(operator.token));
  const list = async (query = '') =>
    nicknameReviewListResponseSchema.parse((await getList(query).expect(200)).body);
  const postDismiss = (itemId: string, expectedNickname: string, operator = support) =>
    test.http
      .post(`/moderation/nickname-reviews/${itemId}/dismiss`)
      .set(bearer(operator.token))
      .send({ expectedNickname });
  /** Checks every nickname and closes the open item of this member as nothing wrong. */
  const checkAndDismiss = async (userId: string, nickname: string) => {
    await recheck();
    const open = (await data.items(userId)).find(({ status }) => status === 'OPEN')!;
    const response = await postDismiss(open.id, nickname).expect(200);
    return nicknameReviewDismissResponseSchema.parse(response.body).item;
  };
  const errorCode = (response: { body: unknown }) =>
    (response.body as { error: { code: string } }).error.code;

  /** Runs `during` inside the write transaction of the next check, after its rows and before its commit. */
  const beforeRecheckCommits = (during: () => Promise<void>) => {
    const audit = test.app.get(AdminAuditWriter);
    const real = audit.record.bind(audit);
    let pending = true;
    return vi.spyOn(audit, 'record').mockImplementation(async (tx, row) => {
      const id = await real(tx, row);
      if (pending && row.action === 'NICKNAME_RECHECK') {
        pending = false;
        await during();
      }
      return id;
    });
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_nick_review');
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
    vi.restoreAllMocks();
    await data.clear();
    await sandbox.admin.query(
      `DELETE FROM ${sandbox.table('AdminAuditEvent')} WHERE "action" IN ('NICKNAME_RECHECK', 'NICKNAME_REVIEW_DISMISS')`,
    );
    test.clock.advance(61_000);
    support = { ...support, token: await loginWithPasskey(test, support) };
  });

  it('걸린 회원만 올리고, 이미 열린 행은 그대로 두고, 더는 걸리지 않으면 닫는다', async () => {
    const termId = await data.term({ term: '나쁜말' });
    const found = await data.member({ nickname: '참나쁜말' });
    const clean = await data.member({ nickname: '좋은사람' });
    const withdrawn = await data.member({ nickname: '나쁜말', withdrawn: true });

    expect(await recheck()).toMatchObject({ checkedCount: 2, openedCount: 1, clearedCount: 0 });
    const [opened] = await data.items(found);
    expect(opened).toMatchObject({ status: 'OPEN', closedAt: null });
    expect(await data.items(clean)).toEqual([]);
    expect(await data.items(withdrawn)).toEqual([]);

    expect(await recheck()).toMatchObject({ openedCount: 0, clearedCount: 0 });
    expect(await data.items(found)).toEqual([opened]);

    await data.setTermActive(termId, false);
    expect(await recheck()).toMatchObject({ openedCount: 0, clearedCount: 1 });
    expect(await data.items(found)).toMatchObject([
      { id: opened!.id, status: 'CLEARED', operatorAuditEventId: null },
    ]);
  });

  it('자기소개에만 쓰는 말은 닉네임에 쓰지 않고, 합성 계정에는 예약어만 허용한다', async () => {
    await data.term({ term: '소개말', surface: 'INTRO' });
    await data.term({ term: '운영자', category: 'RESERVED_NICKNAME', surface: 'NICKNAME' });
    await data.term({ term: '나쁜말' });
    const intro = await data.member({ nickname: '소개말' });
    const reserved = await data.member({ nickname: '운영자님' });
    const synthetic = await data.member({ nickname: '운영자확인', kind: 'SYNTHETIC_OWNER_CHECK' });
    const badSynthetic = await data.member({
      nickname: '운영자나쁜말',
      kind: 'SYNTHETIC_OWNER_CHECK',
    });

    await recheck();
    expect(await data.statuses(intro)).toEqual([]);
    expect(await data.statuses(reserved)).toEqual(['OPEN']);
    expect(await data.statuses(synthetic)).toEqual([]);
    expect(await data.statuses(badSynthetic)).toEqual(['OPEN']);
  });

  it('한 쪽보다 많은 회원도 끝까지 본다', async () => {
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized")
       SELECT 'bulk-' || lpad(n::text, 5, '0'), 'bulk' || n || '@school.test', 'bulk' || n || '@school.test'
       FROM generate_series(1, 2001) n`,
    );
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserDisplayIdentity')} ("userId", "nickname", "nicknameNormalized")
       SELECT 'bulk-' || lpad(n::text, 5, '0'), CASE WHEN n IN (1000, 1001, 2001) THEN '나쁜말' ELSE '회원' END || n, 'bulk' || n
       FROM generate_series(1, 2001) n`,
    );
    await data.term({ term: '나쁜말' });

    expect(await recheck()).toMatchObject({ checkedCount: 2_001, openedCount: 3 });
    for (const n of ['01000', '01001', '02001']) {
      expect(await data.statuses(`bulk-${n}`)).toEqual(['OPEN']);
    }
  });

  describe('문제 없음으로 닫은 회원', () => {
    it('닉네임과 걸린 말이 그대로면 다시 올리지 않고, 사전 행이 다시 저장돼도 같다', async () => {
      const termId = await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      await checkAndDismiss(userId, '참나쁜말');

      expect(await recheck()).toMatchObject({ openedCount: 0, clearedCount: 0 });
      await data.setTermActive(termId, true);
      await recheck();
      expect(await data.statuses(userId)).toEqual(['DISMISSED']);
    });

    it('닉네임이 바뀌었는데 또 걸리면 변경 시각이 비어 있어도 다시 올린다', async () => {
      await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      await checkAndDismiss(userId, '참나쁜말');

      await data.rename(userId, '또나쁜말');
      expect(await recheck()).toMatchObject({ openedCount: 1 });
      expect(await data.statuses(userId)).toEqual(['DISMISSED', 'OPEN']);
    });

    it('닫을 때 걸리지 않았던 다른 말에 걸리면 다시 올리고, 그 말을 끄면 닫는다', async () => {
      await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      await checkAndDismiss(userId, '참나쁜말');

      const added = await data.term({ term: '참나', matchMode: 'PREFIX' });
      expect(await recheck()).toMatchObject({ openedCount: 1 });
      expect(await data.statuses(userId)).toEqual(['DISMISSED', 'OPEN']);

      await data.setTermActive(added, false);
      expect(await recheck()).toMatchObject({ openedCount: 0, clearedCount: 1 });
      expect(await data.statuses(userId)).toEqual(['DISMISSED', 'CLEARED']);
    });

    it('같은 말이 다른 방식·자리·분류로 더해져 걸려도 다시 올리지 않는다', async () => {
      const first = await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '나쁜말' });
      await checkAndDismiss(userId, '나쁜말');

      await data.term({ term: '나쁜말', matchMode: 'EXACT' });
      await data.term({ term: '나쁜 말', matchMode: 'PREFIX', surface: 'NICKNAME' });
      await data.term({ term: '나쁜말', category: 'RESERVED_NICKNAME', surface: 'NICKNAME' });
      expect(await recheck()).toMatchObject({ openedCount: 0 });
      await data.setTermActive(first, false);
      expect(await recheck()).toMatchObject({ openedCount: 0 });
      expect(await data.statuses(userId)).toEqual(['DISMISSED']);
    });

    it('여러 번 닫았으면 가장 늦게 닫은 판단과 견준다', async () => {
      await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      await checkAndDismiss(userId, '참나쁜말');
      await data.term({ term: '참나', matchMode: 'PREFIX' });
      await checkAndDismiss(userId, '참나쁜말');

      expect(await recheck()).toMatchObject({ openedCount: 0 });
      expect(await data.statuses(userId)).toEqual(['DISMISSED', 'DISMISSED']);
    });
  });

  describe('겹친 쓰기', () => {
    it('도는 사이 사전이 바뀌면 바뀐 사전으로 처음부터 다시 본다', async () => {
      await data.term({ term: '나쁜말' });
      const before = await data.member({ nickname: '참나쁜말' });
      const after = await data.member({ nickname: '새금칙어' });
      const real = test.prisma.serializable.bind(test.prisma);
      const spy = vi.spyOn(test.prisma, 'serializable').mockImplementationOnce(async (work) => {
        await data.term({ term: '새금칙' });
        return real(work);
      });

      expect(await recheck()).toMatchObject({ checkedCount: 2, openedCount: 2 });
      expect(spy).toHaveBeenCalledTimes(2);
      expect(await data.statuses(before)).toEqual(['OPEN']);
      expect(await data.statuses(after)).toEqual(['OPEN']);
      expect(await data.audits('NICKNAME_RECHECK')).toHaveLength(1);
    });

    it('볼 때마다 사전이 바뀌면 세 번 만에 실패로 끝나고 아무것도 남기지 않는다', async () => {
      await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      const real = test.prisma.serializable.bind(test.prisma);
      let round = 0;
      const spy = vi.spyOn(test.prisma, 'serializable').mockImplementation(async (work) => {
        round += 1;
        await data.term({ term: `새금칙어${round}` });
        return real(work);
      });

      expect(errorCode(await postRecheck().expect(500))).toBe('internal_error');
      expect(spy).toHaveBeenCalledTimes(3);
      expect(await data.items(userId)).toEqual([]);
      expect(await data.audits('NICKNAME_RECHECK')).toEqual([]);
    });

    it('재검사가 끝나기 전에 탈퇴한 회원의 행은 남지 않는다', async () => {
      await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      // The deletion as apps/api runs it: serializable, tried again on a conflict, and it changes the unique email.
      const member = new Client({ connectionString: adminDatabaseUrl() });
      await member.connect();
      const withdraw = async (attempt = 1): Promise<void> => {
        try {
          await member.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
          await member.query(
            `DELETE FROM ${sandbox.table('NicknameReviewItem')} WHERE "userId" = $1`,
            [userId],
          );
          await member.query(
            `UPDATE ${sandbox.table('UserAccount')} SET "deletedAt" = now(), "email" = "id", "emailNormalized" = "id" WHERE "id" = $1`,
            [userId],
          );
          await member.query('COMMIT');
        } catch (error) {
          await member.query('ROLLBACK');
          if (attempt === 3 || (error as { code?: string }).code !== '40001') throw error;
          await withdraw(attempt + 1);
        }
      };
      try {
        let withdrawal = Promise.resolve();
        beforeRecheckCommits(async () => {
          withdrawal = withdraw();
          // The update waits for the check's foreign key lock, so it is on its way once the server shows the wait.
          await vi.waitFor(async () => {
            const { rows } = await sandbox.admin.query(
              `SELECT 1 FROM pg_stat_activity WHERE "wait_event_type" = 'Lock' AND "query" LIKE '%"deletedAt" = now()%' AND "pid" <> pg_backend_pid()`,
            );
            expect(rows).toHaveLength(1);
          });
        });
        await recheck();
        await withdrawal;
        expect(await data.items(userId)).toEqual([]);
        expect(await recheck()).toMatchObject({ checkedCount: 0, openedCount: 0 });
        expect(await data.items(userId)).toEqual([]);
      } finally {
        await member.end();
      }
    });

    it('두 재검사가 겹쳐도 회원마다 열린 행은 하나다', async () => {
      await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      let second: Promise<unknown> = Promise.resolve();
      beforeRecheckCommits(async () => {
        second = Promise.resolve(postRecheck().expect(200));
        // The second check opens the same member, so it waits for the first one to commit.
        await vi.waitFor(
          async () => {
            const { rows } = await sandbox.admin.query(
              `SELECT 1 FROM pg_stat_activity WHERE "datname" = current_database() AND "wait_event_type" = 'Lock' AND "query" LIKE '%INSERT INTO "NicknameReviewItem"%'`,
            );
            expect(rows).toHaveLength(1);
          },
          { timeout: 5000 },
        );
      });

      await recheck();
      await second;
      expect(await data.statuses(userId)).toEqual(['OPEN']);
      expect(await data.audits('NICKNAME_RECHECK')).toHaveLength(2);
    });

    it('옛 사전으로 돌던 재검사가 늦게 끝나도 꺼진 금칙어의 행을 남기지 않는다', async () => {
      const termId = await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      const { rows } = await sandbox.admin.query<{ updatedAt: Date }>(
        `SELECT "updatedAt" FROM ${sandbox.table('ModerationTerm')} WHERE "id" = $1`,
        [termId],
      );
      await reauthenticate(test, support);
      // The operator turns the word off while the check still has to commit. The write runs a check of its own.
      const turnedOff = vi.fn(async () => {
        await test.http
          .put(`/moderation/terms/${termId}`)
          .set(bearer(support.token))
          .send({
            category: 'BLOCKED_TEXT',
            matchMode: 'INCLUDES',
            surface: 'ALL',
            isActive: false,
            expectedUpdatedAt: rows[0]!.updatedAt.toISOString(),
            reason: 'FALSE_POSITIVE',
          })
          .expect(200);
      });
      beforeRecheckCommits(turnedOff);

      await recheck();
      expect(turnedOff).toHaveBeenCalledTimes(1);
      expect(await data.statuses(userId)).not.toContain('OPEN');
    });

    it('감사를 쓰지 못하면 행도 바꾸지 않는다', async () => {
      await data.term({ term: '나쁜말' });
      const userId = await data.member({ nickname: '참나쁜말' });
      vi.spyOn(test.app.get(AdminAuditWriter), 'record').mockRejectedValue(new Error('audit down'));

      await postRecheck().expect(500);
      expect(await data.items(userId)).toEqual([]);
    });
  });

  it('목록은 새로 걸린 행부터 회원 id와 상태만 주고 닉네임·메일을 주지 않는다', async () => {
    expect(await list()).toEqual({ items: [], nextPage: null, openCount: 0, lastRecheck: null });
    await data.term({ term: '나쁜말' });
    const members = [
      await data.member({ nickname: '나쁜말하나' }),
      await data.member({ nickname: '나쁜말둘' }),
      await data.member({ nickname: '나쁜말셋' }),
    ];
    const last = await recheck();

    const first = await getList('?limit=2').expect(200);
    expect(JSON.stringify(first.body)).not.toMatch(/나쁜말|@school/u);
    const page = nicknameReviewListResponseSchema.parse(first.body);
    expect(page).toMatchObject({ openCount: 3, lastRecheck: last });
    const after = new URLSearchParams(page.nextPage ?? {}).toString();
    const rest = await list(`?limit=2&${after}`);
    expect(rest.nextPage).toBeNull();
    const items = [...page.items, ...rest.items];
    expect(items.map(({ id }) => id)).toEqual(
      items
        .map(({ id }) => id)
        .toSorted()
        .toReversed(),
    );
    expect(items.map(({ userId }) => userId).toSorted()).toEqual(members.toSorted());

    const item = items.find(({ userId }) => userId === members[0])!;
    await postDismiss(item.id, '나쁜말하나').expect(200);
    expect(await list()).toMatchObject({ openCount: 2 });
    expect((await list('?status=DISMISSED')).items.map(({ id }) => id)).toEqual([item.id]);
  });

  it('문제 없음으로 닫으면 판단한 말과 감사를 남긴다', async () => {
    const termId = await data.term({ term: '나쁜말' });
    await data.term({ term: '다른말' });
    const userId = await data.member({ nickname: '참나쁜말' });

    const item = await checkAndDismiss(userId, '참나쁜말');
    expect(item).toMatchObject({ userId, status: 'DISMISSED' });
    const [audit] = await data.audits('NICKNAME_REVIEW_DISMISS');
    expect(audit).toMatchObject({
      actorAccountId: support.accountId,
      targetType: 'USER_ACCOUNT',
      targetId: userId,
      result: 'SUCCEEDED',
    });
    expect(JSON.stringify(audit)).not.toContain('나쁜말');
    expect(await data.items(userId)).toMatchObject([
      { id: item.id, operatorAuditEventId: audit!.id, dismissedTermIds: [termId] },
    ]);
  });

  it('본 뒤 닉네임이 바뀌었거나 이미 닫힌 행은 닫지 않고, 없는 행은 404다', async () => {
    await data.term({ term: '나쁜말' });
    const userId = await data.member({ nickname: '참나쁜말' });
    await recheck();
    const [open] = await data.items(userId);

    expect(errorCode(await postDismiss(randomUUID(), '참나쁜말').expect(404))).toBe('not_found');
    await data.rename(userId, '또나쁜말');
    expect(errorCode(await postDismiss(open!.id, '참나쁜말').expect(409))).toBe('conflict');
    expect(await data.statuses(userId)).toEqual(['OPEN']);

    await postDismiss(open!.id, '또나쁜말').expect(200);
    expect(errorCode(await postDismiss(open!.id, '또나쁜말').expect(409))).toBe('conflict');
    expect(await data.audits('NICKNAME_REVIEW_DISMISS')).toHaveLength(1);
  });

  it('닉네임 검토 권한이 없으면 읽기·재검사·닫기를 모두 거절한다', async () => {
    editor = { ...editor, token: await loginWithPasskey(test, editor) };
    for (const refused of [
      getList('', editor),
      postRecheck(editor),
      postDismiss(randomUUID(), '이름', editor),
    ]) {
      expect(errorCode(await refused.expect(403))).toBe('permission_denied');
    }
  });
});
