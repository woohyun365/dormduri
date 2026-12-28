import { randomUUID } from 'node:crypto';
import { accountSessionEndChannel } from '@repo/account-data-access';
import {
  backofficeReportCommandResponseSchema,
  type BackofficeReportDecisionRequest,
} from '@repo/shared/backoffice';
import type { Notification } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { reportData, type Participation, type ReportData } from '../support/report-data.js';
import { DueContentDeletions } from '#safety/reports/due-content-deletions.js';
import { EndedSuspensions } from '#safety/reports/ended-suspensions.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const OVERRIDE_REASON = 'private reason of the operator';

type Action = Extract<BackofficeReportDecisionRequest, { resolution: 'ACTION_TAKEN' }>;
type Sanction = NonNullable<Action['sanction']>;

const step = (
  kind: 'WARNING' | 'SUSPENSION' | 'PERMANENT_BAN',
  severity: 'MINOR' | 'MAJOR' | 'CRITICAL',
) => ({ kind, severity, stepOverrideReason: OVERRIDE_REASON }) as const satisfies Sanction;
const action = (sanction: Sanction | null, more: Partial<Action> = {}): Action => ({
  resolution: 'ACTION_TAKEN',
  reason: 'OTHER',
  sanction,
  hideReportedText: false,
  ...more,
});

/**
 * The decision that closes a report and the two jobs that end what it started, against real PostgreSQL as
 * `dormduri_backoffice` with the grant table applied (README §15).
 */
describe('backoffice report decisions', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ReportData;
  let support: RegisteredOperator;
  let seasonId: string;

  const post = (path: string, body: object) =>
    test.http.post(path).set(bearer(support.token)).send(body);
  const decide = (reportId: string, decision: BackofficeReportDecisionRequest) =>
    post(`/reports/${reportId}/decision`, decision);
  const act = async (reportId: string, decision: BackofficeReportDecisionRequest) => {
    const response = await decide(reportId, decision);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return backofficeReportCommandResponseSchema.parse(response.body);
  };
  const participant = async (intro = 'the reported intro') =>
    data.participant(await data.member(), seasonId, intro);
  const reportOn = async (target: Participation) => {
    const reporterUserId = await data.member();
    return {
      reporterUserId,
      reportId: await data.profileReport(reporterUserId, target, seasonId),
    };
  };
  const withdraw = (userId: string) =>
    data.db.userAccount.update({ where: { id: userId }, data: { deletedAt: new Date() } });
  const account = (id: string) =>
    data.db.userAccount.findUniqueOrThrow({
      where: { id },
      select: { status: true, suspendedUntil: true },
    });
  const participation = ({ participantId }: Participation) =>
    data.db.seasonParticipant.findUniqueOrThrow({
      where: { id: participantId },
      select: { hiddenByAdminAt: true, hiddenReasonCode: true, deactivatedAt: true },
    });
  const changes = (userId: string) =>
    data.db.accountChangeEvent.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } });
  const notificationsOf = (recipientUserId: string) =>
    data.db.userNotification.findMany({
      where: { recipientUserId },
      orderBy: { createdAt: 'asc' },
      include: { outboxEvent: true, mailOutboxEvent: true },
    });
  /** Every row a decision may write about a report and its members. */
  const written = async (reportId: string, target: Participation, reporterUserId: string) => ({
    report: await data.db.reportCase.findUniqueOrThrow({
      where: { id: reportId },
      select: { status: true, closedAt: true, resolution: true },
    }),
    events: await data.db.reportCaseEvent.count({ where: { reportCaseId: reportId } }),
    sanctions: await data.db.sanction.count({ where: { targetUserId: target.userId } }),
    measures: await data.db.contentMeasure.count({ where: { targetUserId: target.userId } }),
    holds: await data.db.participantVisibilityHold.count({
      where: { participantId: target.participantId },
    }),
    account: await account(target.userId),
    participation: await participation(target),
    changes: (await changes(target.userId)).length,
    requests: await data.db.safetyRetentionRequest.count({ where: { reportCaseId: reportId } }),
    audits: await data.db.adminAuditEvent.count({ where: { targetId: reportId } }),
    notifications: [
      (await notificationsOf(target.userId)).length,
      (await notificationsOf(reporterUserId)).length,
    ],
  });

  /** The payloads that reach the session end channel of this schema while `work` runs. */
  const signalsDuring = async (work: () => Promise<unknown>): Promise<string[]> => {
    const channel = accountSessionEndChannel(sandbox.schema);
    const payloads: string[] = [];
    const listen = (message: Notification) => {
      if (message.channel === channel) payloads.push(message.payload ?? '');
    };
    sandbox.admin.on('notification', listen);
    await sandbox.admin.query(`LISTEN "${channel}"`);
    try {
      await work();
      // The server sends pending notifications before the answer of the next statement.
      await sandbox.admin.query('SELECT 1');
    } finally {
      await sandbox.admin.query(`UNLISTEN "${channel}"`);
      sandbox.admin.off('notification', listen);
    }
    return payloads;
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_report_decisions');
    data = reportData(sandbox);
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    await data.db.adminRoleAssignment.create({
      data: { id: randomUUID(), accountId: support.accountId, role: 'SUPPORT_OPERATOR' },
    });
    await reauthenticate(test, support);
    seasonId = await data.season();
  });

  afterAll(async () => {
    await test?.close();
    await data?.close();
    await sandbox?.cleanup();
  });

  it.each(['DISMISSED', 'NO_ACTION'] as const)(
    'closes a report as %s and tells the reporter only that nothing was done',
    async (resolution) => {
      const target = await participant();
      const { reportId, reporterUserId } = await reportOn(target);

      const body = await act(reportId, { resolution });

      expect(body).toMatchObject({
        reportId,
        status: 'RESOLVED',
        resolution,
        reviewStartedAt: null,
      });
      expect(await written(reportId, target, reporterUserId)).toMatchObject({
        report: { status: 'RESOLVED', resolution, closedAt: new Date(body.closedAt!) },
        events: 1,
        sanctions: 0,
        measures: 0,
        holds: 0,
        account: { status: 'ACTIVE', suspendedUntil: null },
        requests: 0,
        audits: 1,
        notifications: [0, 1],
      });
      const [notice] = await notificationsOf(reporterUserId);
      expect(notice).toMatchObject({
        kind: 'REPORT_RESOLVED',
        actorType: 'OPERATOR',
        actorUserId: null,
        targetType: 'REPORT',
        targetId: reportId,
        payload: { status: 'RESOLVED', outcome: 'NO_ACTION', occurredAt: body.closedAt },
        mailOutboxEvent: null,
      });
      expect(notice!.outboxEvent).not.toBeNull();
    },
  );

  // The member's page marks its notifications read up to these times (notification-inbox.md NI-R19).
  it('stamps the notifications with the times the report and the measure show', async () => {
    const target = await participant();
    const { reportId, reporterUserId } = await reportOn(target);
    const body = await act(reportId, action(step('WARNING', 'MINOR')));

    const [resolved] = await notificationsOf(reporterUserId);
    expect(resolved).toMatchObject({
      kind: 'REPORT_RESOLVED',
      createdAt: new Date(body.closedAt!),
    });
    const sanction = await data.db.sanction.findFirstOrThrow({
      where: { targetUserId: target.userId },
    });
    expect(await notificationsOf(target.userId)).toMatchObject([
      {
        kind: 'ENFORCEMENT_APPLIED',
        targetId: `sanction.${sanction.id}`,
        createdAt: sanction.createdAt,
      },
    ]);
  });

  it('suspends the reported member and records every part of it together', async () => {
    const target = await participant();
    const session = await data.db.authSession.create({
      data: { userId: target.userId, expiresAt: new Date(Date.now() + DAY_MS) },
    });
    const { reportId, reporterUserId } = await reportOn(target);

    let closedAt = '';
    const signals = await signalsDuring(async () => {
      closedAt = (await act(reportId, action(step('SUSPENSION', 'MINOR'), { reason: 'THREAT' })))
        .closedAt!;
    });

    const until = new Date(new Date(closedAt).getTime() + 7 * DAY_MS);
    const audit = await data.db.adminAuditEvent.findFirstOrThrow({ where: { targetId: reportId } });
    expect(audit).toMatchObject({
      action: 'REPORT_DECIDE',
      actorAccountId: support.accountId,
      targetType: 'REPORT_CASE',
      reason: null,
      metadata: {
        resolution: 'ACTION_TAKEN',
        category: 'THREAT',
        sanction: 'SUSPENSION',
        severity: 'MINOR',
        hideReportedText: false,
      },
    });
    const sanction = await data.db.sanction.findFirstOrThrow({
      where: { targetUserId: target.userId },
    });
    expect(sanction).toMatchObject({
      kind: 'SUSPENSION',
      severity: 'MINOR',
      reason: 'THREAT',
      reportCaseId: reportId,
      seasonId,
      participantId: null,
      startsAt: new Date(closedAt),
      endsAt: until,
      stepOverrideReason: OVERRIDE_REASON,
      operatorAuditEventId: audit.id,
    });
    expect(await account(target.userId)).toEqual({ status: 'SUSPENDED', suspendedUntil: until });
    expect(await participation(target)).toEqual({
      hiddenByAdminAt: new Date(closedAt),
      hiddenReasonCode: 'POLICY_VIOLATION',
      deactivatedAt: null,
    });
    expect(await changes(target.userId)).toEqual([
      expect.objectContaining({
        type: 'ACCOUNT_SUSPENDED',
        actorType: 'ADMIN',
        reason: null,
        metadata: null,
        operatorAuditEventId: audit.id,
      }),
    ]);
    // The session row stays; the signal closes the open connections of the member and names nobody else.
    expect(signals.map((payload) => JSON.parse(payload) as unknown)).toEqual([
      { userIds: [target.userId] },
    ]);
    expect(
      await data.db.authSession.findUniqueOrThrow({ where: { id: session.id } }),
    ).toMatchObject({ revokedAt: null, expiresAt: session.expiresAt });

    const [notice, ...more] = await notificationsOf(target.userId);
    expect(more).toEqual([]);
    expect(notice).toMatchObject({
      kind: 'ENFORCEMENT_APPLIED',
      targetType: 'ENFORCEMENT',
      targetId: `sanction.${sanction.id}`,
      payload: { enforcement: 'SUSPENSION', reason: 'THREAT', occurredAt: closedAt },
    });
    expect(notice!.mailOutboxEvent).not.toBeNull();
    // Neither the notice nor the audit row names the reporter, the report or the operator's own words.
    expect(JSON.stringify(notice)).not.toContain(reporterUserId);
    expect(JSON.stringify(notice)).not.toContain(reportId);
    expect(JSON.stringify(audit)).not.toContain(OVERRIDE_REASON);
    const [outcome] = await notificationsOf(reporterUserId);
    expect(outcome).toMatchObject({ payload: { outcome: 'ACTION_TAKEN' }, mailOutboxEvent: null });
    expect(JSON.stringify(outcome)).not.toContain(target.userId);
    expect(JSON.stringify(outcome!.payload)).not.toContain('SUSPENSION');
  });

  it('asks for a new reauthentication for a suspension and a permanent ban only', async () => {
    const target = await participant();
    const { reportId, reporterUserId } = await reportOn(target);
    const before = await written(reportId, target, reporterUserId);
    test.clock.advance(6 * 60 * 1_000);
    try {
      for (const kind of ['SUSPENSION', 'PERMANENT_BAN'] as const) {
        const refused = await decide(reportId, action(step(kind, 'CRITICAL'))).expect(403);
        expect(refused.body).toMatchObject({ error: { code: 'reauthentication_required' } });
      }
      expect(await written(reportId, target, reporterUserId)).toEqual(before);
      await act(reportId, action(step('WARNING', 'MINOR')));
    } finally {
      await reauthenticate(test, support);
    }
  });

  it('keeps an immediate suspension without an end and lets no shorter one shorten it', async () => {
    const target = await participant();
    await act((await reportOn(target)).reportId, action(step('SUSPENSION', 'CRITICAL')));
    expect(await account(target.userId)).toEqual({ status: 'SUSPENDED', suspendedUntil: null });

    await act((await reportOn(target)).reportId, action(step('SUSPENSION', 'MINOR')));
    expect(await account(target.userId)).toEqual({ status: 'SUSPENDED', suspendedUntil: null });
    // The account did not change, so there is one change record.
    expect((await changes(target.userId)).map(({ type }) => type)).toEqual(['ACCOUNT_SUSPENDED']);

    await act((await reportOn(target)).reportId, action(step('PERMANENT_BAN', 'CRITICAL')));
    expect(await account(target.userId)).toEqual({ status: 'BANNED', suspendedUntil: null });
    expect((await changes(target.userId)).at(-1)).toMatchObject({ type: 'ACCOUNT_BANNED' });
  });

  it('restricts the reported participation until the season ends, hidden or taken out of it', async () => {
    const [hidden, removed] = [await participant(), await participant()];
    const restriction = (participationHold: 'HIDE' | 'DEACTIVATE') =>
      action({
        kind: 'CONTENT_RESTRICTION',
        severity: 'MAJOR',
        participationHold,
        stepOverrideReason: null,
      });

    await act((await reportOn(hidden)).reportId, restriction('HIDE'));
    await act((await reportOn(removed)).reportId, restriction('DEACTIVATE'));

    expect(await participation(hidden)).toMatchObject({
      hiddenByAdminAt: expect.any(Date) as Date,
      deactivatedAt: null,
    });
    expect(await participation(removed)).toMatchObject({
      hiddenByAdminAt: null,
      deactivatedAt: expect.any(Date) as Date,
    });
    const { seasonEndDate } = await data.db.season.findUniqueOrThrow({ where: { id: seasonId } });
    expect(
      await data.db.sanction.findFirstOrThrow({ where: { targetUserId: hidden.userId } }),
    ).toMatchObject({
      participantId: hidden.participantId,
      // Midnight in Korea after the last day.
      endsAt: new Date(seasonEndDate.getTime() + 15 * 60 * 60 * 1_000),
      stepOverrideReason: null,
    });
    expect(await account(hidden.userId)).toEqual({ status: 'ACTIVE', suspendedUntil: null });
    // Not a restriction of the account, so no mail.
    expect((await notificationsOf(hidden.userId)).map((notice) => notice.mailOutboxEvent)).toEqual([
      null,
    ]);
  });

  it('refuses a content restriction once the season ended and writes nothing', async () => {
    const ended = await data.season(-2);
    const target = await data.participant(await data.member(), ended);
    const reporterUserId = await data.member();
    const reportId = await data.profileReport(reporterUserId, target, ended);
    const before = await written(reportId, target, reporterUserId);

    const refused = await decide(
      reportId,
      action({
        kind: 'CONTENT_RESTRICTION',
        severity: 'MAJOR',
        participationHold: 'HIDE',
        stepOverrideReason: null,
      }),
    ).expect(409);

    expect(refused.body).toMatchObject({ error: { code: 'conflict' } });
    expect(await written(reportId, target, reporterUserId)).toEqual(before);
  });

  it('asks for a reason of a step other than the suggested one and keeps none of the suggested one', async () => {
    const target = await participant();
    const { reportId, reporterUserId } = await reportOn(target);
    const before = await written(reportId, target, reporterUserId);

    await decide(
      reportId,
      action({ ...step('SUSPENSION', 'MINOR'), stepOverrideReason: null }),
    ).expect(409);
    expect(await written(reportId, target, reporterUserId)).toEqual(before);

    await act(reportId, action(step('WARNING', 'MINOR')));
    expect(
      await data.db.sanction.findFirstOrThrow({ where: { targetUserId: target.userId } }),
    ).toMatchObject({ kind: 'WARNING', endsAt: null, stepOverrideReason: null });
  });

  it('gives feedback without a restriction and without naming a reporter', async () => {
    const target = await participant();
    const { reportId, reporterUserId } = await reportOn(target);
    await decide(reportId, action({ kind: 'FEEDBACK' })).expect(400);

    await act(reportId, action({ kind: 'FEEDBACK' }, { reason: 'FALSE_PROFILE' }));

    const sanction = await data.db.sanction.findFirstOrThrow({
      where: { targetUserId: target.userId },
    });
    expect(sanction).toMatchObject({ kind: 'FEEDBACK', severity: 'MINOR', endsAt: null });
    expect(await account(target.userId)).toEqual({ status: 'ACTIVE', suspendedUntil: null });
    expect(await participation(target)).toMatchObject({ hiddenByAdminAt: null });
    const [notice] = await notificationsOf(target.userId);
    expect(notice).toMatchObject({
      kind: 'PROFILE_FEEDBACK',
      targetId: `sanction.${sanction.id}`,
      payload: { reason: 'FALSE_PROFILE' },
      mailOutboxEvent: null,
    });
    expect(JSON.stringify(notice)).not.toContain(reporterUserId);
  });

  it('hides the reported intro with its copies and keeps the text for the appeal', async () => {
    const target = await participant('the text to hide');
    const copy = await data.introCopy(target.participantId, seasonId, 'the text to hide');
    const other = await data.introCopy(target.participantId, seasonId, 'an earlier text');
    const { reportId } = await reportOn(target);

    const { closedAt } = await act(reportId, action(null, { hideReportedText: true }));

    const hiddenAt = new Date(closedAt!);
    const measure = await data.db.contentMeasure.findFirstOrThrow({
      where: { targetUserId: target.userId },
    });
    expect(measure).toMatchObject({
      targetType: 'SEASON_PROFILE_INTRO',
      targetId: target.participantId,
      status: 'HIDDEN',
      reportCaseId: reportId,
      hiddenAt,
      deletionDueAt: new Date(hiddenAt.getTime() + 30 * DAY_MS),
    });
    expect(
      await data.db.seasonParticipantProfile.findUniqueOrThrow({
        where: { participantId: target.participantId },
      }),
    ).toMatchObject({ intro: 'the text to hide', introHiddenAt: hiddenAt });
    const copies = await data.db.seasonParticipantProfileHistory.findMany({
      where: { id: { in: [copy, other] } },
    });
    expect(copies.find(({ id }) => id === copy)?.introHiddenAt).toEqual(hiddenAt);
    expect(copies.find(({ id }) => id === other)?.introHiddenAt).toBeNull();
    expect((await notificationsOf(target.userId))[0]).toMatchObject({
      kind: 'ENFORCEMENT_APPLIED',
      targetId: `content-measure.${measure.id}`,
      payload: { enforcement: 'CONTENT_HIDDEN' },
      mailOutboxEvent: null,
    });

    // It is hidden already, so a second report cannot hide it again.
    const second = await reportOn(target);
    await decide(second.reportId, action(null, { hideReportedText: true })).expect(409);
  });

  it('hides the note of a reported request, never one that the reporter wrote', async () => {
    const [writer, receiver] = [await participant(), await participant()];
    const requestId = await data.matchRequest(seasonId, writer, receiver, 'the note');
    const reportBy = (reporterOf: Participation, target: Participation) =>
      data.report({
        reporterUserId: reporterOf.userId,
        targetType: 'MATCH_REQUEST',
        targetId: requestId,
        targetUserId: target.userId,
        targetParticipantId: target.participantId,
        targetMatchRequestId: requestId,
        seasonId,
      });
    const note = () => data.db.matchRequest.findUniqueOrThrow({ where: { id: requestId } });

    const byWriter = await reportBy(writer, receiver);
    await decide(byWriter, action(null, { hideReportedText: true })).expect(409);
    expect(await note()).toMatchObject({ note: 'the note', noteHiddenAt: null });

    await act(await reportBy(receiver, writer), action(null, { hideReportedText: true }));
    expect(await note()).toMatchObject({
      note: 'the note',
      noteHiddenAt: expect.any(Date) as Date,
    });
  });

  it('records a decision on a withdrawn member without a restriction, a notification or a signal', async () => {
    const target = await participant();
    const { reportId, reporterUserId } = await reportOn(target);
    await withdraw(target.userId);
    await withdraw(reporterUserId);

    const signals = await signalsDuring(() =>
      act(reportId, action(step('PERMANENT_BAN', 'CRITICAL'))),
    );

    expect(signals).toEqual([]);
    expect(await written(reportId, target, reporterUserId)).toMatchObject({
      report: { status: 'RESOLVED', resolution: 'ACTION_TAKEN' },
      sanctions: 1,
      account: { status: 'ACTIVE', suspendedUntil: null },
      changes: 0,
      audits: 1,
      requests: 2,
      notifications: [0, 0],
    });
    const requests = await data.db.safetyRetentionRequest.findMany({
      where: { reportCaseId: reportId },
      orderBy: { kind: 'asc' },
    });
    expect(requests.map(({ kind, targetUserId }) => ({ kind, targetUserId }))).toEqual([
      { kind: 'HOLD_RELEASE', targetUserId: target.userId },
      { kind: 'BLOCK_SETTLE', targetUserId: target.userId },
    ]);
  });

  it.each([
    'AdminAuditEvent',
    'ReportCaseEvent',
    'Sanction',
    'ParticipantVisibilityHold',
    'AccountChangeEvent',
    'ContentMeasure',
    'UserNotification',
    'NotificationMailOutboxEvent',
  ])('writes nothing at all when %s cannot be written', async (table) => {
    const target = await participant();
    const { reportId, reporterUserId } = await reportOn(target);
    const before = await written(reportId, target, reporterUserId);
    await sandbox.admin.query(
      `CREATE FUNCTION ${sandbox.table('refuse_insert')}() RETURNS trigger LANGUAGE plpgsql
         AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`,
    );
    await sandbox.admin.query(
      `CREATE TRIGGER "refuse_insert" BEFORE INSERT ON ${sandbox.table(table)}
       FOR EACH ROW EXECUTE FUNCTION ${sandbox.table('refuse_insert')}()`,
    );
    let signals: string[];
    try {
      signals = await signalsDuring(() =>
        decide(reportId, action(step('SUSPENSION', 'MINOR'), { hideReportedText: true })).expect(
          500,
        ),
      );
    } finally {
      await sandbox.admin.query(`DROP FUNCTION ${sandbox.table('refuse_insert')}() CASCADE`);
    }

    expect(signals).toEqual([]);
    expect(await written(reportId, target, reporterUserId)).toEqual(before);
    expect(
      await data.db.seasonParticipantProfile.findUniqueOrThrow({
        where: { participantId: target.participantId },
      }),
    ).toMatchObject({ introHiddenAt: null });
  });

  it('lets one of two decisions at the same moment through and notifies once', async () => {
    const target = await participant();
    const { reportId, reporterUserId } = await reportOn(target);

    const answers = await Promise.all([
      decide(reportId, action(step('SUSPENSION', 'MINOR'))),
      decide(reportId, { resolution: 'NO_ACTION' }),
      decide(reportId, action(step('WARNING', 'MINOR'))),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409]);
    const after = await written(reportId, target, reporterUserId);
    expect(after).toMatchObject({ events: 1, audits: 1 });
    expect(after.notifications[1]).toBe(1);
    await decide(reportId, { resolution: 'DISMISSED' }).expect(409);
    await decide(randomUUID(), { resolution: 'DISMISSED' }).expect(404);
  });

  it('refuses a decision whose outcome and measures do not match', async () => {
    const { reportId } = await reportOn(await participant());
    await decide(reportId, action(null)).expect(400);
    await post(`/reports/${reportId}/decision`, {
      resolution: 'NO_ACTION',
      sanction: step('WARNING', 'MINOR'),
    }).expect(400);
  });

  describe('the end of a suspension', () => {
    const endSuspensions = () => test.app.get(EndedSuspensions).runOnce();
    /** Moves the suspensions of a member into the past, so that they ended an hour ago. */
    const runOut = async (userId: string) => {
      const endsAt = data.hoursAgo(1);
      await data.db.sanction.updateMany({
        where: { targetUserId: userId, kind: 'SUSPENSION', endsAt: { not: null } },
        data: { startsAt: new Date(endsAt.getTime() - 7 * DAY_MS), endsAt },
      });
      await data.db.userAccount.updateMany({
        where: { id: userId, suspendedUntil: { not: null } },
        data: { suspendedUntil: endsAt },
      });
    };
    const suspend = async (target: Participation, severity: 'MINOR' | 'CRITICAL' = 'MINOR') =>
      act((await reportOn(target)).reportId, action(step('SUSPENSION', severity)));

    it('brings the member back once, tells nobody and leaves a suspension that has not ended', async () => {
      const [ended, running, immediate] = [
        await participant(),
        await participant(),
        await participant(),
      ];
      await suspend(ended);
      await suspend(running);
      await suspend(immediate, 'CRITICAL');
      await runOut(ended.userId);
      const notified = (await notificationsOf(ended.userId)).length;

      const signals = await signalsDuring(endSuspensions);
      await endSuspensions();

      expect(signals).toEqual([]);
      expect(await account(ended.userId)).toEqual({ status: 'ACTIVE', suspendedUntil: null });
      expect(await participation(ended)).toEqual({
        hiddenByAdminAt: null,
        hiddenReasonCode: null,
        deactivatedAt: null,
      });
      expect(await changes(ended.userId)).toEqual([
        expect.objectContaining({ type: 'ACCOUNT_SUSPENDED' }),
        expect.objectContaining({
          type: 'SUSPENSION_ENDED',
          actorType: 'SYSTEM',
          operatorAuditEventId: null,
        }),
      ]);
      expect(await notificationsOf(ended.userId)).toHaveLength(notified);
      for (const { userId } of [running, immediate]) {
        expect(await account(userId)).toMatchObject({ status: 'SUSPENDED' });
      }
      expect((await participation(immediate)).hiddenByAdminAt).not.toBeNull();
    });

    it('keeps the member hidden and restricted while a heavier sanction holds', async () => {
      const target = await participant();
      await suspend(target);
      await suspend(target, 'CRITICAL');
      await runOut(target.userId);

      await endSuspensions();

      expect(await account(target.userId)).toEqual({ status: 'SUSPENDED', suspendedUntil: null });
      expect((await participation(target)).hiddenByAdminAt).not.toBeNull();
      expect(
        await data.db.participantVisibilityHold.count({
          where: { participantId: target.participantId, releasedAt: null },
        }),
      ).toBe(1);
    });

    it('leaves the account of a member who withdrew as it was', async () => {
      const target = await participant();
      await suspend(target);
      await withdraw(target.userId);
      await runOut(target.userId);
      const [before, records] = [await account(target.userId), await changes(target.userId)];

      await endSuspensions();

      expect(await account(target.userId)).toEqual(before);
      expect(await changes(target.userId)).toEqual(records);
      expect((await participation(target)).hiddenByAdminAt).toBeNull();
    });

    it('goes on with the other members when one fails and records no success', async () => {
      const [broken, fine] = [await participant(), await participant()];
      for (const target of [broken, fine]) {
        await suspend(target);
        await runOut(target.userId);
      }
      await sandbox.admin.query(
        `CREATE FUNCTION ${sandbox.table('refuse_update')}() RETURNS trigger LANGUAGE plpgsql
           AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`,
      );
      await sandbox.admin.query(
        `CREATE TRIGGER "refuse_update" BEFORE UPDATE ON ${sandbox.table('UserAccount')}
         FOR EACH ROW WHEN (OLD."id" = '${broken.userId}')
         EXECUTE FUNCTION ${sandbox.table('refuse_update')}()`,
      );
      const lastSuccess = async () =>
        /backoffice_enforcement_job_last_success_timestamp_seconds\{[^}]*task="suspension_end"[^}]*\} (\S+)/u.exec(
          await test.metrics.render(),
        )?.[1];
      const before = await lastSuccess();
      try {
        await endSuspensions();
      } finally {
        await sandbox.admin.query(`DROP FUNCTION ${sandbox.table('refuse_update')}() CASCADE`);
      }
      expect(await account(broken.userId)).toMatchObject({ status: 'SUSPENDED' });
      expect((await participation(broken)).hiddenByAdminAt).not.toBeNull();
      expect(await account(fine.userId)).toMatchObject({ status: 'ACTIVE' });
      expect(await lastSuccess()).toBe(before);

      await endSuspensions();
      expect(await account(broken.userId)).toMatchObject({ status: 'ACTIVE' });
      expect(Number(await lastSuccess())).toBeGreaterThan(Number(before));
    });
  });

  describe('the deletion of a hidden text', () => {
    const deleteDue = () => test.app.get(DueContentDeletions).runOnce();
    const hidden = async (dueInDays: number) => {
      const target = await participant('the text to delete');
      const copy = await data.introCopy(target.participantId, seasonId, 'the text to delete');
      await act((await reportOn(target)).reportId, action(null, { hideReportedText: true }));
      const { id } = await data.db.contentMeasure.findFirstOrThrow({
        where: { targetUserId: target.userId },
      });
      // Thirty days earlier than now moves the hidden mark with it, as the job matches both.
      const hiddenAt = new Date(Date.now() + (dueInDays - 30) * DAY_MS);
      await data.db.contentMeasure.update({
        where: { id },
        data: { hiddenAt, deletionDueAt: new Date(hiddenAt.getTime() + 30 * DAY_MS) },
      });
      await data.db.seasonParticipantProfile.update({
        where: { participantId: target.participantId },
        data: { introHiddenAt: hiddenAt },
      });
      await data.db.seasonParticipantProfileHistory.update({
        where: { id: copy },
        data: { introHiddenAt: hiddenAt },
      });
      return { ...target, copy, measureId: id };
    };
    const state = async ({
      participantId,
      copy,
      measureId,
    }: Awaited<ReturnType<typeof hidden>>) => ({
      status: (await data.db.contentMeasure.findUniqueOrThrow({ where: { id: measureId } })).status,
      intro: (
        await data.db.seasonParticipantProfile.findUniqueOrThrow({ where: { participantId } })
      ).intro,
      copy: (
        await data.db.seasonParticipantProfileHistory.findUniqueOrThrow({ where: { id: copy } })
      ).intro,
    });
    const appeal = (requesterUserId: string, measureId: string, status: 'OPEN' | 'CLOSED') =>
      data.db.supportTicket.create({
        data: {
          requesterUserId,
          category: 'APPEAL',
          appealCategory: 'TEMPORARY_RESTRICTION',
          subject: 'appeal',
          status,
          relatedEntityId: `content-measure.${measureId}`,
        },
      });

    it('empties a text whose time to appeal is over, unless an appeal is open', async () => {
      const [due, early, appealed, answered] = [
        await hidden(-1),
        await hidden(1),
        await hidden(-1),
        await hidden(-1),
      ];
      const open = await appeal(appealed.userId, appealed.measureId, 'OPEN');
      await appeal(answered.userId, answered.measureId, 'CLOSED');

      await deleteDue();
      await deleteDue();

      const kept = { status: 'HIDDEN', intro: 'the text to delete', copy: 'the text to delete' };
      const deleted = { status: 'DELETED', intro: '', copy: '' };
      expect(await state(due)).toEqual(deleted);
      expect(await state(early)).toEqual(kept);
      expect(await state(appealed)).toEqual(kept);
      expect(await state(answered)).toEqual(deleted);

      await data.db.supportTicket.update({ where: { id: open.id }, data: { status: 'CLOSED' } });
      await deleteDue();
      expect(await state(appealed)).toEqual(deleted);
    });

    it('leaves an intro that the member wrote after the hidden one', async () => {
      const target = await hidden(-1);
      await data.db.seasonParticipantProfile.update({
        where: { participantId: target.participantId },
        data: { intro: 'a new text', introHiddenAt: null },
      });

      await deleteDue();

      expect(await state(target)).toEqual({ status: 'DELETED', intro: 'a new text', copy: '' });
    });
  });
});
