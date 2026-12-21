import { beforeEach, describe, expect, it } from 'vitest';
import { RoleAssignmentStore } from '../../src/access-control/roles/role-assignment.store.js';
import {
  issueOutOfBandPasswordReset,
  revokeOwner,
} from '../../src/admin-identity/owner-recovery/owner-recovery.js';
import { AdminSessionService } from '../../src/admin-identity/session/admin-session.service.js';
import { AdminAuditWriter } from '../../src/audit/admin-audit-writer.js';
import { OutOfBandOwnerActions } from '../../src/operations/out-of-band-owner-actions.js';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  passwordStep,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

const NEW_PASSWORD = 'a different battery staple';

describe('out-of-band owner commands (OA-R14)', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let owner: RegisteredOperator;
  let second: RegisteredOperator;

  // Every case starts from one bootstrapped owner and one operator without a role.
  beforeEach(async () => {
    sandbox = await createIntegrationSandbox('bo_owner_recovery');
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    second = await inviteOperator(test, owner, 'second@backoffice.test');
    return async () => {
      await test.close();
      await sandbox.cleanup();
    };
  }, 60_000);

  const deps = () => ({
    prisma: test.prisma,
    audit: test.app.get(AdminAuditWriter),
    roles: new RoleAssignmentStore(),
    sessions: test.app.get(AdminSessionService),
    clock: test.clock,
  });
  const makeOwner = (operator: RegisteredOperator) =>
    test.prisma.$transaction((tx) =>
      new RoleAssignmentStore().grant(tx, {
        accountId: operator.accountId,
        role: 'OWNER',
        approvalRequestId: null,
        now: test.clock.now(),
      }),
    );
  const systemRows = async () =>
    (
      await sandbox.admin.query<{
        action: string;
        targetId: string;
        actorAccountId: string | null;
      }>(
        `SELECT "action", "targetId", "actorAccountId" FROM ${sandbox.table('AdminAuditEvent')}
         WHERE "actorType" = 'SYSTEM' AND "action" IN ('OWNER_REVOKE', 'PASSWORD_RESET_ISSUE')`,
      )
    ).rows;
  const activeOwners = () =>
    test.prisma.$transaction((tx) => new RoleAssignmentStore().activeApprovers(tx, ['OWNER']));

  it('revokes one of two owners, ends its sessions and leaves a system audit row', async () => {
    await makeOwner(second);
    await revokeOwner(deps(), { email: owner.email });
    expect(await activeOwners()).toEqual([second.accountId]);
    await test.http.get('/auth/session').set(bearer(owner.token)).expect(401);
    await test.http.get('/auth/session').set(bearer(second.token)).expect(200);
    expect(await systemRows()).toEqual([
      { action: 'OWNER_REVOKE', targetId: owner.accountId, actorAccountId: null },
    ]);
  });

  it('refuses to revoke the last owner, an operator who is no owner, and an unknown or inactive account', async () => {
    await expect(revokeOwner(deps(), { email: owner.email })).rejects.toMatchObject({
      reason: 'last_owner',
    });
    await expect(revokeOwner(deps(), { email: second.email })).rejects.toMatchObject({
      reason: 'not_an_owner',
    });
    await expect(revokeOwner(deps(), { email: 'nobody@backoffice.test' })).rejects.toMatchObject({
      reason: 'no_active_account',
    });
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('AdminAccount')} SET "status" = 'DEACTIVATED', "deactivatedAt" = now() WHERE "id" = $1`,
      [second.accountId],
    );
    await expect(revokeOwner(deps(), { email: second.email })).rejects.toMatchObject({
      reason: 'no_active_account',
    });
    expect(await activeOwners()).toEqual([owner.accountId]);
    await test.http.get('/auth/session').set(bearer(owner.token)).expect(200);
    expect(await systemRows()).toEqual([]);
  });

  it('leaves one owner when two commands revoke the two owners at the same time', async () => {
    await makeOwner(second);
    const results = await Promise.allSettled([
      revokeOwner(deps(), { email: owner.email }),
      revokeOwner(deps(), { email: second.email }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await activeOwners()).toHaveLength(1);
    expect(await systemRows()).toHaveLength(1);
  });

  it('issues a working reset code when no other owner is active, as the system', async () => {
    const reset = await issueOutOfBandPasswordReset(deps(), { email: owner.email });
    expect(new Date(reset.expiresAt).getTime() - test.clock.now().getTime()).toBe(15 * 60_000);
    const { rows } = await sandbox.admin.query<{ issuedByAccountId: string | null }>(
      `SELECT "issuedByAccountId" FROM ${sandbox.table('AdminPasswordReset')} WHERE "id" = $1`,
      [reset.resetId],
    );
    expect(rows).toEqual([{ issuedByAccountId: null }]);
    expect(await systemRows()).toEqual([
      { action: 'PASSWORD_RESET_ISSUE', targetId: owner.accountId, actorAccountId: null },
    ]);
    await test.http
      .post('/auth/password-reset')
      .send({ code: reset.code, newPassword: NEW_PASSWORD })
      .expect(204);
    await passwordStep(test, owner.email, NEW_PASSWORD).expect(200);
  });

  it('refuses a reset code while another owner can issue one, and for an unknown account', async () => {
    await expect(
      issueOutOfBandPasswordReset(deps(), { email: second.email }),
    ).rejects.toMatchObject({ reason: 'another_owner_active' });
    await expect(
      issueOutOfBandPasswordReset(deps(), { email: 'nobody@backoffice.test' }),
    ).rejects.toMatchObject({ reason: 'no_active_account' });
    expect(await systemRows()).toEqual([]);
  });

  it('feeds the count the alert reads from the real audit rows', async () => {
    const count = async () => {
      await test.app.get(OutOfBandOwnerActions).collectOnce();
      return /backoffice_out_of_band_owner_action_rows\{[^}]*\} (\d+)/u.exec(
        await test.metrics.render(),
      )?.[1];
    };
    expect(await count()).toBe('0');
    await issueOutOfBandPasswordReset(deps(), { email: owner.email });
    expect(await count()).toBe('1');
  });
});
