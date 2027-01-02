import { randomUUID } from 'node:crypto';
import type { Prisma } from '@repo/database/client';
import {
  backofficeUserSanctionsResponseSchema,
  measureCommandResponseSchema,
  restrictedWithdrawalStateSchema,
  type NewMeasure,
} from '@repo/shared/backoffice';
import { SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID } from '@repo/shared/support';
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
const BASIS = 'what the operator found';
const WHY = 'why the operator took it back';
const OVERRIDE = 'why the operator took another step';

const measure = (
  kind: 'WARNING' | 'SUSPENSION' | 'PERMANENT_BAN',
  severity: NewMeasure['severity'],
): NewMeasure => ({ kind, severity, reason: 'THREAT', stepOverrideReason: OVERRIDE });

/**
 * Measures without a report decision, against real PostgreSQL as `dormduri_backoffice` with the grant table applied
 * (README §16).
 */
describe('backoffice sanctions', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ReportData;
  let support: RegisteredOperator;
  let unconfirmed: RegisteredOperator;
  let seasonId: string;

  const post = (path: string, body: object, operator = support) =>
    test.http.post(path).set(bearer(operator.token)).send(body);
  const command = async (path: string, body: object) => {
    const response = await post(path, body);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return measureCommandResponseSchema.parse(response.body);
  };
  const impose = async (userId: string, taken: NewMeasure) => {
    const where = { targetUserId: userId };
    const [last] = [
      ...(await data.db.sanction.findMany({ where })),
      ...(await data.db.contentMeasure.findMany({ where })),
    ].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
    const request = { userId, basis: BASIS, lastMeasureId: last?.id ?? null, measure: taken };
    return command('/sanctions', request);
  };
  const revoke = (sanctionId: string) =>
    command(`/sanctions/${sanctionId}/revoke`, { reason: WHY });
  const replace = (sanctionId: string, taken: NewMeasure) =>
    post(`/sanctions/${sanctionId}/replace`, { reason: WHY, measure: taken });
  const history = async (userId: string) => {
    const response = await test.http
      .get(`/users/${userId}/sanctions?purpose=REPORT_REVIEW`)
      .set(bearer(support.token));
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return backofficeUserSanctionsResponseSchema.parse(response.body);
  };
  const participant = async (intro = 'an intro') =>
    data.participant(await data.member(), seasonId, intro);
  const withdraw = (userId: string) =>
    data.db.userAccount.update({ where: { id: userId }, data: { deletedAt: new Date() } });
  const account = (id: string) =>
    data.db.userAccount.findUniqueOrThrow({
      where: { id },
      select: { status: true, suspendedUntil: true },
    });
  const hiddenSince = async ({ participantId }: Participation) =>
    (await data.db.seasonParticipant.findUniqueOrThrow({ where: { id: participantId } }))
      .hiddenByAdminAt;
  const changes = async (userId: string) =>
    (
      await data.db.accountChangeEvent.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      })
    ).map(({ type, actorType }) => `${actorType} ${type}`);
  const notices = async (recipientUserId: string) =>
    (
      await data.db.userNotification.findMany({
        where: { recipientUserId },
        orderBy: [{ createdAt: 'asc' }, { kind: 'asc' }],
        include: { mailOutboxEvent: true },
      })
    ).map(({ kind, targetId, payload, mailOutboxEvent }) => ({
      kind,
      targetId,
      payload,
      mailed: mailOutboxEvent !== null,
    }));
  const sanctionRow = (id: string) => data.db.sanction.findUniqueOrThrow({ where: { id } });
  const auditOf = (targetId: string, action: 'SANCTION_IMPOSE' | 'SANCTION_REVOKE') =>
    data.db.adminAuditEvent.findFirstOrThrow({ where: { targetId, action } });
  /** A suspension in force that started some days ago, with the account and the hold it leaves. */
  const suspendedSince = async (
    target: Participation,
    daysAgo: number,
    days: number | null,
    more: Parameters<ReportData['sanction']>[1] = {},
  ) => {
    const startsAt = new Date(Date.now() - daysAgo * DAY_MS);
    const endsAt = days === null ? null : new Date(startsAt.getTime() + days * DAY_MS);
    const id = await data.sanction(target.userId, {
      kind: 'SUSPENSION',
      severity: days === null ? 'CRITICAL' : 'MAJOR',
      reason: 'THREAT',
      createdAt: startsAt,
      endsAt,
      ...more,
    });
    await data.db.participantVisibilityHold.create({
      data: {
        sanctionId: id,
        participantId: target.participantId,
        kind: 'HIDE',
        placedAt: startsAt,
      },
    });
    await data.db.seasonParticipant.update({
      where: { id: target.participantId },
      data: { hiddenByAdminAt: startsAt, hiddenReasonCode: 'POLICY_VIOLATION' },
    });
    await data.db.userAccount.update({
      where: { id: target.userId },
      data: { status: 'SUSPENDED', suspendedUntil: endsAt },
    });
    return { id, startsAt, endsAt };
  };
  const hiddenText = async (target: Participation, hiddenAt = new Date()) => {
    const { id } = await data.db.contentMeasure.create({
      data: {
        targetUserId: target.userId,
        targetType: 'SEASON_PROFILE_INTRO',
        targetId: target.participantId,
        seasonId,
        reason: 'OTHER',
        hiddenAt,
        deletionDueAt: new Date(hiddenAt.getTime() + 30 * DAY_MS),
        operatorAuditEventId: randomUUID(),
        createdAt: hiddenAt,
      },
    });
    await data.db.seasonParticipantProfile.update({
      where: { participantId: target.participantId },
      data: { introHiddenAt: hiddenAt },
    });
    return id;
  };
  const intro = ({ participantId }: Participation) =>
    data.db.seasonParticipantProfile.findUniqueOrThrow({
      where: { participantId },
      select: { intro: true, introHiddenAt: true },
    });

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_sanctions');
    data = reportData(sandbox);
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    unconfirmed = await inviteOperator(test, owner, 'second@backoffice.test');
    for (const { accountId } of [support, unconfirmed]) {
      await data.db.adminRoleAssignment.create({
        data: { id: randomUUID(), accountId, role: 'SUPPORT_OPERATOR' },
      });
    }
    await reauthenticate(test, support);
    seasonId = await data.season();
  });

  afterAll(async () => {
    await test?.close();
    await data?.close();
    await sandbox?.cleanup();
  });

  it('asks for a passkey before it touches an account or takes a measure back, and not for the rest', async () => {
    const target = await participant();
    await data.db.adminSession.updateMany({
      where: { accountId: unconfirmed.accountId },
      data: { reauthenticatedAt: null },
    });
    const ask = async (path: string, body: object) => {
      const response = await post(path, body, unconfirmed);
      return (
        (response.body as { code?: string; error?: { code: string } }).error?.code ??
        (response.body as { code?: string }).code ??
        response.status
      );
    };
    const warning = await data.sanction(target.userId);
    const text = await hiddenText(target);
    const taken = { userId: target.userId, basis: BASIS, lastMeasureId: text };

    for (const [path, body] of [
      ['/sanctions', { ...taken, measure: measure('SUSPENSION', 'MINOR') }],
      ['/sanctions', { ...taken, measure: measure('PERMANENT_BAN', 'CRITICAL') }],
      [`/sanctions/${warning}/revoke`, { reason: WHY }],
      [`/sanctions/${warning}/replace`, { reason: WHY, measure: measure('WARNING', 'MAJOR') }],
      [
        `/users/${target.userId}/restricted-withdrawal`,
        { email: `${target.userId}@school.test`, reason: WHY },
      ],
    ] as const) {
      expect(await ask(path, body), path).toBe('reauthentication_required');
    }
    expect(await ask('/sanctions', { ...taken, measure: measure('WARNING', 'MINOR') })).toBe(200);
    expect(await ask(`/content-measures/${text}/restore`, { reason: WHY })).toBe(200);
  });

  it('suspends a member without a report and keeps what the operator found on the sanction only', async () => {
    const target = await participant();

    const answer = await impose(target.userId, measure('SUSPENSION', 'MINOR'));

    const [taken] = answer.measures;
    const row = await sanctionRow(taken!.id);
    const audit = await auditOf(target.userId, 'SANCTION_IMPOSE');
    expect(row).toMatchObject({
      kind: 'SUSPENSION',
      reportCaseId: null,
      basis: BASIS,
      seasonId,
      stepOverrideReason: OVERRIDE,
      endsAt: new Date(row.startsAt.getTime() + 7 * DAY_MS),
      operatorAuditEventId: audit.id,
    });
    expect(audit).toMatchObject({
      targetType: 'USER_ACCOUNT',
      reason: null,
      metadata: { sanction: 'SUSPENSION', severity: 'MINOR', category: 'THREAT' },
    });
    expect(answer.account).toEqual({
      status: 'SUSPENDED',
      suspendedUntil: row.endsAt!.toISOString(),
    });
    expect(await account(target.userId)).toEqual({
      status: 'SUSPENDED',
      suspendedUntil: row.endsAt,
    });
    expect(await hiddenSince(target)).toEqual(row.startsAt);
    expect(await changes(target.userId)).toEqual(['ADMIN ACCOUNT_SUSPENDED']);
    const [notice] = await notices(target.userId);
    expect(notice).toMatchObject({
      kind: 'ENFORCEMENT_APPLIED',
      targetId: `sanction.${row.id}`,
      payload: { enforcement: 'SUSPENSION', reason: 'THREAT' },
      mailed: true,
    });
    expect(JSON.stringify(notice)).not.toContain(BASIS);
  });

  it('keeps a measure without a report under no season while none runs', async () => {
    const target = await participant();
    const running = await data.db.season.findUniqueOrThrow({ where: { id: seasonId } });
    await data.db.season.update({
      where: { id: seasonId },
      data: { preparationStartDate: new Date(running.seasonEndDate.getTime() - DAY_MS) },
    });
    try {
      const { measures } = await impose(target.userId, measure('WARNING', 'MINOR'));
      expect(await sanctionRow(measures[0]!.id)).toMatchObject({
        reportCaseId: null,
        seasonId: null,
      });
    } finally {
      await data.db.season.update({
        where: { id: seasonId },
        data: { preparationStartDate: running.preparationStartDate },
      });
    }
  });

  it('keeps a measure without a report under the season of the campus the member is at', async () => {
    // The season that runs is the one of CHUNCHEON, and neither member takes part in it.
    for (const [campus, season] of [
      ['CHUNCHEON', seasonId],
      ['SAMCHEOK', null],
    ] as const) {
      const userId = await data.member({ profileBasics: { create: { gender: 'F', campus } } });
      const { measures } = await impose(userId, measure('WARNING', 'MINOR'));
      expect(await sanctionRow(measures[0]!.id), campus).toMatchObject({
        reportCaseId: null,
        seasonId: season,
      });
    }
  });

  it('restricts the season the operator picked, and only one that has not ended', async () => {
    const target = await participant();
    const ended = await data.participant(target.userId, await data.season(-1));
    const restriction = (participantId: string) => ({
      ...measure('WARNING', 'MAJOR'),
      kind: 'CONTENT_RESTRICTION' as const,
      participantId,
      participationHold: 'DEACTIVATE' as const,
    });
    await post('/sanctions', {
      userId: target.userId,
      basis: BASIS,
      lastMeasureId: null,
      measure: restriction(ended.participantId),
    }).expect(409);

    const { measures, account: after } = await impose(
      target.userId,
      restriction(target.participantId),
    );

    expect(await sanctionRow(measures[0]!.id)).toMatchObject({
      seasonId,
      participantId: target.participantId,
    });
    expect(after.status).toBe('ACTIVE');
    expect(
      (await data.db.seasonParticipant.findUniqueOrThrow({ where: { id: target.participantId } }))
        .deactivatedAt,
    ).not.toBeNull();
  });

  it('refuses a member who has withdrawn, a synthetic account and one that does not exist', async () => {
    const gone = await data.member({ deletedAt: new Date() });
    const synthetic = await data.member({ kind: 'SYNTHETIC_UNATTENDED' });
    for (const [userId, status] of [
      [gone, 409],
      [synthetic, 409],
      [randomUUID(), 404],
    ] as const) {
      await post('/sanctions', {
        userId,
        basis: BASIS,
        lastMeasureId: null,
        measure: measure('WARNING', 'MINOR'),
      }).expect(status);
      expect(await data.db.sanction.count({ where: { targetUserId: userId } })).toBe(0);
      expect(await data.db.adminAuditEvent.count({ where: { targetId: userId } })).toBe(0);
    }
  });

  /** Sends a warning, and lets `leave` take the member away after the command read them and before it writes. */
  const warnWhile = async (
    userId: string,
    leave: (tx: Pick<ReportData['db'], 'userAccount'>) => Promise<unknown>,
  ) => {
    let answer!: Promise<{ status: number }>;
    await data.db.$transaction(
      async (tx) => {
        // The user API withdraws a member in a Serializable transaction that reads the measures first.
        await tx.sanction.findMany({ where: { targetUserId: userId } });
        await tx.$executeRawUnsafe(
          `LOCK TABLE ${sandbox.table('Sanction')} IN SHARE ROW EXCLUSIVE MODE`,
        );
        const request = {
          userId,
          basis: BASIS,
          lastMeasureId: null,
          measure: measure('WARNING', 'MINOR'),
        };
        answer = Promise.resolve(post('/sanctions', request).then(({ status }) => ({ status })));
        await expect
          .poll(
            async () =>
              (
                await sandbox.admin.query<{ waiting: number }>(
                  `SELECT count(*)::int AS "waiting" FROM pg_stat_activity
                   WHERE "wait_event_type" = 'Lock' AND "query" LIKE '%"Sanction"%' AND "query" LIKE $1`,
                  [`%${sandbox.schema}%`],
                )
              ).rows[0]!.waiting,
            { timeout: 5_000 },
          )
          .toBe(1);
        await leave(tx);
      },
      { isolationLevel: 'Serializable', timeout: 10_000 },
    );
    return answer;
  };

  it('takes no measure on a member who withdraws, or whose row goes, while it runs', async () => {
    const leaving = await data.member();
    const gone = await data.member();
    const withdrawn = await warnWhile(leaving, (tx) =>
      tx.userAccount.update({ where: { id: leaving }, data: { deletedAt: new Date() } }),
    );
    const erased = await warnWhile(gone, (tx) => tx.userAccount.delete({ where: { id: gone } }));

    expect([withdrawn.status, erased.status]).toEqual([409, 404]);
    for (const userId of [leaving, gone]) {
      expect(await data.db.sanction.count({ where: { targetUserId: userId } })).toBe(0);
      expect(await data.db.adminAuditEvent.count({ where: { targetId: userId } })).toBe(0);
      expect(await data.db.userNotification.count({ where: { recipientUserId: userId } })).toBe(0);
    }
  });

  it('asks why for a step other than the suggested one, which a revoked sanction does not move', async () => {
    const target = await participant();
    const warn = { ...measure('WARNING', 'MINOR'), stepOverrideReason: null };
    const first = await impose(target.userId, warn);
    const lastMeasureId = first.measures[0]!.id;
    const again = { userId: target.userId, basis: BASIS, lastMeasureId, measure: warn };
    await post('/sanctions', again).expect(409);

    const answer = await revoke(first.measures[0]!.id);

    expect(answer.suggestedSteps?.MINOR).toBe('WARNING');
    await post('/sanctions', again).expect(200);
  });

  it('takes one measure when the same request comes again, one after the other or at once', async () => {
    const target = await participant();
    const other = await participant();
    const request = (userId: string) => ({
      userId,
      basis: BASIS,
      lastMeasureId: null,
      measure: measure('SUSPENSION', 'MINOR'),
    });

    await post('/sanctions', request(target.userId)).expect(200);
    await post('/sanctions', request(target.userId)).expect(409);
    const atOnce = await Promise.all([
      post('/sanctions', request(other.userId)),
      post('/sanctions', request(other.userId)),
    ]);

    expect(atOnce.map(({ status }) => status).sort()).toEqual([200, 409]);
    for (const { userId } of [target, other]) {
      expect(await data.db.sanction.count({ where: { targetUserId: userId } })).toBe(1);
      expect(await notices(userId)).toHaveLength(1);
      expect(
        await data.db.adminAuditEvent.count({
          where: { targetId: userId, action: 'SANCTION_IMPOSE' },
        }),
      ).toBe(1);
    }
  });

  it('refuses a measure decided from a record that has changed since, whichever kind came last', async () => {
    const target = await participant();
    const warn = measure('WARNING', 'MINOR');
    const send = (lastMeasureId: string | null) =>
      post('/sanctions', { userId: target.userId, basis: BASIS, lastMeasureId, measure: warn });
    const sanction = await data.sanction(target.userId, {
      createdAt: new Date(Date.now() - DAY_MS),
    });
    const text = await hiddenText(target);

    await send(sanction).expect(409);
    await send(null).expect(409);
    await send(text).expect(200);
    await send(text).expect(409);
  });

  it('lifts what one sanction holds and leaves what another one holds', async () => {
    const target = await participant();
    const long = await suspendedSince(target, 1, null);
    const short = (await impose(target.userId, measure('SUSPENSION', 'MINOR'))).measures[0]!;

    // The suspension without an end still holds, so the account and the list stay as they are.
    const first = await revoke(short.id);
    expect(first.account).toEqual({ status: 'SUSPENDED', suspendedUntil: null });
    expect(await hiddenSince(target)).toEqual(long.startsAt);
    const audit = await auditOf(short.id, 'SANCTION_REVOKE');
    expect(audit).toMatchObject({ targetType: 'SANCTION', reason: null, metadata: null });
    expect(await sanctionRow(short.id)).toMatchObject({
      revokedAt: expect.any(Date) as Date,
      revokeReason: WHY,
      revokeAuditEventId: audit.id,
      replacedBySanctionId: null,
    });

    const second = await revoke(long.id);
    expect(second.account).toEqual({ status: 'ACTIVE', suspendedUntil: null });
    expect(second.measures.find(({ id }) => id === long.id)).toMatchObject({
      state: 'REVOKED',
      closeReason: WHY,
      replacementSteps: null,
    });
    expect(await hiddenSince(target)).toBeNull();
    expect(await changes(target.userId)).toEqual(['ADMIN SUSPENSION_ENDED']);
    const lifted = (await notices(target.userId)).filter(
      ({ kind }) => kind === 'ENFORCEMENT_LIFTED',
    );
    expect(lifted).toEqual([
      {
        kind: 'ENFORCEMENT_LIFTED',
        targetId: `sanction.${short.id}`,
        payload: expect.objectContaining({
          enforcement: 'SUSPENSION',
          accountReopened: false,
        }) as object,
        mailed: false,
      },
      {
        kind: 'ENFORCEMENT_LIFTED',
        targetId: `sanction.${long.id}`,
        payload: expect.objectContaining({
          enforcement: 'SUSPENSION',
          accountReopened: true,
        }) as object,
        mailed: true,
      },
    ]);
    expect(JSON.stringify(lifted)).not.toContain(WHY);
  });

  it('records the state that is left when a heavier sanction is revoked', async () => {
    const target = await participant();
    const { endsAt } = await suspendedSince(target, 1, 30);
    const ban = (await impose(target.userId, measure('PERMANENT_BAN', 'CRITICAL'))).measures[0]!;

    await revoke(ban.id);

    expect(await account(target.userId)).toEqual({ status: 'SUSPENDED', suspendedUntil: endsAt });
    expect(await changes(target.userId)).toEqual([
      'ADMIN ACCOUNT_BANNED',
      'ADMIN ACCOUNT_SUSPENDED',
    ]);
  });

  it('takes back a sanction that ended and feedback, and tells the member in the inbox only', async () => {
    const target = await participant();
    const ended = await data.sanction(target.userId, {
      kind: 'SUSPENSION',
      createdAt: new Date(Date.now() - 20 * DAY_MS),
      endsAt: new Date(Date.now() - 13 * DAY_MS),
    });
    const feedback = await data.sanction(target.userId, {
      kind: 'FEEDBACK',
      reason: 'FALSE_PROFILE',
    });

    await revoke(ended);
    await revoke(feedback);

    expect(await notices(target.userId)).toMatchObject([
      { payload: { enforcement: 'SUSPENSION', accountReopened: false }, mailed: false },
      { payload: { enforcement: 'FEEDBACK', accountReopened: false }, mailed: false },
    ]);
    expect(await changes(target.userId)).toEqual([]);
    await post(`/sanctions/${ended}/revoke`, { reason: WHY }).expect(409);
    await post(`/sanctions/${randomUUID()}/revoke`, { reason: WHY }).expect(404);
  });

  it('lets one of two revocations through, also next to the job that ends suspensions', async () => {
    const target = await participant();
    const { id } = await suspendedSince(target, 8, 7);

    const [first, second] = await Promise.all([
      post(`/sanctions/${id}/revoke`, { reason: WHY }),
      post(`/sanctions/${id}/revoke`, { reason: WHY }),
      test.app.get(EndedSuspensions).runOnce(),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 409]);
    expect(await account(target.userId)).toEqual({ status: 'ACTIVE', suspendedUntil: null });
    expect(await hiddenSince(target)).toBeNull();
    expect(await changes(target.userId)).toHaveLength(1);
    expect(await data.db.adminAuditEvent.count({ where: { targetId: id } })).toBe(1);
    // It had run out before, so the revocation opened nothing.
    expect(await notices(target.userId)).toMatchObject([
      { payload: { accountReopened: false }, mailed: false },
    ]);
  });

  it('puts another suspension in place of one, counted from the start of the old one', async () => {
    const target = await participant();
    const reportCaseId = await data.profileReport(await data.member(), target, seasonId);
    const old = await suspendedSince(target, 10, null, { reportCaseId, seasonId });

    // Seven days from that start are over.
    await replace(old.id, measure('SUSPENSION', 'MINOR')).expect(409);
    expect(await sanctionRow(old.id)).toMatchObject({ revokedAt: null });

    const response = await replace(old.id, measure('SUSPENSION', 'MAJOR')).expect(200);
    const answer = measureCommandResponseSchema.parse(response.body);

    const replaced = await sanctionRow(old.id);
    const next = await sanctionRow(replaced.replacedBySanctionId!);
    const endsAt = new Date(old.startsAt.getTime() + 30 * DAY_MS);
    expect(replaced).toMatchObject({ revokeReason: WHY });
    expect(next).toMatchObject({
      reportCaseId,
      basis: null,
      seasonId,
      startsAt: old.startsAt,
      endsAt,
    });
    expect(answer.account).toEqual({ status: 'SUSPENDED', suspendedUntil: endsAt.toISOString() });
    expect(answer.measures.map(({ id, state }) => ({ id, state }))).toEqual([
      { id: next.id, state: 'ACTIVE' },
      { id: old.id, state: 'REPLACED' },
    ]);
    expect(await hiddenSince(target)).not.toBeNull();
    // Still shut out, so only the new measure is told.
    expect(await notices(target.userId)).toMatchObject([
      { kind: 'ENFORCEMENT_APPLIED', targetId: `sanction.${next.id}`, mailed: true },
    ]);
  });

  it('tells a member whose suspension becomes a warning that the account is open again', async () => {
    const target = await participant();
    const old = (await impose(target.userId, measure('SUSPENSION', 'MINOR'))).measures[0]!;

    await replace(old.id, measure('WARNING', 'MINOR')).expect(200);

    const next = (await sanctionRow(old.id)).replacedBySanctionId!;
    expect(await sanctionRow(next)).toMatchObject({ basis: BASIS, reportCaseId: null });
    expect(await account(target.userId)).toEqual({ status: 'ACTIVE', suspendedUntil: null });
    expect(await hiddenSince(target)).toBeNull();
    expect((await notices(target.userId)).slice(1)).toEqual([
      expect.objectContaining({
        kind: 'ENFORCEMENT_APPLIED',
        targetId: `sanction.${next}`,
        mailed: false,
      }),
      expect.objectContaining({
        kind: 'ENFORCEMENT_LIFTED',
        targetId: `sanction.${old.id}`,
        mailed: true,
      }),
    ]);
  });

  it('replaces only a warning or a restriction that holds, and suggests a step as if it had not been taken', async () => {
    const target = await participant();
    const feedback = await data.sanction(target.userId, { kind: 'FEEDBACK' });
    const ended = await data.sanction(target.userId, {
      kind: 'SUSPENSION',
      createdAt: new Date(Date.now() - 20 * DAY_MS),
      endsAt: new Date(Date.now() - 13 * DAY_MS),
    });
    for (const id of [feedback, ended]) await replace(id, measure('WARNING', 'MINOR')).expect(409);
    await revoke(ended);
    await replace(ended, measure('WARNING', 'MINOR')).expect(409);

    // Only measures of the same severity count for the next step: left in, this warning would ask for a suspension.
    const warning = await data.sanction(target.userId, { kind: 'WARNING', severity: 'MINOR' });
    const suggested = { ...measure('WARNING', 'MINOR'), stepOverrideReason: null };
    await replace(warning, suggested).expect(200);
  });

  it('writes nothing of a revocation when the notification cannot be written', async () => {
    const target = await participant();
    const { id, endsAt } = await suspendedSince(target, 1, 30);
    await sandbox.admin.query(
      `CREATE FUNCTION ${sandbox.table('refuse_insert')}() RETURNS trigger LANGUAGE plpgsql
         AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`,
    );
    await sandbox.admin.query(
      `CREATE TRIGGER "refuse_insert" BEFORE INSERT ON ${sandbox.table('UserNotification')}
       FOR EACH ROW EXECUTE FUNCTION ${sandbox.table('refuse_insert')}()`,
    );
    try {
      await post(`/sanctions/${id}/revoke`, { reason: WHY }).expect(500);
    } finally {
      await sandbox.admin.query(`DROP FUNCTION ${sandbox.table('refuse_insert')}() CASCADE`);
    }

    expect(await sanctionRow(id)).toMatchObject({ revokedAt: null, revokeReason: null });
    expect(await account(target.userId)).toEqual({ status: 'SUSPENDED', suspendedUntil: endsAt });
    expect(await hiddenSince(target)).not.toBeNull();
    expect(await data.db.adminAuditEvent.count({ where: { targetId: id } })).toBe(0);
  });

  it('shows a hidden text again as the writer left it, and leaves one that another measure hides', async () => {
    const target = await participant('the text');
    const first = await hiddenText(target);
    await data.db.seasonParticipantProfile.update({
      where: { participantId: target.participantId },
      data: { intro: 'the text, rewritten' },
    });

    const answer = await command(`/content-measures/${first}/restore`, { reason: WHY });

    expect(answer.measures.find(({ id }) => id === first)).toMatchObject({
      state: 'RESTORED',
      closeReason: WHY,
    });
    expect(await intro(target)).toEqual({ intro: 'the text, rewritten', introHiddenAt: null });
    expect(await notices(target.userId)).toMatchObject([
      {
        kind: 'ENFORCEMENT_LIFTED',
        targetId: `content-measure.${first}`,
        payload: { enforcement: 'CONTENT_HIDDEN', accountReopened: false },
        mailed: false,
      },
    ]);
    await post(`/content-measures/${first}/restore`, { reason: WHY }).expect(409);
    await post(`/content-measures/${randomUUID()}/restore`, { reason: WHY }).expect(404);

    // The mark on the text is not this measure's any more.
    const other = await participant('another text');
    const old = await hiddenText(other, new Date(Date.now() - DAY_MS));
    const newer = new Date();
    await data.db.seasonParticipantProfile.update({
      where: { participantId: other.participantId },
      data: { introHiddenAt: newer },
    });
    await command(`/content-measures/${old}/restore`, { reason: WHY });
    expect(await intro(other)).toEqual({ intro: 'another text', introHiddenAt: newer });
  });

  it('either restores a text or deletes it when both come at once', async () => {
    const target = await participant('the text');
    const id = await hiddenText(target, new Date(Date.now() - 31 * DAY_MS));

    const [response] = await Promise.all([
      post(`/content-measures/${id}/restore`, { reason: WHY }),
      test.app.get(DueContentDeletions).runOnce(),
    ]);

    const { status } = await data.db.contentMeasure.findUniqueOrThrow({ where: { id } });
    expect(status).toBe(response.status === 200 ? 'RESTORED' : 'DELETED');
    expect(await intro(target)).toEqual({
      intro: status === 'RESTORED' ? 'the text' : '',
      introHiddenAt: null,
    });
  });

  it('settles what is kept of a withdrawn member and writes nothing on the account', async () => {
    const target = await participant('the text');
    const { id } = await suspendedSince(target, 1, null);
    const text = await hiddenText(target);
    await withdraw(target.userId);
    const before = await account(target.userId);

    const answer = await revoke(id);
    await command(`/content-measures/${text}/restore`, { reason: WHY });

    expect(answer.suggestedSteps).toBeNull();
    expect(answer.measures).toEqual([
      expect.objectContaining({ id, state: 'REVOKED', reason: null, closeReason: null }),
    ]);
    expect(await account(target.userId)).toEqual(before);
    expect(await changes(target.userId)).toEqual([]);
    expect(await notices(target.userId)).toEqual([]);
    const requests = await data.db.safetyRetentionRequest.findMany({
      where: { targetUserId: target.userId },
      orderBy: { kind: 'asc' },
    });
    expect(requests.map(({ kind, reportCaseId }) => ({ kind, reportCaseId }))).toEqual(
      ['HOLD_RELEASE', 'HOLD_RELEASE', 'BLOCK_SETTLE', 'BLOCK_SETTLE'].map((kind) => ({
        kind,
        reportCaseId: null,
      })),
    );
    const warning = await data.sanction(target.userId);
    await replace(warning, measure('WARNING', 'MAJOR')).expect(409);
  });

  it('shows the record of a member and writes the view down', async () => {
    const target = await participant('the text');
    const reportId = await data.profileReport(await data.member(), target, seasonId);
    const old = await data.sanction(target.userId, {
      reportCaseId: reportId,
      createdAt: new Date(Date.now() - 3 * DAY_MS),
    });
    const text = await hiddenText(target, new Date(Date.now() - 2 * DAY_MS));
    const { measures } = await impose(target.userId, measure('SUSPENSION', 'CRITICAL'));

    const record = await history(target.userId);

    expect(record.measures.map(({ id, state }) => [id, state])).toEqual([
      [measures[0]!.id, 'ACTIVE'],
      [text, 'HIDDEN'],
      [old, 'ACTIVE'],
    ]);
    expect(record.measures[0]).toMatchObject({
      severity: 'CRITICAL',
      reason: 'THREAT',
      reportId: null,
      basis: BASIS,
      endsAt: null,
      replacementSteps: { MINOR: 'CONTENT_RESTRICTION', CRITICAL: 'SUSPENSION' },
    });
    expect(record).toMatchObject({
      withdrawn: false,
      suggestedSteps: { MINOR: 'CONTENT_RESTRICTION', CRITICAL: 'PERMANENT_BAN' },
      participation: { participantId: target.participantId },
      withdrawal: null,
      appealed: [],
    });
    const views = { targetId: target.userId, action: 'TARGET_VIEW' as const };
    expect(await data.db.adminAuditEvent.findMany({ where: views })).toMatchObject([
      { targetType: 'USER_ACCOUNT', metadata: { purpose: 'REPORT_REVIEW' } },
    ]);

    await withdraw(target.userId);
    const after = await history(target.userId);
    expect(after).toMatchObject({
      withdrawn: true,
      suggestedSteps: null,
      participation: null,
      appealed: [],
    });
    const shown = JSON.stringify(after);
    for (const hidden of [BASIS, OVERRIDE, 'THREAT', 'CRITICAL', reportId]) {
      expect(shown).not.toContain(hidden);
    }
    await test.http
      .get(`/users/${randomUUID()}/sanctions?purpose=REPORT_REVIEW`)
      .set(bearer(support.token))
      .expect(404);
  });

  it('asks for one withdrawal of a restricted member who wrote from the school email', async () => {
    const target = await participant();
    const path = `/users/${target.userId}/restricted-withdrawal`;
    const request = { email: ` ${target.userId.toUpperCase()}@School.test `, reason: WHY };
    await post(path, request).expect(409);
    await suspendedSince(target, 8, 7);
    await post(path, request).expect(409);
    await suspendedSince(target, 1, 30);
    await post(path, { ...request, email: 'someone.else@school.test' }).expect(409);
    expect(
      await data.db.safetyRetentionRequest.count({ where: { targetUserId: target.userId } }),
    ).toBe(0);

    const answers = await Promise.all([post(path, request), post(path, request)]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const state = restrictedWithdrawalStateSchema.parse(
      answers.find(({ status }) => status === 200)!.body,
    );
    const audit = await data.db.adminAuditEvent.findFirstOrThrow({
      where: { targetId: target.userId, action: 'USER_WITHDRAWAL_REQUEST' },
    });
    const requests = await data.db.safetyRetentionRequest.findMany({
      where: { targetUserId: target.userId },
    });
    expect(requests).toMatchObject([
      {
        kind: 'ACCOUNT_DELETION',
        reportCaseId: null,
        operatorAuditEventId: audit.id,
        requestedAt: new Date(state.requestedAt),
        skippedAt: null,
      },
    ]);
    // Why it was run stays on the audit row, because the request goes once it is done. The address stays nowhere.
    expect(audit).toMatchObject({ targetType: 'USER_ACCOUNT', reason: WHY, metadata: null });
    expect(JSON.stringify([audit, requests]).toLowerCase()).not.toContain('school.test');
    expect((await history(target.userId)).withdrawal).toEqual(state);
  });

  it('asks for the withdrawal of a restricted member in their own open withdrawal request', async () => {
    const target = await participant();
    const ticket = async (more: Partial<Prisma.SupportTicketUncheckedCreateInput> = {}) =>
      (
        await data.db.supportTicket.create({
          data: {
            requesterUserId: target.userId,
            category: 'PRIVACY_REQUEST',
            subject: 'a request',
            relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
            ...more,
          },
        })
      ).id;
    const send = async (ticketId: string) => {
      const read = await data.db.supportTicket.findUnique({ where: { id: ticketId } });
      return post(`/users/${target.userId}/restricted-withdrawal`, {
        ticketId,
        expectedStatusChangedAt: (read?.statusChangedAt ?? new Date()).toISOString(),
        reason: WHY,
      });
    };
    const own = await ticket({ status: 'WAITING_OPERATOR' });
    expect((await send(own)).status).toBe(409);
    await suspendedSince(target, 1, null);

    for (const [what, id] of [
      ['another member', await ticket({ requesterUserId: await data.member() })],
      ['resolved', await ticket({ status: 'RESOLVED' })],
      ['closed', await ticket({ status: 'CLOSED' })],
      ['another category', await ticket({ category: 'ACCOUNT' })],
      ['another privacy request', await ticket({ relatedEntityId: null })],
      ['missing', randomUUID()],
    ] as const) {
      expect((await send(id)).status, what).toBe(409);
    }
    const asked = { where: { targetUserId: target.userId } };
    expect(await data.db.safetyRetentionRequest.count(asked)).toBe(0);
    expect(await data.db.adminAuditEvent.count({ where: { targetId: target.userId } })).toBe(0);

    expect((await send(own)).status).toBe(200);

    expect(await data.db.safetyRetentionRequest.findMany(asked)).toMatchObject([
      { kind: 'ACCOUNT_DELETION', skippedAt: null },
    ]);
    // The operator answers the ticket; asking for the withdrawal does not end it.
    expect(await data.db.supportTicket.findUniqueOrThrow({ where: { id: own } })).toMatchObject({
      status: 'WAITING_OPERATOR',
      closedAt: null,
    });
  });

  describe('a withdrawal request the member can still write to or take back', () => {
    const asked = async () => {
      const target = await participant();
      await suspendedSince(target, 1, null);
      const request = () =>
        data.db.supportTicket.create({
          data: {
            requesterUserId: target.userId,
            category: 'PRIVACY_REQUEST',
            subject: 'a request',
            relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
          },
        });
      const run = (ground: object) =>
        post(`/users/${target.userId}/restricted-withdrawal`, { ...ground, reason: WHY });
      const runOn = ({ id, statusChangedAt }: { id: string; statusChangedAt: Date }) =>
        run({ ticketId: id, expectedStatusChangedAt: statusChangedAt.toISOString() });
      const waiting = () =>
        data.db.safetyRetentionRequest.count({ where: { targetUserId: target.userId } });
      const now = (id: string) => data.db.supportTicket.findUniqueOrThrow({ where: { id } });
      return { target, request, run, runOn, waiting, now };
    };

    it('is not run over a message the operator did not read', async () => {
      const { request, runOn, waiting, now } = await asked();
      const read = await request();
      await data.db.supportTicket.update({
        where: { id: read.id },
        data: {
          status: 'WAITING_OPERATOR',
          statusChangedAt: new Date(read.statusChangedAt.getTime() + 1),
        },
      });

      await runOn(read).expect(409);
      expect(await waiting()).toBe(0);
      await runOn(await now(read.id)).expect(200);
      expect(await waiting()).toBe(1);
    });

    it.each(['the request', 'an email'] as const)(
      'moves the time of every open request when it is run on %s, and leaves their status',
      async (ground) => {
        const { target, request, run, runOn, now } = await asked();
        const [first, second] = [await request(), await request()];
        const ended = await data.db.supportTicket.update({
          where: { id: (await request()).id },
          data: { status: 'CLOSED', closedAt: new Date() },
        });

        const answer = await (ground === 'an email'
          ? run({ email: `${target.userId}@school.test` })
          : runOn(first));

        expect(answer.status).toBe(200);
        const { requestedAt } = restrictedWithdrawalStateSchema.parse(answer.body);
        for (const read of [first, second]) {
          const moved = await now(read.id);
          expect(moved.status).toBe('OPEN');
          expect(moved.statusChangedAt.toISOString()).toBe(requestedAt);
          expect(moved.statusChangedAt.getTime()).toBeGreaterThan(read.statusChangedAt.getTime());
        }
        expect((await now(ended.id)).statusChangedAt).toEqual(ended.statusChangedAt);
      },
    );

    it('is run or taken back, never both, when the two come together', async () => {
      for (let round = 0; round < 6; round += 1) {
        const { request, runOn, waiting, now } = await asked();
        const read = await request();
        // What the member's cancel writes: the request closes only as it was read (apps/api withdrawal-request).
        const [answer, taken] = await Promise.all([
          runOn(read),
          data.db.supportTicket.updateMany({
            where: { id: read.id, status: read.status, statusChangedAt: read.statusChangedAt },
            data: { status: 'CLOSED', closedAt: new Date(), statusChangedAt: new Date() },
          }),
        ]);
        expect([answer.status, taken.count]).toEqual(answer.status === 200 ? [200, 0] : [409, 1]);
        expect(await waiting()).toBe(taken.count === 1 ? 0 : 1);
        expect((await now(read.id)).status).toBe(taken.count === 1 ? 'CLOSED' : 'OPEN');
      }
    });
  });

  it('shows why a withdrawal was skipped, and lets the operator ask again', async () => {
    const target = await participant();
    await suspendedSince(target, 1, null);
    await data.db.safetyRetentionRequest.create({
      data: {
        kind: 'ACCOUNT_DELETION',
        targetUserId: target.userId,
        operatorAuditEventId: randomUUID(),
        requestedAt: new Date('2026-12-01T00:00:00.000Z'),
        skippedAt: new Date('2026-12-01T00:15:00.000Z'),
        skipReason: 'SEASON_STAGE',
        seasonEndDate: new Date('2027-02-28T00:00:00.000Z'),
      },
    });

    expect((await history(target.userId)).withdrawal).toEqual({
      requestedAt: '2026-12-01T00:00:00.000Z',
      skipped: {
        at: '2026-12-01T00:15:00.000Z',
        reason: 'SEASON_STAGE',
        seasonEndsAt: '2027-02-28T15:00:00.000Z',
      },
    });
    await post(`/users/${target.userId}/restricted-withdrawal`, {
      email: `${target.userId}@school.test`,
      reason: WHY,
    }).expect(200);
    expect((await history(target.userId)).withdrawal?.skipped).toBeNull();
  });
});
