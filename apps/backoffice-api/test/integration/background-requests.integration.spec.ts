import { randomUUID } from 'node:crypto';
import {
  backofficeSupportTicketDetailResponseSchema,
  backofficeSupportTicketStateResponseSchema,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  loginWithPasskey,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

const MINUTE = 60_000;

/**
 * What an open inquiry asks on its own (README §10): whether it changed, and its text again once it did. Neither is the
 * operator's activity (operator-access.md OA-R3), and only the text is a view (OA-R12).
 */
describe('requests an open screen makes on its own', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let support: RegisteredOperator;
  let editor: RegisteredOperator;
  let token: string;
  let ticketId: string;

  const grantRole = (operator: RegisteredOperator, role: string) =>
    sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role") VALUES ($1, $2, $3)`,
      [randomUUID(), operator.accountId, role],
    );
  const get = (path: string, as = token) => test.http.get(path).set(bearer(as));
  const state = () => get(`/support/tickets/${ticketId}/state`);
  const latest = () => get(`/support/tickets/${ticketId}/latest`);
  const opened = () => get(`/support/tickets/${ticketId}`);
  const views = async () =>
    (
      await sandbox.admin.query<{ action: string; metadata: unknown }>(
        `SELECT "action", "metadata" FROM ${sandbox.table('AdminAuditEvent')} WHERE "targetId" = $1`,
        [ticketId],
      )
    ).rows;
  const lastActivity = async () =>
    (
      await sandbox.admin.query<{ at: Date }>(
        `SELECT "lastActivityAt" AS at FROM ${sandbox.table('AdminSession')}
         WHERE "tokenHash" = encode(sha256(convert_to($1, 'UTF8')), 'hex')`,
        [token],
      )
    ).rows[0]!.at.getTime();

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_background');
    test = await startBackofficeTestApp(sandbox);
    const owner = await bootstrapOwner(test);
    support = await inviteOperator(test, owner, 'support@backoffice.test');
    editor = await inviteOperator(test, owner, 'editor@backoffice.test');
    await grantRole(support, 'SUPPORT_OPERATOR');
    await grantRole(editor, 'CONTENT_EDITOR');
  });

  beforeEach(async () => {
    // Leave the process-wide login rate window between tests.
    test.clock.advance(MINUTE + 1_000);
    token = await loginWithPasskey(test, support);
    const memberId = randomUUID();
    ticketId = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('UserAccount')} ("id", "email", "emailNormalized") VALUES ($1, $2, $2)`,
      [memberId, `${memberId}@member.test`],
    );
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('SupportTicket')} ("id", "requesterUserId", "category", "subject", "status")
       VALUES ($1, $2, 'ACCOUNT', 'private subject', 'OPEN')`,
      [ticketId, memberId],
    );
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('SupportTicketMessage')} ("id", "ticketId", "senderType", "body")
       VALUES ($1, $2, 'USER', 'private question')`,
      [randomUUID(), ticketId],
    );
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  it('answer the state without the subject, the text or the member, and record no view', async () => {
    const answer = await state().expect(200);
    const { ticket } = backofficeSupportTicketDetailResponseSchema.parse(
      (await opened().expect(200)).body,
    );
    expect(backofficeSupportTicketStateResponseSchema.parse(answer.body)).toEqual({
      status: ticket.status,
      statusChangedAt: ticket.statusChangedAt,
    });
    // The one row is the opening above.
    expect(await views()).toHaveLength(1);
    await state().expect(200);
    expect(await views()).toHaveLength(1);
  });

  it('answer the same text as an opening does, and record one view for each read', async () => {
    const first = await latest().expect(200);
    expect(await views()).toEqual([
      { action: 'TARGET_VIEW', metadata: { purpose: 'SUPPORT_HANDLING' } },
    ]);
    expect(first.body).toEqual((await opened().expect(200)).body);
    expect(await views()).toHaveLength(2);
  });

  it('need the permission that opens the ticket', async () => {
    const other = await loginWithPasskey(test, editor);
    await get(`/support/tickets/${ticketId}/state`, other).expect(403);
    await get(`/support/tickets/${ticketId}/latest`, other).expect(403);
    await get(`/support/tickets/${randomUUID()}/state`).expect(404);
    expect(await views()).toEqual([]);
  });

  it('do not keep an unattended session: it ends 15 minutes after the last thing the operator did', async () => {
    await opened().expect(200);
    const attended = await lastActivity();
    for (let minutes = 0; minutes < 14; minutes += 1) {
      test.clock.advance(MINUTE);
      await state().expect(200);
      await latest().expect(200);
    }
    expect(await lastActivity()).toBe(attended);

    test.clock.advance(MINUTE);
    const ended = await state().expect(401);
    expect((ended.body as { error: { code: string } }).error.code).toBe('session_expired');
    await opened().expect(401);
  });

  it('leave the operator’s own requests to keep the session', async () => {
    test.clock.advance(14 * MINUTE);
    await opened().expect(200);
    test.clock.advance(14 * MINUTE);
    await state().expect(200);
  });
});
