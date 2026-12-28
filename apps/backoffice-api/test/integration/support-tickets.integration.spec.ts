import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { notificationOutboxChannel } from '@repo/notifications-data-access';
import {
  backofficeSupportTicketCommandResponseSchema,
  backofficeSupportTicketDetailResponseSchema,
  backofficeSupportTicketQueueResponseSchema,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

interface TicketOptions {
  category?: string;
  status?: string;
  appealCategory?: string | null;
  /** Hours since the ticket came in and since its last message. */
  createdHoursAgo?: number;
  waitedHours?: number;
}

const SUBJECT = 'private subject';
const MEMBER_TEXT = 'private question of the member';
const DAY_HOURS = 24;

/**
 * Support tickets against real PostgreSQL as `dormduri_backoffice` with the grant table applied (README §10): the queue,
 * the recorded thread, and answers that write the audit row, the ticket and the member's notification together.
 */
describe('backoffice support tickets', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let owner: RegisteredOperator;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;
  let memberId: string;

  const grantRole = (operator: RegisteredOperator, role: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
      [randomUUID(), operator.accountId, role],
    );
  const get = (path: string, operator = support) => test.http.get(path).set(bearer(operator.token));
  const post = (path: string, body: object, operator = support) =>
    test.http.post(path).set(bearer(operator.token)).send(body);
  // Each request names the state it read. Without `seenAt` that is the state the ticket has now.
  const reply = (ticketId: string, status = 'WAITING_USER', operator = support, seenAt?: string) =>
    asSeen(ticketId, seenAt, 'replies', { body: 'the operator answer', status }, operator);
  const resolve = (ticketId: string, status = 'RESOLVED', operator = support, seenAt?: string) =>
    asSeen(ticketId, seenAt, 'resolve', { status }, operator);
  const asSeen = (
    ticketId: string,
    seenAt: string | undefined,
    command: 'replies' | 'resolve',
    body: object,
    operator: RegisteredOperator,
  ) => {
    const response = (async () =>
      post(
        `/support/tickets/${ticketId}/${command}`,
        { ...body, expectedStatusChangedAt: seenAt ?? (await stateSeenNow(ticketId)) },
        operator,
      ))();
    return Object.assign(response, {
      expect: async (status: number) => {
        const answer = await response;
        expect(answer.status).toBe(status);
        return answer;
      },
    });
  };
  /** A ticket that does not exist has no state; any time reaches the same refusal. */
  const stateSeenNow = async (ticketId: string): Promise<string> =>
    ((await rowOrNone(ticketId))?.statusChangedAt ?? new Date()).toISOString();

  const message = async (ticketId: string, senderType: string, auditEventId: string | null) => {
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('SupportTicketMessage')} ("id", "ticketId", "senderType", "body", "operatorAuditEventId")
       VALUES ($1, $2, $3::"SupportMessageSenderType", $4, $5)`,
      [randomUUID(), ticketId, senderType, MEMBER_TEXT, auditEventId],
    );
  };
  const ticket = async (options: TicketOptions = {}): Promise<string> => {
    const {
      category = 'ACCOUNT',
      status = 'OPEN',
      appealCategory = null,
      createdHoursAgo = 1,
      waitedHours = createdHoursAgo,
    } = options;
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('SupportTicket')} ("id", "requesterUserId", "category", "subject", "status",
         "appealCategory", "createdAt", "lastMessageAt", "statusChangedAt")
       VALUES ($1, $2, $3::"SupportTicketCategory", $4, $5::"SupportTicketStatus", $6::"SupportAppealCategory",
         now() - make_interval(hours => $7), now() - make_interval(hours => $8), now() - make_interval(hours => $8))`,
      [id, memberId, category, SUBJECT, status, appealCategory, createdHoursAgo, waitedHours],
    );
    await message(id, 'USER', null);
    return id;
  };

  const rowOrNone = async (ticketId: string) => {
    const { rows } = await sandbox.admin.query<{
      status: string;
      closedAt: Date | null;
      statusChangedAt: Date;
      lastMessageAt: Date;
    }>(
      `SELECT "status", "closedAt", "statusChangedAt", "lastMessageAt" FROM ${sandbox.table('SupportTicket')} WHERE "id" = $1`,
      [ticketId],
    );
    return rows[0];
  };
  const row = async (ticketId: string) => (await rowOrNone(ticketId))!;
  const operatorMessages = async (ticketId: string) => {
    const { rows } = await sandbox.admin.query<{ id: string; operatorAuditEventId: string }>(
      `SELECT "id", "operatorAuditEventId" FROM ${sandbox.table('SupportTicketMessage')}
       WHERE "ticketId" = $1 AND "senderType" = 'OPERATOR' ORDER BY "createdAt", "id"`,
      [ticketId],
    );
    return rows;
  };
  const audits = async (ticketId: string) => {
    const { rows } = await sandbox.admin.query<{
      id: string;
      action: string;
      actorAccountId: string;
      targetType: string;
      metadata: Record<string, unknown>;
    }>(
      `SELECT "id", "action", "actorAccountId", "targetType", "metadata" FROM ${sandbox.table('AdminAuditEvent')}
       WHERE "targetId" = $1 ORDER BY "occurredAt", "id"`,
      [ticketId],
    );
    return rows;
  };
  const notifications = async (ticketId: string) => {
    const { rows } = await sandbox.admin.query<{
      kind: string;
      recipientUserId: string;
      actorType: string;
      actorUserId: string | null;
      payload: Record<string, unknown>;
      sourceEventKey: string;
      queued: number;
    }>(
      `SELECT n."kind", n."recipientUserId", n."actorType", n."actorUserId", n."payload", n."sourceEventKey",
              (SELECT COUNT(*)::int FROM ${sandbox.table('NotificationOutboxEvent')} o WHERE o."notificationId" = n."id") AS queued
       FROM ${sandbox.table('UserNotification')} n WHERE n."targetId" = $1 ORDER BY n."createdAt", n."id"`,
      [ticketId],
    );
    return rows;
  };

  /** Requests that have all read the ticket and wait to write it when the first of them may go on. */
  const overlapping = async (
    ticketId: string,
    requests: (() => PromiseLike<{ status: number; body: unknown }>)[],
  ) => {
    await sandbox.admin.query('BEGIN');
    let answers: Promise<{ status: number; body: unknown }[]>;
    try {
      await sandbox.admin.query(
        `SELECT 1 FROM ${sandbox.table('SupportTicket')} WHERE "id" = $1 FOR NO KEY UPDATE`,
        [ticketId],
      );
      answers = Promise.all(requests.map(async (request) => await request()));
      const deadline = Date.now() + 20_000;
      while ((await waitingForThisSession()) < requests.length) {
        if (Date.now() > deadline) throw new Error('the requests did not reach the ticket');
        await sleep(10);
      }
    } finally {
      await sandbox.admin.query('COMMIT');
    }
    return answers;
  };
  const waitingForThisSession = async () => {
    const { rows } = await sandbox.admin.query<{ count: number }>(
      `WITH RECURSIVE waiting AS (SELECT DISTINCT pid FROM pg_locks WHERE NOT granted),
       blocked AS (
         SELECT pid FROM waiting WHERE pg_backend_pid() = ANY (pg_blocking_pids(pid))
         UNION
         SELECT w.pid FROM waiting w JOIN blocked b ON b.pid = ANY (pg_blocking_pids(w.pid))
       )
       SELECT COUNT(*)::int AS count FROM blocked`,
    );
    return rows[0]!.count;
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_support');
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await grantRole(support, 'SUPPORT_OPERATOR');
    await grantRole(editor, 'CONTENT_EDITOR');
    memberId = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized") VALUES ($1, 'asker@member.test', 'asker@member.test')`,
      [memberId],
    );
  });

  beforeEach(async () => {
    await sandbox.admin.query(`DELETE FROM ${sandbox.table('SupportTicket')}`);
    await sandbox.admin.query(`DELETE FROM ${sandbox.table('UserNotification')}`);
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('refuses every route to a role without the support permissions', async () => {
    const ticketId = await ticket();
    await get('/support/tickets', editor).expect(403);
    await get(`/support/tickets/${ticketId}`, editor).expect(403);
    await reply(ticketId, 'WAITING_USER', editor).expect(403);
    await resolve(ticketId, 'RESOLVED', editor).expect(403);
    expect(await audits(ticketId)).toEqual([]);
    expect((await row(ticketId)).status).toBe('OPEN');
  });

  describe('queue', () => {
    const queue = async (search: string) =>
      backofficeSupportTicketQueueResponseSchema.parse(
        (await get(`/support/tickets${search}`).expect(200)).body,
      );
    const ids = async (search: string) => (await queue(search)).items.map(({ id }) => id);

    it('shows the longest wait first, without the subject, the text or the requester', async () => {
      const recent = await ticket({ waitedHours: 1 });
      const oldest = await ticket({ waitedHours: 30, status: 'WAITING_OPERATOR' });
      const resolved = await ticket({ waitedHours: 50, status: 'RESOLVED' });
      const response = await get('/support/tickets').expect(200);
      expect((response.body as { items: { id: string }[] }).items.map(({ id }) => id)).toEqual([
        oldest,
        recent,
      ]);
      expect(response.text).not.toMatch(/private|member\.test/u);
      expect(response.text).not.toContain(memberId);

      expect(await ids('?minWaitSeconds=86400')).toEqual([oldest]);
      expect(await ids('?status=RESOLVED')).toEqual([resolved]);
      expect(await ids('?sort=NEWEST')).toHaveLength(3);
      // The queue opens no thread, so it writes no view.
      expect(await audits(oldest)).toEqual([]);
    });

    it('pages every order without a gap or a repeat, also across equal times', async () => {
      const created: string[] = [];
      for (let index = 0; index < 5; index += 1) {
        created.push(await ticket({ category: 'PRIVACY_REQUEST' }));
      }
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('SupportTicket')} SET "createdAt" = '2026-12-01T00:00:00Z', "lastMessageAt" = '2026-12-01T00:00:00Z'`,
      );
      for (const sort of ['LONGEST_WAIT', 'NEWEST', 'PRIVACY_REQUEST_DUE']) {
        const seen: string[] = [];
        let cursor: string | null = null;
        do {
          const page = await queue(
            `?category=PRIVACY_REQUEST&sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
          );
          seen.push(...page.items.map(({ id }) => id));
          cursor = page.pageInfo.nextCursor;
        } while (cursor);
        expect(seen, sort).toHaveLength(5);
        expect([...seen].sort(), sort).toEqual([...created].sort());
      }
    });

    it('answers invalid_request to a cursor of another order', async () => {
      await ticket();
      await ticket();
      const { pageInfo } = await queue('?limit=1');
      const refused = await get(`/support/tickets?sort=NEWEST&cursor=${pageInfo.nextCursor}`);
      expect(refused.status).toBe(400);
      expect(refused.body.error.code).toBe('invalid_request');
    });

    it('narrows open privacy requests by the days left, overdue ones included', async () => {
      const overdue = await ticket({
        category: 'PRIVACY_REQUEST',
        createdHoursAgo: 12 * DAY_HOURS,
      });
      const soon = await ticket({ category: 'PRIVACY_REQUEST', createdHoursAgo: 8 * DAY_HOURS });
      await ticket({ category: 'PRIVACY_REQUEST', createdHoursAgo: 5 * DAY_HOURS });
      await ticket({
        category: 'PRIVACY_REQUEST',
        createdHoursAgo: 8 * DAY_HOURS,
        status: 'CLOSED',
      });
      await ticket({ createdHoursAgo: 8 * DAY_HOURS });
      expect(
        await ids('?category=PRIVACY_REQUEST&sort=PRIVACY_REQUEST_DUE&dueWithinDays=3'),
      ).toEqual([overdue, soon]);
    });

    it('shows what waits for an operator, and a privacy request whose deadline runs while the member is asked', async () => {
      const open = await ticket({ waitedHours: 1 });
      const again = await ticket({ waitedHours: 2, status: 'WAITING_OPERATOR' });
      const asked = await ticket({
        category: 'PRIVACY_REQUEST',
        status: 'WAITING_USER',
        createdHoursAgo: 8 * DAY_HOURS,
      });
      await ticket({ status: 'RESOLVED' });

      expect(await ids('?awaitingOperator=true')).toEqual([again, open]);
      expect(await ids('?category=PRIVACY_REQUEST&sort=PRIVACY_REQUEST_DUE')).toEqual([asked]);
      await get('/support/tickets?awaitingOperator=true&status=OPEN').expect(400);
    });

    it('narrows appeals by their kind', async () => {
      const sanction = await ticket({ category: 'APPEAL', appealCategory: 'SANCTION' });
      await ticket({ category: 'APPEAL', appealCategory: 'REPORT_RESULT' });
      expect(await ids('?category=APPEAL&appealCategory=SANCTION')).toEqual([sanction]);
    });
  });

  describe('thread', () => {
    const detail = async (ticketId: string) =>
      backofficeSupportTicketDetailResponseSchema.parse(
        (await get(`/support/tickets/${ticketId}`).expect(200)).body,
      );

    it('shows the thread with the name of each operator who answered and records the view', async () => {
      const ticketId = await ticket();
      await reply(ticketId).expect(200);
      // The retention job deletes audit rows after three years; the answer stays without a name.
      await message(ticketId, 'OPERATOR', randomUUID());

      const thread = await detail(ticketId);
      expect(thread.ticket).toMatchObject({
        id: ticketId,
        subject: SUBJECT,
        requesterUserId: memberId,
        status: 'WAITING_USER',
        privacyRequestDueAt: null,
        closedAt: null,
        statusChangedAt: (await row(ticketId)).statusChangedAt.toISOString(),
      });
      expect(
        thread.messages.map(({ senderType, operatorDisplayName }) => [
          senderType,
          operatorDisplayName,
        ]),
      ).toEqual([
        ['USER', null],
        ['OPERATOR', 'Operator'],
        ['OPERATOR', null],
      ]);
      expect((await audits(ticketId)).at(-1)).toMatchObject({
        action: 'TARGET_VIEW',
        actorAccountId: support.accountId,
        targetType: 'SUPPORT_TICKET',
        metadata: { purpose: 'SUPPORT_HANDLING' },
      });
    });

    it('records an appeal as an appeal review', async () => {
      const ticketId = await ticket({ category: 'APPEAL', appealCategory: 'SANCTION' });
      await detail(ticketId);
      expect((await audits(ticketId)).map(({ metadata }) => metadata)).toEqual([
        { purpose: 'APPEAL_REVIEW' },
      ]);
    });

    it('answers nothing when the view cannot be recorded (OA-R7)', async () => {
      const ticketId = await ticket();
      const audit = sandbox.table('AdminAuditEvent');
      const { rows } = await sandbox.admin.query<{ columns: string }>(
        `SELECT string_agg(quote_ident(column_name), ', ') AS columns FROM information_schema.column_privileges
         WHERE table_schema = $1 AND table_name = 'AdminAuditEvent' AND grantee = 'backoffice_runtime' AND privilege_type = 'INSERT'`,
        [sandbox.schema],
      );
      await sandbox.admin.query(`REVOKE INSERT ON ${audit} FROM backoffice_runtime`);
      try {
        const refused = await get(`/support/tickets/${ticketId}`);
        expect(refused.status).toBe(500);
        expect(refused.text).not.toContain('private');
      } finally {
        await sandbox.admin.query(
          `GRANT INSERT (${rows[0]!.columns}) ON ${audit} TO backoffice_runtime`,
        );
      }
      await detail(ticketId);
    });

    it('answers not_found for a ticket it does not have, and records no view', async () => {
      const missing = randomUUID();
      const refused = await get(`/support/tickets/${missing}`);
      expect(refused.status).toBe(404);
      expect(refused.body.error.code).toBe('not_found');
      expect(await audits(missing)).toEqual([]);
    });
  });

  describe('answer, resolve and close', () => {
    it('writes the audit row, the answer and one notification without its text, and wakes the dispatchers', async () => {
      const ticketId = await ticket();
      const channel = notificationOutboxChannel(sandbox.schema);
      const woken: string[] = [];
      const listen = (event: { channel: string }) => woken.push(event.channel);
      sandbox.admin.on('notification', listen);
      await sandbox.admin.query(`LISTEN "${channel}"`);
      try {
        const response = await reply(ticketId, 'RESOLVED').expect(200);
        const changed = await row(ticketId);
        expect(backofficeSupportTicketCommandResponseSchema.parse(response.body)).toEqual({
          ticketId,
          status: 'RESOLVED',
          closedAt: changed.closedAt!.toISOString(),
          statusChangedAt: changed.statusChangedAt.toISOString(),
        });
        expect(changed.status).toBe('RESOLVED');
        expect(changed.lastMessageAt).toEqual(changed.closedAt);
      } finally {
        await sandbox.admin.query(`UNLISTEN "${channel}"`);
        sandbox.admin.off('notification', listen);
      }
      expect(woken).toEqual([channel]);

      const [audit, ...others] = await audits(ticketId);
      expect(others).toEqual([]);
      expect(audit).toMatchObject({
        action: 'SUPPORT_TICKET_REPLY',
        actorAccountId: support.accountId,
        targetType: 'SUPPORT_TICKET',
        metadata: { status: 'RESOLVED' },
      });
      const [answer] = await operatorMessages(ticketId);
      expect(answer?.operatorAuditEventId).toBe(audit?.id);

      const written = await notifications(ticketId);
      expect(written).toHaveLength(1);
      expect(written[0]).toMatchObject({
        kind: 'SUPPORT_TICKET_REPLIED',
        recipientUserId: memberId,
        actorType: 'OPERATOR',
        actorUserId: null,
        payload: { status: 'RESOLVED' },
        queued: 1,
      });
      expect(JSON.stringify([audit, written])).not.toMatch(/private|the operator answer/u);
      expect(JSON.stringify(written)).not.toContain(support.accountId);
    });

    // The backoffice cannot read the member's mail choice (database-boundary.integration.spec.ts), so every answer and
    // resolution queues a mail and the user API decides when it sends (support-communication.md SC-R5).
    it('queues the mail copy of an answer and of a resolution with the notification id only', async () => {
      const ticketId = await ticket();
      await reply(ticketId).expect(200);
      await resolve(ticketId).expect(200);

      const { rows } = await sandbox.admin.query<Record<string, unknown>>(
        `SELECT m.*, n."kind" FROM ${sandbox.table('NotificationMailOutboxEvent')} m
         JOIN ${sandbox.table('UserNotification')} n ON n."id" = m."notificationId"
         WHERE n."targetId" = $1 ORDER BY n."createdAt", n."id"`,
        [ticketId],
      );
      expect(rows.map(({ kind }) => kind)).toEqual([
        'SUPPORT_TICKET_REPLIED',
        'SUPPORT_TICKET_RESOLVED',
      ]);
      expect(Object.keys(rows[0]!).sort()).toEqual([
        'availableAt',
        'createdAt',
        'id',
        'kind',
        'lockedAt',
        'lockedBy',
        'notificationId',
        'sendAttempts',
      ]);
    });

    it('tells the member once for each answer and each resolution, and again after a reopened ticket is resolved', async () => {
      const ticketId = await ticket();
      await reply(ticketId).expect(200);
      await reply(ticketId).expect(200);
      await resolve(ticketId).expect(200);
      const again = await resolve(ticketId);
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('conflict');
      expect((await notifications(ticketId)).map(({ kind }) => kind)).toEqual([
        'SUPPORT_TICKET_REPLIED',
        'SUPPORT_TICKET_REPLIED',
        'SUPPORT_TICKET_RESOLVED',
      ]);

      // The member writes again, as the user API does.
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('SupportTicket')} SET "status" = 'WAITING_OPERATOR', "closedAt" = NULL,
           "statusChangedAt" = "statusChangedAt" + INTERVAL '1 millisecond' WHERE "id" = $1`,
        [ticketId],
      );
      await resolve(ticketId).expect(200);
      const written = await notifications(ticketId);
      expect(written.map(({ kind }) => kind)).toEqual([
        'SUPPORT_TICKET_REPLIED',
        'SUPPORT_TICKET_REPLIED',
        'SUPPORT_TICKET_RESOLVED',
        'SUPPORT_TICKET_RESOLVED',
      ]);
      expect(new Set(written.map(({ sourceEventKey }) => sourceEventKey)).size).toBe(4);
      // The refused resolution left no audit row either.
      expect((await audits(ticketId)).map(({ action }) => action)).toEqual([
        'SUPPORT_TICKET_REPLY',
        'SUPPORT_TICKET_REPLY',
        'SUPPORT_TICKET_RESOLVE',
        'SUPPORT_TICKET_RESOLVE',
      ]);
    });

    // The member's page marks its notifications read up to these times (notification-inbox.md NI-R19).
    it('stamps the notifications with the times the inquiry shows', async () => {
      const ticketId = await ticket();
      await reply(ticketId).expect(200);
      await resolve(ticketId).expect(200);
      const times = async (table: string, where: string) => {
        const { rows } = await sandbox.admin.query<{ createdAt: Date }>(
          `SELECT "createdAt" FROM ${sandbox.table(table)} WHERE ${where} ORDER BY "createdAt", "id"`,
          [ticketId],
        );
        return rows.map(({ createdAt }) => createdAt);
      };
      expect(await times('UserNotification', '"targetId" = $1')).toEqual([
        ...(await times('SupportTicketMessage', `"ticketId" = $1 AND "senderType" = 'OPERATOR'`)),
        (await row(ticketId)).closedAt,
      ]);
    });

    it.each([
      ['the member wrote again', 'member'],
      ['another operator answered', 'operator'],
    ])('refuses every action on a ticket opened before %s', async (_case, change) => {
      const ticketId = await ticket({ status: 'WAITING_USER' });
      const seenAt = await stateSeenNow(ticketId);
      if (change === 'member') {
        // As the user API writes a follow-up.
        await message(ticketId, 'USER', null);
        await sandbox.admin.query(
          `UPDATE ${sandbox.table('SupportTicket')} SET "status" = 'WAITING_OPERATOR', "statusChangedAt" = now() WHERE "id" = $1`,
          [ticketId],
        );
      } else {
        await reply(ticketId, 'WAITING_USER', owner).expect(200);
      }
      const before = {
        row: await row(ticketId),
        answers: await operatorMessages(ticketId),
        audits: await audits(ticketId),
        notifications: await notifications(ticketId),
      };

      for (const refused of [
        await reply(ticketId, 'WAITING_USER', support, seenAt),
        await resolve(ticketId, 'RESOLVED', support, seenAt),
        await resolve(ticketId, 'CLOSED', support, seenAt),
      ]) {
        expect(refused.status).toBe(409);
        expect(refused.body.error.code).toBe('conflict');
      }
      expect({
        row: await row(ticketId),
        answers: await operatorMessages(ticketId),
        audits: await audits(ticketId),
        notifications: await notifications(ticketId),
      }).toEqual(before);
    });

    it('takes the state an answer returned for the next action, and refuses a request without one', async () => {
      const ticketId = await ticket();
      const answered = backofficeSupportTicketCommandResponseSchema.parse(
        (await reply(ticketId).expect(200)).body,
      );
      await resolve(ticketId, 'CLOSED', support, answered.statusChangedAt).expect(200);

      const other = await ticket();
      await post(`/support/tickets/${other}/replies`, { body: 'the operator answer' }).expect(400);
      await post(`/support/tickets/${other}/resolve`, { status: 'CLOSED' }).expect(400);
      expect(await audits(other)).toEqual([]);
    });

    it('asks the member for more on an appeal against a measure, and ends it in no other way than a decision', async () => {
      const ticketId = await ticket({ category: 'APPEAL', appealCategory: 'SANCTION' });
      for (const refused of [
        await reply(ticketId, 'RESOLVED'),
        await reply(ticketId, 'CLOSED'),
        await resolve(ticketId, 'RESOLVED'),
        await resolve(ticketId, 'CLOSED'),
      ]) {
        expect(refused.status).toBe(409);
      }
      expect(await audits(ticketId)).toEqual([]);
      await reply(ticketId, 'WAITING_USER').expect(200);
      expect((await row(ticketId)).status).toBe('WAITING_USER');

      const reportResult = await ticket({ category: 'APPEAL', appealCategory: 'REPORT_RESULT' });
      await reply(reportResult, 'RESOLVED').expect(200);
    });

    it('closes a resolved ticket, and a closed one takes no answer', async () => {
      const ticketId = await ticket();
      await resolve(ticketId).expect(200);
      await resolve(ticketId, 'CLOSED').expect(200);
      expect((await row(ticketId)).status).toBe('CLOSED');
      expect((await audits(ticketId)).map(({ action }) => action)).toEqual([
        'SUPPORT_TICKET_RESOLVE',
        'SUPPORT_TICKET_CLOSE',
      ]);
      expect((await notifications(ticketId)).map(({ payload }) => payload.status)).toEqual([
        'RESOLVED',
        'CLOSED',
      ]);

      expect((await reply(ticketId)).status).toBe(409);
      expect((await resolve(ticketId, 'CLOSED')).status).toBe(409);
      expect(await operatorMessages(ticketId)).toEqual([]);
      expect(await notifications(ticketId)).toHaveLength(2);
    });

    it('answers not_found for a ticket it does not have, and leaves no audit row', async () => {
      const missing = randomUUID();
      expect((await reply(missing)).status).toBe(404);
      expect((await resolve(missing)).status).toBe(404);
      expect(await audits(missing)).toEqual([]);
    });

    it('undoes the answer and its audit row when the notification cannot be written', async () => {
      const ticketId = await ticket();
      const before = await row(ticketId);
      const table = sandbox.table('UserNotification');
      await sandbox.admin.query(`REVOKE INSERT ON ${table} FROM backoffice_runtime`);
      try {
        expect((await reply(ticketId)).status).toBe(500);
      } finally {
        await sandbox.admin.query(`GRANT INSERT ON ${table} TO backoffice_runtime`);
      }
      expect(await row(ticketId)).toEqual(before);
      expect(await operatorMessages(ticketId)).toEqual([]);
      expect(await audits(ticketId)).toEqual([]);
    });

    it.each([
      ['two answers to an open ticket', 'OPEN', 'WAITING_USER', 'answer'],
      [
        'two answers that both leave it waiting for the member',
        'WAITING_USER',
        'WAITING_USER',
        'answer',
      ],
      ['two answers to a resolved ticket', 'RESOLVED', 'RESOLVED', 'answer'],
      ['an answer and a close of a resolved ticket', 'RESOLVED', 'RESOLVED', 'close'],
    ])('lets one of %s through and refuses the other', async (_case, status, next, other) => {
      const ticketId = await ticket({ status });
      const answers = await overlapping(ticketId, [
        () => reply(ticketId, next),
        () =>
          other === 'close' ? resolve(ticketId, 'CLOSED', owner) : reply(ticketId, next, owner),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      const refused = answers.find((answer) => answer.status === 409);
      expect(refused?.body).toMatchObject({ error: { code: 'conflict' } });

      const won = answers.find((answer) => answer.status === 200)!.body as { status: string };
      expect((await row(ticketId)).status).toBe(won.status);
      expect(await audits(ticketId)).toHaveLength(1);
      expect(await notifications(ticketId)).toHaveLength(1);
      expect(await operatorMessages(ticketId)).toHaveLength(won.status === 'CLOSED' ? 0 : 1);
    });
  });
});
