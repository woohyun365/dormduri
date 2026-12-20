import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TargetViewAudit, type TargetView } from '../../src/audit/target-view-audit.js';
import {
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

describe('target-view audit and the bulk view signal (OA-R7, OA-R12)', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let owner: RegisteredOperator;
  let operator: RegisteredOperator;
  let audit: TargetViewAudit;

  const viewOf = (account: RegisteredOperator, targetId = randomUUID()): TargetView => ({
    actor: { accountId: account.accountId, sessionId: randomUUID(), requestId: randomUUID() },
    targetType: 'REPORT_CASE',
    targetId,
    purpose: 'REPORT_REVIEW',
  });
  const view = (target: TargetView) => test.prisma.$transaction((tx) => audit.record(tx, target));
  const bulkViews = async () =>
    Number(
      /backoffice_security_events_total\{event="bulk_target_view"[^}]*\} (\d+)/u.exec(
        await test.metrics.render(),
      )?.[1],
    );
  const rowsFor = async (targetId: string) =>
    (
      await sandbox.admin.query<Record<string, unknown>>(
        `SELECT "actorType", "actorAccountId", "sessionId", "accessPath", "action", "targetType", "targetId",
                "result", "requestId", "metadata"
         FROM ${sandbox.table('AdminAuditEvent')} WHERE "targetId" = $1`,
        [targetId],
      )
    ).rows;

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_target_view');
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    operator = await inviteOperator(test, owner, 'viewer@backoffice.test');
    audit = test.app.get(TargetViewAudit);
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('writes the audit row in the caller transaction, so a rolled-back read leaves no row', async () => {
    const rolledBack = viewOf(owner);
    await expect(
      test.prisma.$transaction(async (tx) => {
        await audit.record(tx, rolledBack);
        throw new Error('the route failed after the audit');
      }),
    ).rejects.toThrow('the route failed after the audit');
    expect(await rowsFor(rolledBack.targetId)).toEqual([]);

    const committed = viewOf(owner);
    await view(committed);
    expect(await rowsFor(committed.targetId)).toEqual([
      {
        actorType: 'ADMIN',
        actorAccountId: owner.accountId,
        sessionId: committed.actor.sessionId,
        accessPath: 'SSM_PORT_FORWARD',
        action: 'TARGET_VIEW',
        targetType: 'REPORT_CASE',
        targetId: committed.targetId,
        result: 'SUCCEEDED',
        requestId: committed.actor.requestId,
        metadata: { purpose: 'REPORT_REVIEW' },
      },
    ]);
  });

  it('fails the read when its audit row cannot be written (OA-R7)', async () => {
    await sandbox.admin.query(
      `REVOKE INSERT ON ${sandbox.table('AdminAuditEvent')} FROM backoffice_runtime`,
    );
    const target = viewOf(owner);
    try {
      await expect(view(target)).rejects.toThrow();
    } finally {
      await sandbox.admin.query(
        `GRANT INSERT ("id", "actorType", "actorAccountId", "sessionId", "accessPath", "action", "targetType", "targetId", "approvalRequestId", "result", "selfApproved", "reason", "requestId", "metadata") ON ${sandbox.table('AdminAuditEvent')} TO backoffice_runtime`,
      );
    }
    expect(await rowsFor(target.targetId)).toEqual([]);
    expect(await test.metrics.render()).toMatch(
      /backoffice_security_events_total\{event="audit_write_failed"[^}]*\} [1-9]/u,
    );
  });

  it("raises one bulk view event at an operator's 31st view in an hour, counting each operator apart", async () => {
    // A fresh operator, so the count does not lean on views the other cases committed.
    const heavy = await inviteOperator(test, owner, 'heavy-viewer@backoffice.test');
    const before = await bulkViews();
    for (let index = 0; index < 30; index += 1) {
      await view(viewOf(heavy));
    }
    expect(await bulkViews()).toBe(before);
    await view(viewOf(operator));
    expect(await bulkViews()).toBe(before);

    await view(viewOf(heavy));
    expect(await bulkViews()).toBe(before + 1);
    await view(viewOf(operator));
    expect(await bulkViews()).toBe(before + 1);

    // Views older than an hour no longer count.
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('AdminAuditEvent')} SET "occurredAt" = "occurredAt" - INTERVAL '2 hours'
       WHERE "action" = 'TARGET_VIEW' AND "actorAccountId" = $1`,
      [heavy.accountId],
    );
    await view(viewOf(heavy));
    expect(await bulkViews()).toBe(before + 1);
  });
});
