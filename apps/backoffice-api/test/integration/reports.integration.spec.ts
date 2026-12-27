import { randomUUID } from 'node:crypto';
import {
  backofficeReportCommandResponseSchema,
  backofficeReportDetailResponseSchema,
  backofficeReportQueueResponseSchema,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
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
import { reportData, type Participation, type ReportData } from '../support/report-data.js';

/**
 * The report queue, the recorded detail and the review start against real PostgreSQL as `dormduri_backoffice` with the
 * grant table applied (README §15).
 */
describe('backoffice reports', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ReportData;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;
  let seasonId: string;
  let reporter: Participation;
  let reported: Participation;
  const logLines: string[] = [];

  const get = (path: string, operator = support) => test.http.get(path).set(bearer(operator.token));
  const post = (path: string, body: object = {}, operator = support) =>
    test.http.post(path).set(bearer(operator.token)).send(body);
  const queue = async (query = '') =>
    backofficeReportQueueResponseSchema.parse((await get(`/reports?${query}`).expect(200)).body);
  const detail = async (reportId: string) =>
    backofficeReportDetailResponseSchema.parse(
      (await get(`/reports/${reportId}`).expect(200)).body,
    );
  const audits = (targetId: string) =>
    data.db.adminAuditEvent.findMany({
      where: { targetId },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_reports');
    data = reportData(sandbox);
    test = await startBackofficeTestApp(sandbox, new Date(), {
      logger: new BackofficeLogger('debug', { write: (line) => void logLines.push(line) }),
    });
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await data.db.adminRoleAssignment.createMany({
      data: [
        { id: randomUUID(), accountId: support.accountId, role: 'SUPPORT_OPERATOR' },
        { id: randomUUID(), accountId: editor.accountId, role: 'CONTENT_EDITOR' },
      ],
    });
    seasonId = await data.season();
    reporter = await data.participant(await data.member(), seasonId, 'intro of the reporter');
    reported = await data.participant(await data.member(), seasonId, 'the reported intro');
  });

  afterAll(async () => {
    await test?.close();
    await data?.close();
    await sandbox?.cleanup();
  });

  it('refuses every route to a role without the report permissions and records nothing', async () => {
    const reportId = await data.profileReport(reporter.userId, reported, seasonId);
    await get('/reports', editor).expect(403);
    await get(`/reports/${reportId}`, editor).expect(403);
    await post(`/reports/${reportId}/review-start`, {}, editor).expect(403);
    await post(`/reports/${reportId}/decision`, { resolution: 'DISMISSED' }, editor).expect(403);

    expect(await audits(reportId)).toEqual([]);
    expect(await data.db.reportCase.findUnique({ where: { id: reportId } })).toMatchObject({
      status: 'SUBMITTED',
    });
  });

  it('lists the open reports by risk and then by wait, page by page, without the members or their text', async () => {
    await data.db.reportCase.deleteMany();
    const wait = (hours: number) => ({
      reporterUserId: reporter.userId,
      targetId: randomUUID(),
      targetUserId: reported.userId,
      detail: 'private detail',
      receivedAt: data.hoursAgo(hours),
    });
    const low = await data.report({ ...wait(90), riskTier: 'LOW' });
    const highNew = await data.report({ ...wait(1), riskTier: 'HIGH' });
    const highOld = await data.report({
      ...wait(5),
      riskTier: 'HIGH',
      status: 'IN_REVIEW',
      reviewStartedAt: data.hoursAgo(2),
    });
    const sameTime = data.hoursAgo(30);
    const [mediumA, mediumB] = [randomUUID(), randomUUID()].sort() as [string, string];
    for (const id of [mediumB, mediumA]) {
      await data.report({ ...wait(0), id, receivedAt: sameTime, riskTier: 'MEDIUM' });
    }
    const closed = await data.report({
      ...wait(100),
      riskTier: 'HIGH',
      status: 'RESOLVED',
      closedAt: new Date(),
      resolution: 'NO_ACTION',
    });

    const expected = [highOld, highNew, mediumA, mediumB, low];
    expect((await queue()).items.map(({ id }) => id)).toEqual(expected);

    const paged: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await queue(`limit=1${cursor === null ? '' : `&cursor=${cursor}`}`);
      paged.push(...page.items.map(({ id }) => id));
      cursor = page.pageInfo.nextCursor;
    } while (cursor !== null);
    expect(paged).toEqual(expected);

    expect((await queue('status=RESOLVED')).items.map(({ id }) => id)).toEqual([closed]);
    expect((await queue('status=IN_REVIEW')).items.map(({ id }) => id)).toEqual([highOld]);
    expect((await queue('riskTier=MEDIUM')).items.map(({ id }) => id)).toEqual([mediumA, mediumB]);
    const body = JSON.stringify(await queue());
    expect(body).not.toContain(reporter.userId);
    expect(body).not.toContain(reported.userId);
    expect(body).not.toContain('private');
    await get('/reports?cursor=not-a-cursor').expect(400);
    await get('/reports?status=OPEN').expect(400);
  });

  it('opens a report with what the decision needs and records who opened it', async () => {
    const target = await data.participant(await data.member(), seasonId, 'the text to judge');
    const past = await data.sanction(target.userId, { createdAt: data.hoursAgo(24) });
    const reportId = await data.profileReport(reporter.userId, target, seasonId, {
      reason: 'FALSE_PROFILE',
      riskTier: 'MEDIUM',
      detail: 'what the reporter wrote',
    });

    const body = await detail(reportId);

    expect(body).toMatchObject({
      report: {
        id: reportId,
        status: 'SUBMITTED',
        reporterUserId: reporter.userId,
        detail: 'what the reporter wrote',
        targetDisplayName: '신고대상',
        season: { id: seasonId },
      },
      reportedTexts: [
        {
          kind: 'SEASON_PROFILE_INTRO',
          author: 'REPORTED_MEMBER',
          state: 'SHOWN',
          text: 'the text to judge',
          reported: true,
        },
      ],
      reportedMember: {
        userId: target.userId,
        withdrawn: false,
        sanctions: [{ id: past, kind: 'WARNING' }],
        contentMeasures: [],
        // The member has a warning, so the minor ladder goes on from there.
        suggestedSteps: {
          MINOR: 'CONTENT_RESTRICTION',
          MAJOR: 'CONTENT_RESTRICTION',
          CRITICAL: 'SUSPENSION',
        },
      },
      available: { hideReportedText: true, contentRestriction: true },
    });
    const [view, ...others] = await audits(reportId);
    expect(others).toEqual([]);
    expect(view).toMatchObject({
      action: 'TARGET_VIEW',
      actorAccountId: support.accountId,
      targetType: 'REPORT_CASE',
      metadata: { purpose: 'REPORT_REVIEW' },
    });
    // The texts are in the answer only.
    const recorded = `${JSON.stringify(view)}${logLines.join('')}`;
    expect(recorded).not.toContain('the text to judge');
    expect(recorded).not.toContain('what the reporter wrote');
  });

  it('shows the measures of a withdrawn member with their reasons, as of a member who stays (OA-R12)', async () => {
    const target = await data.participant(await data.member(), seasonId);
    const sanctionId = await data.sanction(target.userId, {
      severity: 'MAJOR',
      reason: 'FALSE_PROFILE',
      createdAt: data.hoursAgo(48),
    });
    const { id: measureId } = await data.db.contentMeasure.create({
      data: {
        targetUserId: target.userId,
        targetType: 'NICKNAME',
        targetId: target.userId,
        status: 'HIDDEN',
        reason: 'OTHER',
        hiddenAt: data.hoursAgo(24),
        deletionDueAt: new Date(Date.now() + 86_400_000),
        operatorAuditEventId: randomUUID(),
      },
    });
    const reportId = await data.profileReport(reporter.userId, target, seasonId);
    const before = (await detail(reportId)).reportedMember;
    await data.db.userAccount.update({
      where: { id: target.userId },
      data: { deletedAt: new Date() },
    });

    const after = (await detail(reportId)).reportedMember;

    expect(after).toEqual({ ...before, withdrawn: true });
    expect(after).toMatchObject({
      sanctions: [{ id: sanctionId, kind: 'WARNING', severity: 'MAJOR', reason: 'FALSE_PROFILE' }],
      contentMeasures: [
        { id: measureId, targetType: 'NICKNAME', status: 'HIDDEN', reason: 'OTHER' },
      ],
    });
  });

  it('shows the nickname intake kept on a profile report only', async () => {
    const target = await data.participant(await data.member(), seasonId);
    const reportId = await data.profileReport(reporter.userId, target, seasonId, {
      targetType: 'MATCH_REQUEST',
      targetId: randomUUID(),
      targetSnapshot: { targetKind: 'MATCH_REQUEST', targetDisplayName: '신고대상' },
    });

    expect((await detail(reportId)).report.targetDisplayName).toBeNull();
  });

  it('tells a sanction another one took the place of from one taken back', async () => {
    const target = await data.participant(await data.member(), seasonId);
    const closed = {
      revokedAt: data.hoursAgo(1),
      revokeReason: 'why',
      revokeAuditEventId: randomUUID(),
    };
    const next = await data.sanction(target.userId, { createdAt: data.hoursAgo(1) });
    const revoked = await data.sanction(target.userId, {
      ...closed,
      createdAt: data.hoursAgo(2),
    });
    const replaced = await data.sanction(target.userId, {
      ...closed,
      createdAt: data.hoursAgo(3),
      replacedBySanctionId: next,
    });
    const reportId = await data.profileReport(reporter.userId, target, seasonId);

    expect((await detail(reportId)).reportedMember!.sanctions).toMatchObject([
      { id: next, replaced: false },
      { id: revoked, replaced: false },
      { id: replaced, replaced: true },
    ]);
  });

  it('answers not_found for no report and records no view', async () => {
    const missing = randomUUID();
    await get(`/reports/${missing}`).expect(404);
    expect(await audits(missing)).toEqual([]);
  });

  it('shows ten messages on each side of a reported one and nothing of another conversation', async () => {
    const { threadId, messageIds } = await data.thread(
      seasonId,
      reported,
      reporter,
      40,
      data.hoursAgo(1),
    );
    await data.thread(seasonId, reported, reporter, 3, data.hoursAgo(1), 'elsewhere');
    const reportId = await data.report({
      reporterUserId: reporter.userId,
      targetType: 'CHAT_MESSAGE',
      targetId: messageIds[20]!,
      targetUserId: reported.userId,
      targetParticipantId: reported.participantId,
      targetThreadId: threadId,
      targetMessageId: messageIds[20]!,
      seasonId,
    });

    const { reportedTexts, available } = await detail(reportId);

    expect(reportedTexts.map(({ text }) => text)).toEqual(
      Array.from({ length: 21 }, (_, index) => `text ${index + 10}`),
    );
    expect(reportedTexts.filter((text) => text.reported)).toEqual([reportedTexts[10]]);
    expect(reportedTexts[10]).toMatchObject({ text: 'text 20', author: 'REPORTED_MEMBER' });
    expect(reportedTexts[11]).toMatchObject({ text: 'text 21', author: 'REPORTER' });
    // A content measure does not reach a conversation.
    expect(available.hideReportedText).toBe(false);
  });

  it('shows the last twenty messages before a conversation was reported', async () => {
    const { threadId, messageIds } = await data.thread(
      seasonId,
      reported,
      reporter,
      30,
      data.hoursAgo(1),
    );
    const reportOf = (receivedAt: Date) =>
      data.report({
        reporterUserId: reporter.userId,
        targetType: 'CHAT_THREAD',
        targetId: threadId,
        targetUserId: reported.userId,
        targetParticipantId: reported.participantId,
        targetThreadId: threadId,
        seasonId,
        receivedAt,
      });
    // Three messages came after the report.
    const { sentAt } = await data.db.conversationMessage.findUniqueOrThrow({
      where: { id: messageIds[26]! },
    });

    const { reportedTexts } = await detail(await reportOf(sentAt));

    expect(reportedTexts.map(({ text }) => text)).toEqual(
      Array.from({ length: 20 }, (_, index) => `text ${index + 7}`),
    );
    expect(reportedTexts.every(({ reported: named }) => named)).toBe(true);
  });

  it('says only that a text was moved to the restricted store or deleted', async () => {
    const { threadId, messageIds } = await data.thread(
      seasonId,
      reported,
      reporter,
      3,
      data.hoursAgo(1),
    );
    await data.db.conversationMessage.update({
      where: { id: messageIds[0]! },
      data: {
        body: 'a notice in place of the text',
        bodyState: 'TOMBSTONED',
        tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
        tombstonedAt: new Date(),
        bodyRetainedAt: new Date(),
      },
    });
    await data.db.conversationMessage.update({
      where: { id: messageIds[1]! },
      data: {
        body: 'a notice in place of the text',
        bodyState: 'TOMBSTONED',
        tombstoneReason: 'USER_MESSAGE_DELETED',
        tombstonedAt: new Date(),
        deletedAt: new Date(),
      },
    });
    const reportId = await data.report({
      reporterUserId: reporter.userId,
      targetType: 'CHAT_MESSAGE',
      targetId: messageIds[0]!,
      targetUserId: reported.userId,
      targetParticipantId: reported.participantId,
      targetThreadId: threadId,
      targetMessageId: messageIds[0]!,
      seasonId,
    });

    expect(
      (await detail(reportId)).reportedTexts.map(({ state, text }) => ({ state, text })),
    ).toEqual([
      { state: 'RETAINED', text: null },
      { state: 'DELETED', text: null },
      { state: 'SHOWN', text: 'text 2' },
    ]);
  });

  it('says why an intro is empty: never written, kept for the restricted store, or deleted', async () => {
    const stateOf = async (target: Participation) => {
      const reportId = await data.profileReport(await data.member(), target, seasonId);
      const [text] = (await detail(reportId)).reportedTexts;
      expect(text?.text).toBeNull();
      return text?.state;
    };
    const emptied = async (intro: string) => {
      const target = await data.participant(await data.member(), seasonId);
      return { target, copyId: await data.introCopy(target.participantId, seasonId, intro) };
    };
    const deletedByMeasure = (target: Participation, closedAt: Date) =>
      data.db.contentMeasure.create({
        data: {
          targetUserId: target.userId,
          targetType: 'SEASON_PROFILE_INTRO',
          targetId: target.participantId,
          status: 'DELETED',
          reason: 'OTHER',
          hiddenAt: data.hoursAgo(800),
          deletionDueAt: data.hoursAgo(80),
          closedAt,
          operatorAuditEventId: randomUUID(),
        },
      });
    const moveToStore = async (copyId: string, redactedAt: Date) => {
      const { id } = await data.vaultObject(copyId);
      await data.db.seasonParticipantProfileHistory.update({
        where: { id: copyId },
        data: { intro: '', retainedVaultObjectId: id, redactedAt },
      });
    };

    const { target: neverWritten } = await emptied('');
    expect(await stateOf(neverWritten)).toBe('EMPTY');

    const { target: withdrawn, copyId } = await emptied('the text of a withdrawn member');
    expect(await stateOf(withdrawn)).toBe('RETAINED');
    await moveToStore(copyId, data.hoursAgo(50));
    expect(await stateOf(withdrawn)).toBe('RETAINED');
    // The measure ended after the original had moved, so it deleted nothing there.
    await deletedByMeasure(withdrawn, data.hoursAgo(10));
    expect(await stateOf(withdrawn)).toBe('RETAINED');

    const { target: disposed, copyId: disposedCopy } = await emptied('a text disposed later');
    await moveToStore(disposedCopy, data.hoursAgo(50));
    // The disposal of the vault object leaves the emptied copy without one.
    await data.db.retainedVaultObject.deleteMany({
      where: { profileHistory: { id: disposedCopy } },
    });
    expect(await stateOf(disposed)).toBe('DELETED');

    const { target: deleted, copyId: emptyCopy } = await emptied('');
    await deletedByMeasure(deleted, data.hoursAgo(60));
    expect(await stateOf(deleted)).toBe('DELETED');
    await moveToStore(emptyCopy, data.hoursAgo(50));
    expect(await stateOf(deleted)).toBe('DELETED');
  });

  it('starts a review once and records it', async () => {
    const reportId = await data.profileReport(await data.member(), reported, seasonId);

    const response = await post(`/reports/${reportId}/review-start`).expect(200);

    const body = backofficeReportCommandResponseSchema.parse(response.body);
    expect(body).toMatchObject({ reportId, status: 'IN_REVIEW', closedAt: null, resolution: null });
    const [audit, ...others] = await audits(reportId);
    expect(others).toEqual([]);
    expect(audit).toMatchObject({
      action: 'REPORT_REVIEW_START',
      actorAccountId: support.accountId,
    });
    expect(await data.db.reportCaseEvent.findMany({ where: { reportCaseId: reportId } })).toEqual([
      expect.objectContaining({
        eventType: 'REVIEW_STARTED',
        actorType: 'OPERATOR',
        actorUserId: null,
        operatorAuditEventId: audit!.id,
      }),
    ]);
    // The reporter reads the stage in the records; nobody is notified yet.
    expect(await data.db.userNotification.count({ where: { targetId: reportId } })).toBe(0);

    const again = await post(`/reports/${reportId}/review-start`).expect(409);
    expect(again.body).toMatchObject({ error: { code: 'conflict' } });
    await post(`/reports/${randomUUID()}/review-start`).expect(404);
    expect(await audits(reportId)).toHaveLength(1);
  });
});
