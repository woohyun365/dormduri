import { randomUUID } from 'node:crypto';
import type { Prisma } from '@repo/database/client';
import {
  backofficeAppealDecisionResponseSchema,
  backofficeAppealDetailResponseSchema,
  backofficeAppealQueueResponseSchema,
  backofficeMailedAppealResponseSchema,
  backofficeUserSanctionsResponseSchema,
  nicknameEnforceResponseSchema,
  type BackofficeAppealDecisionRequest,
  type BackofficeMailedAppealRequest,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  reauthenticate,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';
import { reportData, type ReportData } from '../support/report-data.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const SUBJECT = 'private subject';
const MEMBER_TEXT = 'private appeal of the member';
const ANSWER = 'what the member reads';
const WHY = 'why the operator decided so';

type Decision = BackofficeAppealDecisionRequest['decision'];

const CHANGE = {
  kind: 'WARNING',
  severity: 'MINOR',
  reason: 'THREAT',
  stepOverrideReason: 'why another step',
} as const;

/**
 * Appeals against real PostgreSQL as `dormduri_backoffice` with the grant table applied (README §17): the open ones, one
 * with its measure, and decisions that write the audit row, the measure, the ticket and the notifications together.
 */
describe('backoffice appeals', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ReportData;
  let support: RegisteredOperator;
  let second: RegisteredOperator;
  let editor: RegisteredOperator;

  const get = (path: string, operator = support) => test.http.get(path).set(bearer(operator.token));
  const appealOf = (ticketId: string) =>
    data.db.supportTicket.findUniqueOrThrow({ where: { id: ticketId } });
  const decide = async (
    ticketId: string,
    decision: Decision,
    { operator = support, seenAt }: { operator?: RegisteredOperator; seenAt?: Date } = {},
  ) =>
    test.http
      .post(`/appeals/${ticketId}/decision`)
      .set(bearer(operator.token))
      .send({
        decision,
        message: ANSWER,
        expectedStatusChangedAt: (
          seenAt ?? (await appealOf(ticketId)).statusChangedAt
        ).toISOString(),
        ...(decision === 'REVOKED' ? { reason: WHY } : {}),
        ...(decision === 'CHANGED' ? { reason: WHY, measure: CHANGE } : {}),
      });
  const decided = async (ticketId: string, decision: Decision) => {
    const response = await decide(ticketId, decision);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return backofficeAppealDecisionResponseSchema.parse(response.body);
  };
  const detail = async (ticketId: string) =>
    backofficeAppealDetailResponseSchema.parse(
      (await get(`/appeals/${ticketId}`).expect(200)).body,
    );

  const appeal = async (
    requesterUserId: string,
    values: Partial<Prisma.SupportTicketUncheckedCreateInput> = {},
  ): Promise<string> => {
    const at = (values.createdAt as Date | undefined) ?? new Date(Date.now() - DAY_MS);
    const { id } = await data.db.supportTicket.create({
      data: {
        id: randomUUID(),
        requesterUserId,
        category: 'APPEAL',
        appealCategory: 'SANCTION',
        subject: SUBJECT,
        lastMessageAt: at,
        statusChangedAt: at,
        ...values,
        createdAt: at,
        messages: {
          create: { senderType: 'USER', senderUserId: requesterUserId, body: MEMBER_TEXT },
        },
      },
    });
    return id;
  };
  /** A suspended member and their appeal against the suspension. */
  const suspension = async () => {
    const userId = await data.member();
    const startsAt = new Date(Date.now() - DAY_MS);
    const endsAt = new Date(startsAt.getTime() + 30 * DAY_MS);
    const sanctionId = await data.sanction(userId, {
      kind: 'SUSPENSION',
      severity: 'MAJOR',
      reason: 'THREAT',
      createdAt: startsAt,
      endsAt,
    });
    await data.db.userAccount.update({
      where: { id: userId },
      data: { status: 'SUSPENDED', suspendedUntil: endsAt },
    });
    const ticketId = await appeal(userId, { relatedEntityId: `sanction.${sanctionId}` });
    return { userId, sanctionId, ticketId };
  };
  const hiddenIntro = async (status: 'HIDDEN' | 'DELETED' = 'HIDDEN') => {
    const { userId, participantId } = await data.participant(
      await data.member(),
      await data.season(),
      'an intro',
    );
    const hiddenAt = new Date(Date.now() - DAY_MS);
    const { id: measureId } = await data.db.contentMeasure.create({
      data: {
        targetUserId: userId,
        targetType: 'SEASON_PROFILE_INTRO',
        targetId: participantId,
        reason: 'OTHER',
        status,
        closedAt: status === 'DELETED' ? new Date() : null,
        hiddenAt,
        deletionDueAt: new Date(hiddenAt.getTime() + 30 * DAY_MS),
        operatorAuditEventId: randomUUID(),
        createdAt: hiddenAt,
      },
    });
    await data.db.seasonParticipantProfile.update({
      where: { participantId },
      data: { introHiddenAt: hiddenAt },
    });
    const ticketId = await appeal(userId, {
      appealCategory: 'TEMPORARY_RESTRICTION',
      relatedEntityId: `content-measure.${measureId}`,
    });
    return { userId, participantId, measureId, ticketId };
  };
  const nickname = (userId: string, value: string) =>
    data.db.userDisplayIdentity.create({
      data: {
        userId,
        nickname: value,
        nicknameNormalized: value.toLowerCase(),
        nicknameChangedAt: new Date(),
      },
    });
  const nicknameOf = async (userId: string) =>
    (await data.db.userDisplayIdentity.findUniqueOrThrow({ where: { userId } })).nickname;
  /** A member whose nickname an operator replaced, and their appeal against it. */
  const renamed = async (expectedNickname: string) => {
    const userId = await data.member();
    await nickname(userId, expectedNickname);
    const response = await test.http
      .post(`/users/${userId}/nickname/enforce`)
      .set(bearer(support.token))
      .send({ expectedNickname, reason: 'REPORT_REVIEW', category: 'HATE_OR_DISCRIMINATION' });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const { contentMeasureId: measureId } = nicknameEnforceResponseSchema.parse(response.body);
    const ticketId = await appeal(userId, {
      appealCategory: 'TEMPORARY_RESTRICTION',
      relatedEntityId: `content-measure.${measureId}`,
    });
    return { userId, measureId, ticketId };
  };
  const sanctionRow = (id: string) => data.db.sanction.findUniqueOrThrow({ where: { id } });
  const audits = (ticketId: string) =>
    data.db.adminAuditEvent.findMany({
      where: { targetId: ticketId, action: 'APPEAL_DECIDE' },
    });
  const notices = async (recipientUserId: string) =>
    (
      await data.db.userNotification.findMany({
        where: { recipientUserId },
        orderBy: { kind: 'asc' },
        include: { mailOutboxEvent: true },
      })
    ).map(({ kind, targetId, payload, mailOutboxEvent }) => ({
      kind,
      targetId,
      payload,
      mailed: mailOutboxEvent !== null,
    }));
  /** Everything a refused decision must leave as it was. */
  const written = async (ticketId: string, userId: string) => ({
    ticket: await appealOf(ticketId),
    messages: await data.db.supportTicketMessage.count({ where: { ticketId } }),
    sanctions: await data.db.sanction.findMany({ where: { targetUserId: userId } }),
    account: await data.db.userAccount.findUniqueOrThrow({ where: { id: userId } }),
    audits: await audits(ticketId),
    notices: await notices(userId),
  });

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_appeals');
    data = reportData(sandbox);
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    second = await inviteOperator(test, owner, 'second@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    for (const [{ accountId }, role] of [
      [support, 'SUPPORT_OPERATOR'],
      [second, 'SUPPORT_OPERATOR'],
      [editor, 'CONTENT_EDITOR'],
    ] as const) {
      await data.db.adminRoleAssignment.create({ data: { id: randomUUID(), accountId, role } });
    }
    await reauthenticate(test, support);
    await reauthenticate(test, second);
  });

  beforeEach(async () => {
    await data.db.supportTicket.deleteMany();
  });

  afterAll(async () => {
    await test?.close();
    await data?.close();
    await sandbox?.cleanup();
  });

  it('opens no route to a role without the appeal permission', async () => {
    const { ticketId, userId } = await suspension();
    const before = await written(ticketId, userId);
    await get('/appeals', editor).expect(403);
    await get(`/appeals/${ticketId}`, editor).expect(403);
    expect((await decide(ticketId, 'UPHELD', { operator: editor })).status).toBe(403);
    expect(await written(ticketId, userId)).toEqual(before);
  });

  it('asks for a passkey before a decision that changes the measure, and not to uphold it', async () => {
    const { ticketId } = await suspension();
    await data.db.adminSession.updateMany({
      where: { accountId: second.accountId },
      data: { reauthenticatedAt: null },
    });
    for (const decision of ['REVOKED', 'CHANGED'] as const) {
      const refused = await decide(ticketId, decision, { operator: second });
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('reauthentication_required');
    }
    expect((await decide(ticketId, 'UPHELD', { operator: second })).status).toBe(200);
    await reauthenticate(test, second);
  });

  it('restores a hidden text without a passkey, as the direct restoration does', async () => {
    const { ticketId, measureId } = await hiddenIntro();
    await data.db.adminSession.updateMany({
      where: { accountId: second.accountId },
      data: { reauthenticatedAt: null },
    });
    const response = await decide(ticketId, 'REVOKED', { operator: second });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expect(
      await data.db.contentMeasure.findUniqueOrThrow({ where: { id: measureId } }),
    ).toMatchObject({ status: 'RESTORED' });
    await reauthenticate(test, second);
  });

  describe('queue', () => {
    const queue = async (search = '') =>
      backofficeAppealQueueResponseSchema.parse((await get(`/appeals${search}`).expect(200)).body);

    it('shows the open appeals, the earliest deadline first, without the text or the requester', async () => {
      const member = await data.member();
      const daysAgo = (days: number) => ({ createdAt: new Date(Date.now() - days * DAY_MS) });
      const recent = await appeal(member, daysAgo(1));
      const overdue = await appeal(member, { ...daysAgo(9), status: 'WAITING_USER' });
      const report = await appeal(member, { ...daysAgo(3), appealCategory: 'REPORT_RESULT' });
      await appeal(member, { ...daysAgo(5), status: 'CLOSED' });
      await appeal(member, { ...daysAgo(5), category: 'ACCOUNT', appealCategory: null });

      const response = await get('/appeals').expect(200);
      const { items } = backofficeAppealQueueResponseSchema.parse(response.body);
      expect(items.map(({ id }) => id)).toEqual([overdue, report, recent]);
      expect(Date.parse(items[0]!.dueAt) - Date.parse(items[0]!.createdAt)).toBe(7 * DAY_MS);
      expect(response.text).not.toMatch(/private/u);
      expect(response.text).not.toContain(member);
    });

    it('pages without a gap or a repeat across equal times, and refuses a cursor it did not write', async () => {
      const member = await data.member();
      const createdAt = new Date('2026-12-01T00:00:00Z');
      const created: string[] = [];
      for (let index = 0; index < 5; index += 1) created.push(await appeal(member, { createdAt }));

      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page = await queue(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.items.map(({ id }) => id));
        cursor = page.pageInfo.nextCursor;
      } while (cursor);
      expect(seen).toEqual([...created].sort());
      await get('/appeals?cursor=forged').expect(400);
    });
  });

  describe('detail', () => {
    it('shows the thread and the measure as the member record does, and records the view', async () => {
      const { ticketId, userId, sanctionId } = await suspension();

      const shown = await detail(ticketId);

      expect(shown).toMatchObject({
        appeal: { id: ticketId, subject: SUBJECT, requesterUserId: userId, decision: null },
        messages: [{ senderType: 'USER', body: MEMBER_TEXT }],
        reportId: null,
        measure: { record: 'SANCTION', id: sanctionId, state: 'ACTIVE', reason: 'THREAT' },
        withdrawn: false,
      });
      expect(
        await data.db.adminAuditEvent.findMany({
          where: { targetId: ticketId },
          select: { action: true, actorAccountId: true, metadata: true },
        }),
      ).toEqual([
        {
          action: 'TARGET_VIEW',
          actorAccountId: support.accountId,
          metadata: { purpose: 'APPEAL_REVIEW' },
        },
      ]);
    });

    it('names the report of an appeal against a report result, which is not decided here', async () => {
      const userId = await data.member();
      const reportId = await data.report({ reporterUserId: userId });
      const ticketId = await appeal(userId, {
        appealCategory: 'REPORT_RESULT',
        relatedEntityId: reportId,
      });
      expect(await detail(ticketId)).toMatchObject({ reportId, measure: null });
      expect((await decide(ticketId, 'UPHELD')).status).toBe(409);
    });

    it('answers not_found for a missing ticket and for one that is no appeal, and records no view', async () => {
      const other = await appeal(await data.member(), {
        category: 'ACCOUNT',
        appealCategory: null,
      });
      for (const id of [randomUUID(), other]) {
        await get(`/appeals/${id}`).expect(404);
        expect(await data.db.adminAuditEvent.count({ where: { targetId: id } })).toBe(0);
      }
      expect((await decide(other, 'UPHELD')).status).toBe(404);
      expect(await audits(other)).toEqual([]);
    });
  });

  describe('decision', () => {
    it('upholds a measure: the appeal closes with the answer, and the measure stays', async () => {
      const { ticketId, userId, sanctionId } = await suspension();
      const before = await sanctionRow(sanctionId);

      const answer = await decided(ticketId, 'UPHELD');

      const [audit, ...more] = await audits(ticketId);
      expect(more).toEqual([]);
      expect(audit).toMatchObject({
        targetType: 'SUPPORT_TICKET',
        actorAccountId: support.accountId,
        metadata: { decision: 'UPHELD' },
      });
      const ticket = await appealOf(ticketId);
      expect(ticket).toMatchObject({
        status: 'CLOSED',
        appealOutcome: 'UPHELD',
        appealAuditEventId: audit!.id,
      });
      expect(ticket.closedAt).toEqual(ticket.appealDecidedAt);
      expect(answer).toMatchObject({
        ticketId,
        closedAt: ticket.closedAt!.toISOString(),
        statusChangedAt: ticket.statusChangedAt.toISOString(),
        decision: { outcome: 'UPHELD' },
        measure: { id: sanctionId, state: 'ACTIVE' },
      });
      expect(await sanctionRow(sanctionId)).toEqual(before);
      expect((await detail(ticketId)).messages.at(-1)).toMatchObject({
        senderType: 'OPERATOR',
        body: ANSWER,
      });
      const told = await notices(userId);
      expect(told).toMatchObject([
        {
          kind: 'SUPPORT_APPEAL_RESOLVED',
          targetId: ticketId,
          payload: { outcome: 'UPHELD' },
          mailed: true,
        },
      ]);
      expect(JSON.stringify([audit, told])).not.toMatch(/private|what the member reads/u);
      // The mail row waits with the id of the notification only.
      expect(
        await data.db.notificationMailOutboxEvent.findMany({
          where: { notification: { targetId: ticketId } },
        }),
      ).toEqual([
        {
          id: expect.any(String),
          notificationId: expect.any(String),
          sendAttempts: 0,
          availableAt: expect.any(Date),
          lockedAt: null,
          lockedBy: null,
          createdAt: expect.any(Date),
        },
      ]);
    });

    it('takes a suspension back: the account opens again and the member hears of it once', async () => {
      const { ticketId, userId, sanctionId } = await suspension();

      const { measure } = await decided(ticketId, 'REVOKED');

      const [audit] = await audits(ticketId);
      expect(measure).toMatchObject({ id: sanctionId, state: 'REVOKED' });
      expect(await sanctionRow(sanctionId)).toMatchObject({
        revokeReason: WHY,
        revokeAuditEventId: audit!.id,
      });
      expect(await data.db.userAccount.findUniqueOrThrow({ where: { id: userId } })).toMatchObject({
        status: 'ACTIVE',
        suspendedUntil: null,
      });
      const told = await notices(userId);
      expect(told.map(({ kind, payload }) => [kind, payload])).toEqual([
        ['SUPPORT_APPEAL_RESOLVED', expect.objectContaining({ outcome: 'REVOKED' })],
      ]);
      expect(JSON.stringify(told)).not.toContain(WHY);
    });

    it('shows a hidden text again, and puts no sanction in its place', async () => {
      const { ticketId, participantId, measureId } = await hiddenIntro();
      expect((await decide(ticketId, 'CHANGED')).status).toBe(409);
      expect((await appealOf(ticketId)).status).toBe('OPEN');

      const { measure } = await decided(ticketId, 'REVOKED');

      expect(measure).toMatchObject({ id: measureId, state: 'RESTORED' });
      expect(
        await data.db.seasonParticipantProfile.findUniqueOrThrow({ where: { participantId } }),
      ).toMatchObject({ intro: 'an intro', introHiddenAt: null });
    });

    it('puts a replaced nickname back, and says so when another member has taken it', async () => {
      const [first, second] = [await renamed('Appealone'), await renamed('Appealtwo')];

      const restored = await decided(first.ticketId, 'REVOKED');

      expect(restored).toMatchObject({
        measure: { id: first.measureId, state: 'RESTORED' },
        nicknameRestore: 'RESTORED',
      });
      expect(await nicknameOf(first.userId)).toBe('Appealone');
      expect((await notices(first.userId)).map(({ kind, payload }) => [kind, payload])).toEqual(
        expect.arrayContaining([
          ['SUPPORT_APPEAL_RESOLVED', expect.objectContaining({ outcome: 'REVOKED' })],
          ['NICKNAME_RESTORED', expect.objectContaining({ nickname: 'RESTORED' })],
        ]),
      );

      await nickname(await data.member(), 'Appealtwo');
      const kept = await decided(second.ticketId, 'REVOKED');

      expect(kept.nicknameRestore).toBe('KEPT_ORIGINAL_TAKEN');
      expect(await nicknameOf(second.userId)).toMatch(/^회원\d{6}$/u);
    });

    it('puts another measure in the place of a suspension, which names the decision it came from', async () => {
      const { ticketId, userId, sanctionId } = await suspension();

      const { measure } = await decided(ticketId, 'CHANGED');

      const ticket = await appealOf(ticketId);
      const next = await data.db.sanction.findFirstOrThrow({
        where: { targetUserId: userId, id: { not: sanctionId } },
      });
      expect(measure).toMatchObject({ id: sanctionId, state: 'REPLACED' });
      expect(await sanctionRow(sanctionId)).toMatchObject({ replacedBySanctionId: next.id });
      expect(ticket.appealOutcome).toBe('CHANGED');
      expect(next.operatorAuditEventId).toBe(ticket.appealAuditEventId);
      expect((await audits(ticketId))[0]!.metadata).toEqual({
        decision: 'CHANGED',
        sanction: 'WARNING',
        severity: 'MINOR',
        category: 'THREAT',
      });
      expect((await notices(userId)).map(({ kind, targetId }) => [kind, targetId])).toEqual([
        ['ENFORCEMENT_APPLIED', `sanction.${next.id}`],
        ['SUPPORT_APPEAL_RESOLVED', ticketId],
      ]);
    });

    it.each([
      ['taken back', 'revoke', 'REVOKED'],
      ['replaced', 'replace', 'CHANGED'],
    ] as const)(
      'ends an appeal whose measure was %s before with that outcome only',
      async (_name, command, outcome) => {
        const { ticketId, userId, sanctionId } = await suspension();
        expect((await decide(ticketId, 'ALREADY_CLOSED')).status).toBe(409);
        await test.http
          .post(`/sanctions/${sanctionId}/${command}`)
          .set(bearer(support.token))
          .send({ reason: WHY, ...(command === 'replace' ? { measure: CHANGE } : {}) })
          .expect(200);
        const before = await written(ticketId, userId);
        for (const decision of ['UPHELD', 'REVOKED', 'CHANGED'] as const) {
          expect((await decide(ticketId, decision)).status, decision).toBe(409);
        }
        expect(await written(ticketId, userId)).toEqual(before);

        const answer = await decided(ticketId, 'ALREADY_CLOSED');

        expect(answer.decision.outcome).toBe(outcome);
        expect((await written(ticketId, userId)).sanctions).toEqual(before.sanctions);
      },
    );

    it('can only uphold a measure whose text is deleted or whose record is gone', async () => {
      const { ticketId: deleted } = await hiddenIntro('DELETED');
      const { ticketId: erased, sanctionId } = await suspension();
      await data.db.sanction.delete({ where: { id: sanctionId } });
      for (const ticketId of [deleted, erased]) {
        expect((await decide(ticketId, 'REVOKED')).status).toBe(409);
        expect((await decided(ticketId, 'UPHELD')).decision.outcome).toBe('UPHELD');
      }
    });

    it('refuses a decision on an appeal that moved after the operator read it, and writes nothing', async () => {
      const { ticketId, userId } = await suspension();
      const seenAt = (await appealOf(ticketId)).statusChangedAt;
      await data.db.supportTicket.update({
        where: { id: ticketId },
        data: { status: 'WAITING_OPERATOR', statusChangedAt: new Date() },
      });
      const before = await written(ticketId, userId);
      for (const decision of ['UPHELD', 'REVOKED', 'CHANGED'] as const) {
        expect((await decide(ticketId, decision, { seenAt })).status, decision).toBe(409);
      }
      expect(await written(ticketId, userId)).toEqual(before);
    });

    it('lets one of two operators decide at the same time, and never both', async () => {
      const { ticketId, userId, sanctionId } = await suspension();
      const seenAt = (await appealOf(ticketId)).statusChangedAt;

      const answers = await Promise.all([
        decide(ticketId, 'REVOKED', { seenAt }),
        decide(ticketId, 'UPHELD', { seenAt, operator: second }),
      ]);

      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
      const { appealOutcome } = await appealOf(ticketId);
      expect((await sanctionRow(sanctionId)).revokedAt !== null).toBe(appealOutcome === 'REVOKED');
      expect(await audits(ticketId)).toHaveLength(1);
      expect(await notices(userId)).toHaveLength(1);
      expect(await data.db.supportTicketMessage.count({ where: { ticketId } })).toBe(2);
    });

    it('decides the appeal of a member who has withdrawn without telling them', async () => {
      const { ticketId, userId } = await suspension();
      await data.db.userAccount.update({ where: { id: userId }, data: { deletedAt: new Date() } });
      expect(await detail(ticketId)).toMatchObject({ withdrawn: true, participation: null });
      expect((await decide(ticketId, 'CHANGED')).status).toBe(409);
      await decided(ticketId, 'UPHELD');
      expect(await notices(userId)).toEqual([]);
    });
  });

  describe('an appeal the member sent by mail', () => {
    type Measure = BackofficeMailedAppealRequest['measure'];

    const record = (userId: string, measure: Measure, values: object = {}, operator = support) =>
      test.http
        .post('/appeals')
        .set(bearer(operator.token))
        .send({
          userId,
          measure,
          email: `${userId}@school.test`,
          subject: SUBJECT,
          body: MEMBER_TEXT,
          ...values,
        });
    const suspended = async () => {
      const { userId, sanctionId, ticketId } = await suspension();
      await data.db.supportTicket.delete({ where: { id: ticketId } });
      return { userId, measure: { record: 'SANCTION', id: sanctionId } as const };
    };
    const recorded = async (userId: string, measure: Measure, values: object = {}) => {
      const response = await record(userId, measure, values);
      expect(response.status, JSON.stringify(response.body)).toBe(200);
      return backofficeMailedAppealResponseSchema.parse(response.body).ticketId;
    };
    const appealed = async (userId: string) =>
      backofficeUserSanctionsResponseSchema.parse(
        (await get(`/users/${userId}/sanctions?purpose=SUPPORT_HANDLING`).expect(200)).body,
      ).appealed;
    /** Everything a refused one must leave as it was. */
    const nothingWritten = async (userId: string) => {
      expect(await data.db.supportTicket.count({ where: { requesterUserId: userId } })).toBe(0);
      expect(await notices(userId)).toEqual([]);
    };

    it('stands in the queue as the words of the member, names the operator in the audit and tells the member', async () => {
      const { userId, measure } = await suspended();
      expect(await appealed(userId)).toEqual([]);

      const ticketId = await recorded(userId, measure, {
        email: ` ${userId.toUpperCase()}@School.test `,
      });

      const [audit, ...others] = await data.db.adminAuditEvent.findMany({
        where: { targetId: ticketId },
      });
      expect(others).toEqual([]);
      expect(audit).toMatchObject({
        action: 'APPEAL_RECORD',
        targetType: 'SUPPORT_TICKET',
        actorAccountId: support.accountId,
        result: 'SUCCEEDED',
      });
      expect(JSON.stringify(audit)).not.toMatch(/school\.test|private/iu);
      expect(await appealOf(ticketId)).toMatchObject({
        requesterUserId: userId,
        category: 'APPEAL',
        appealCategory: 'SANCTION',
        relatedEntityId: `sanction.${measure.id}`,
        subject: SUBJECT,
        status: 'OPEN',
        emailReplyConsent: false,
      });
      expect(await data.db.supportTicketMessage.findMany({ where: { ticketId } })).toMatchObject([
        {
          senderType: 'USER',
          senderUserId: userId,
          body: MEMBER_TEXT,
          operatorAuditEventId: audit!.id,
        },
      ]);
      expect(await notices(userId)).toMatchObject([
        { kind: 'SUPPORT_TICKET_CREATED', targetId: ticketId },
      ]);
      const queue = backofficeAppealQueueResponseSchema.parse(
        (await get('/appeals').expect(200)).body,
      );
      expect(queue.items.map(({ id }) => id)).toEqual([ticketId]);
      expect(await appealed(userId)).toEqual([{ measureId: measure.id, ticketId }]);
      expect((await detail(ticketId)).messages).toMatchObject([
        { senderType: 'USER', operatorDisplayName: null, body: MEMBER_TEXT },
      ]);
      expect((await decided(ticketId, 'REVOKED')).decision.outcome).toBe('REVOKED');
    });

    it('is about a hidden text as well', async () => {
      const { userId, measureId, ticketId: sent } = await hiddenIntro();
      await data.db.supportTicket.delete({ where: { id: sent } });
      const ticketId = await recorded(userId, { record: 'CONTENT_MEASURE', id: measureId });
      expect(await appealOf(ticketId)).toMatchObject({
        appealCategory: 'TEMPORARY_RESTRICTION',
        relatedEntityId: `content-measure.${measureId}`,
      });
    });

    it('is refused when it came from another address than the school email, or from a member who withdrew', async () => {
      const { userId, measure } = await suspended();
      expect((await record(userId, measure, { email: 'other@school.test' })).status).toBe(409);
      await data.db.userAccount.update({ where: { id: userId }, data: { deletedAt: new Date() } });
      expect((await record(userId, measure)).status).toBe(409);
      await nothingWritten(userId);
    });

    it('is refused for a measure that is not on the member', async () => {
      const { userId, measure } = await suspended();
      const other = await suspended();
      expect((await record(other.userId, measure)).status).toBe(404);
      expect((await record(userId, { ...measure, record: 'CONTENT_MEASURE' })).status).toBe(404);
      expect((await record(randomUUID(), measure)).status).toBe(404);
      await nothingWritten(userId);
      await nothingWritten(other.userId);
    });

    it('is taken once for a measure, and not for one that came from the decision on an appeal', async () => {
      const { userId, sanctionId, ticketId } = await suspension();
      const measure = { record: 'SANCTION', id: sanctionId } as const;
      expect((await record(userId, measure)).status).toBe(409);
      await decided(ticketId, 'CHANGED');
      const { id } = await data.db.sanction.findFirstOrThrow({
        where: { targetUserId: userId, id: { not: sanctionId } },
      });
      expect((await record(userId, { ...measure, id })).status).toBe(409);
      expect(await appealed(userId)).toHaveLength(2);
      expect(await appealed(userId)).toEqual(
        expect.arrayContaining([
          { measureId: sanctionId, ticketId },
          { measureId: id, ticketId: null },
        ]),
      );
    });

    it('is written down by one of two operators at the same time, and never by both', async () => {
      const { userId, measure } = await suspended();
      const answers = await Promise.all([
        record(userId, measure),
        record(userId, measure, {}, second),
      ]);
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(await data.db.supportTicket.count({ where: { requesterUserId: userId } })).toBe(1);
      expect(await notices(userId)).toHaveLength(1);
    });

    it('is closed to a role without the appeal permission', async () => {
      const { userId, measure } = await suspended();
      expect((await record(userId, measure, {}, editor)).status).toBe(403);
      await nothingWritten(userId);
    });
  });
});
