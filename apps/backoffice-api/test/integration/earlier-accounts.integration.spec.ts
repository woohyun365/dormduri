import { randomUUID } from 'node:crypto';
import {
  backofficeEarlierAccountsResponseSchema,
  backofficeReportDetailResponseSchema,
  backofficeUserSanctionsResponseSchema,
  type NewMeasure,
} from '@repo/shared/backoffice';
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
import { reportData, type ReportData } from '../support/report-data.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const WHY = 'why the operator did so';
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);

/** The step after a content restriction for a major violation, sent as the suggested one: without a reason. */
const SUSPENSION = {
  kind: 'SUSPENSION',
  severity: 'MAJOR',
  reason: 'THREAT',
  stepOverrideReason: null,
} as const satisfies NewMeasure;

/**
 * The measures of the accounts a member had before (incident-enforcement.md IE-R10), against real PostgreSQL as
 * `dormduri_backoffice` with the grant table applied (README §16).
 */
describe('backoffice earlier accounts', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ReportData;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;
  let seasonId: string;

  const get = (path: string, operator = support) => test.http.get(path).set(bearer(operator.token));
  const post = (path: string, body: object) =>
    test.http.post(path).set(bearer(support.token)).send(body);
  const measuresOf = async (userId: string) =>
    backofficeUserSanctionsResponseSchema.parse(
      (await get(`/users/${userId}/sanctions?purpose=REPORT_REVIEW`).expect(200)).body,
    );
  const earlierOf = async (userId: string) =>
    backofficeEarlierAccountsResponseSchema.parse(
      (await get(`/users/${userId}/earlier-accounts?purpose=REPORT_REVIEW`).expect(200)).body,
    );
  const reportOn = async (userId: string) => {
    const target = await data.participant(userId, seasonId);
    return data.profileReport(await data.member(), target, seasonId);
  };
  const reportedMember = async (reportId: string) =>
    backofficeReportDetailResponseSchema.parse((await get(`/reports/${reportId}`).expect(200)).body)
      .reportedMember!;

  /** An account that withdrew and whose record goes on in `currentUserId`. */
  const earlier = async (
    currentUserId: string | null,
    { withdrawnAt = daysAgo(10), keepUntil = new Date(Date.now() + DAY_MS) } = {},
  ) => {
    const withdrawnUserId = await data.member({ deletedAt: withdrawnAt });
    await data.db.accountCarryover.create({
      data: {
        emailHash: randomUUID(),
        hmacKeyVersion: 'test',
        withdrawnUserId,
        currentUserId,
        linkedAt: currentUserId === null ? null : new Date(),
        keepUntil,
      },
    });
    return withdrawnUserId;
  };
  const restriction = (userId: string) =>
    data.sanction(userId, {
      kind: 'CONTENT_RESTRICTION',
      severity: 'MAJOR',
      createdAt: daysAgo(20),
      endsAt: daysAgo(15),
    });
  const hiddenNickname = async (userId: string, status: 'HIDDEN' | 'RESTORED') => {
    const hiddenAt = daysAgo(30);
    await data.db.contentMeasure.create({
      data: {
        targetUserId: userId,
        targetType: 'NICKNAME',
        targetId: randomUUID(),
        reason: 'OTHER',
        status,
        closedAt: status === 'RESTORED' ? daysAgo(29) : null,
        hiddenAt,
        deletionDueAt: new Date(hiddenAt.getTime() + 30 * DAY_MS),
        operatorAuditEventId: randomUUID(),
        createdAt: hiddenAt,
      },
    });
  };
  /** A member whose earlier account had a content restriction for a major violation. */
  const returned = async () => {
    const userId = await data.member();
    const earlierUserId = await earlier(userId);
    await restriction(earlierUserId);
    return { userId, earlierUserId };
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_earlier_accounts');
    data = reportData(sandbox);
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await data.db.adminRoleAssignment.createMany({
      data: [
        { id: randomUUID(), accountId: support.accountId, role: 'SUPPORT_OPERATOR' },
        { id: randomUUID(), accountId: editor.accountId, role: 'CONTENT_EDITOR' },
      ],
    });
    await reauthenticate(test, support);
    seasonId = await data.season();
  });

  afterAll(async () => {
    await test?.close();
    await data?.close();
    await sandbox?.cleanup();
  });

  describe('the next step', () => {
    it('goes on from the earlier account in the member record and in the report', async () => {
      const { userId } = await returned();
      await data.sanction(userId, { kind: 'WARNING', severity: 'MAJOR' });

      const record = await measuresOf(userId);
      expect(record.suggestedSteps).toMatchObject({ MINOR: 'WARNING', MAJOR: 'SUSPENSION' });
      // In the place of the member's own warning the earlier account still counts.
      expect(record.measures).toMatchObject([{ replacementSteps: { MAJOR: 'SUSPENSION' } }]);
      expect(await reportedMember(await reportOn(userId))).toMatchObject({
        suggestedSteps: { MINOR: 'WARNING', MAJOR: 'SUSPENSION' },
        earlierMeasureCount: 1,
        // The record of the report is this account's own.
        sanctions: [{ kind: 'WARNING' }],
      });
    });

    it('is the suggested one, without a reason, for a direct measure', async () => {
      const { userId } = await returned();
      const direct = (measure: NewMeasure) =>
        post('/sanctions', { userId, basis: WHY, lastMeasureId: null, measure });
      expect((await direct({ ...SUSPENSION, kind: 'WARNING' })).status).toBe(409);
      const taken = await direct(SUSPENSION);
      expect(taken.status, JSON.stringify(taken.body)).toBe(200);
      expect(taken.body.suggestedSteps.MAJOR).toBe('PERMANENT_BAN');
    });

    it('is the suggested one, without a reason, for a replacement', async () => {
      const { userId } = await returned();
      const warning = await data.sanction(userId, { kind: 'WARNING', severity: 'MAJOR' });
      const replace = (measure: NewMeasure) =>
        post(`/sanctions/${warning}/replace`, { reason: WHY, measure });
      expect((await replace({ ...SUSPENSION, kind: 'PERMANENT_BAN' })).status).toBe(409);
      const taken = await replace(SUSPENSION);
      expect(taken.status, JSON.stringify(taken.body)).toBe(200);
    });

    it('is the suggested one, without a reason, for a report decision', async () => {
      const { userId } = await returned();
      const reportId = await reportOn(userId);
      const { reason, ...sanction } = SUSPENSION;
      const decide = (kind: 'WARNING' | 'SUSPENSION') =>
        post(`/reports/${reportId}/decision`, {
          resolution: 'ACTION_TAKEN',
          reason,
          sanction: { ...sanction, kind },
          hideReportedText: false,
        });
      expect((await decide('WARNING')).status).toBe(409);
      const decided = await decide('SUSPENSION');
      expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    });

    it('is the suggested one, without a reason, for an appeal decision', async () => {
      const { userId } = await returned();
      const warning = await data.sanction(userId, { kind: 'WARNING', severity: 'MAJOR' });
      const at = daysAgo(1);
      const { id: ticketId } = await data.db.supportTicket.create({
        data: {
          id: randomUUID(),
          requesterUserId: userId,
          category: 'APPEAL',
          appealCategory: 'SANCTION',
          subject: 'an appeal',
          relatedEntityId: `sanction.${warning}`,
          createdAt: at,
          lastMessageAt: at,
          statusChangedAt: at,
          messages: { create: { senderType: 'USER', senderUserId: userId, body: 'an appeal' } },
        },
      });
      const decide = (measure: NewMeasure) =>
        post(`/appeals/${ticketId}/decision`, {
          decision: 'CHANGED',
          message: 'what the member reads',
          expectedStatusChangedAt: at.toISOString(),
          reason: WHY,
          measure,
        });
      expect((await decide({ ...SUSPENSION, kind: 'PERMANENT_BAN' })).status).toBe(409);
      const decided = await decide(SUSPENSION);
      expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    });

    it('leaves out what does not count, and then says nothing of the account', async () => {
      const userId = await data.member();
      const ids = [
        await earlier(userId),
        await earlier(userId, { keepUntil: daysAgo(1) }),
        // No measure at all.
        await earlier(userId),
        // Waits for a new account, or went on in someone else's.
        await earlier(null),
        await earlier(await data.member()),
      ];
      const [uncounted, over, , waiting, others] = ids as [string, string, string, string, string];
      await data.sanction(uncounted, { kind: 'FEEDBACK', severity: 'MAJOR' });
      await data.sanction(uncounted, {
        kind: 'SUSPENSION',
        severity: 'MAJOR',
        createdAt: daysAgo(3 * 365 + 1),
        endsAt: daysAgo(3 * 365 - 29),
      });
      await data.sanction(uncounted, {
        kind: 'SUSPENSION',
        severity: 'MAJOR',
        createdAt: daysAgo(20),
        endsAt: daysAgo(-10),
        revokedAt: daysAgo(19),
        revokeReason: WHY,
      });
      await hiddenNickname(uncounted, 'RESTORED');
      for (const id of [over, waiting, others]) await restriction(id);

      expect(await earlierOf(userId)).toEqual({ accounts: [] });
      expect((await measuresOf(userId)).suggestedSteps?.MAJOR).toBe('CONTENT_RESTRICTION');
      const reported = await get(`/reports/${await reportOn(userId)}`).expect(200);
      expect(reported.body.reportedMember).not.toHaveProperty('earlierMeasureCount');
      for (const id of ids) expect(reported.text).not.toContain(id);
    });
  });

  describe('the record', () => {
    const viewsOf = async (targetId: string) =>
      (await data.db.adminAuditEvent.findMany({ where: { action: 'TARGET_VIEW', targetId } })).map(
        ({ actorAccountId, targetType, metadata }) => ({
          actorAccountId,
          targetType,
          metadata,
        }),
      );

    it('shows kinds, states and times, the account withdrawn last and the newest measure first', async () => {
      const userId = await data.member();
      const first = await earlier(userId, { withdrawnAt: daysAgo(100) });
      const last = await earlier(userId, { withdrawnAt: daysAgo(10) });
      await data.sanction(first, { createdAt: daysAgo(120), basis: 'a private basis' });
      await hiddenNickname(last, 'HIDDEN');
      await restriction(last);

      const answer = await earlierOf(userId);

      expect(answer.accounts).toMatchObject([
        {
          userId: last,
          measures: [
            { record: 'SANCTION', kind: 'CONTENT_RESTRICTION', state: 'ENDED' },
            {
              record: 'CONTENT_MEASURE',
              targetType: 'NICKNAME',
              state: 'HIDDEN',
              closedAt: null,
            },
          ],
        },
        {
          userId: first,
          measures: [{ record: 'SANCTION', kind: 'WARNING', state: 'ACTIVE', endsAt: null }],
        },
      ]);
      expect(JSON.stringify(answer)).not.toMatch(/reason|basis|report|severity|season/iu);
    });

    it('leaves one view for the member and one for each account it shows', async () => {
      const { userId, earlierUserId } = await returned();
      const unshown = await earlier(userId);

      await earlierOf(userId);

      const view = {
        actorAccountId: support.accountId,
        targetType: 'USER_ACCOUNT',
        metadata: { purpose: 'REPORT_REVIEW' },
      };
      expect(await viewsOf(userId)).toEqual([view]);
      expect(await viewsOf(earlierUserId)).toEqual([view]);
      expect(await viewsOf(unshown)).toEqual([]);
    });

    it('shows a withdrawn member the same until the record goes on in a new account', async () => {
      const { userId, earlierUserId } = await returned();
      await data.db.userAccount.update({
        where: { id: userId },
        data: { deletedAt: new Date() },
      });
      expect((await earlierOf(userId)).accounts.map((account) => account.userId)).toEqual([
        earlierUserId,
      ]);

      await data.db.accountCarryover.update({
        where: { withdrawnUserId: earlierUserId },
        data: { currentUserId: await data.member() },
      });
      expect(await earlierOf(userId)).toEqual({ accounts: [] });
    });

    it('asks for the permission, a purpose and a member there is', async () => {
      const { userId } = await returned();
      const path = `/users/${userId}/earlier-accounts`;
      expect((await get(`${path}?purpose=REPORT_REVIEW`, editor)).status).toBe(403);
      expect((await get(path)).status).toBe(400);
      expect(
        (await get(`/users/${randomUUID()}/earlier-accounts?purpose=REPORT_REVIEW`)).status,
      ).toBe(404);
      expect(await viewsOf(userId)).toEqual([]);
    });
  });
});
