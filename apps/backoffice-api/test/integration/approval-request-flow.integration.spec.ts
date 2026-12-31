import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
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
import { createRetainedDataKeys, RetainedDataFixture } from '../support/retained-data.js';

const DAY_MS = 24 * 60 * 60 * 1_000;

interface Made {
  readonly id: string;
  readonly contentDigest: string;
  /** What the audit rows of this request name, where that is not the request itself. */
  readonly target?: { readonly type: string; readonly id: string };
}

interface AuditRow {
  action: string;
  actorType: string;
  actorAccountId: string | null;
  targetType: string;
  targetId: string;
  result: string;
  selfApproved: boolean;
  reason: string | null;
  metadata: Record<string, unknown> | null;
}

type KindName = 'role' | 'legal' | 'retention';

/**
 * What the three request kinds share (operator-access.md OA-R9): a waiting request leaves that state once, by a decision,
 * a cancel of its requester or its expiry, and each way leaves its own audit row. What only one kind does is tested in
 * the suite of that kind.
 */
describe('approval requests of every kind', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let keys: ReturnType<typeof createRetainedDataKeys>;
  let retained: RetainedDataFixture;
  let owner: RegisteredOperator;
  let secondOwner: RegisteredOperator;
  let officer: RegisteredOperator;
  let secondOfficer: RegisteredOperator;
  let roleTarget: RegisteredOperator;

  const post = (operator: RegisteredOperator, path: string, body: object = {}, app = test) =>
    app.http.post(path).set(bearer(operator.token)).send(body);

  /** One document kind takes one first publication, so each approved publish request names another kind. */
  let documentKinds = [
    'TERMS_OF_SERVICE',
    'PERSONAL_DATA_COLLECTION_USE_CONSENT',
    'AGE_14_OR_ABOVE_NOTICE',
  ];

  async function legalRequest(documentKind: string): Promise<Made> {
    const lastMonth = new Date(test.clock.now().getTime() - 30 * DAY_MS).toISOString().slice(0, 10);
    const draft = await post(owner, '/legal/drafts', {
      source: 'editor',
      draft: {
        kind: documentKind,
        contentSchemaVersion: 1,
        title: '시험 문서',
        summaryItems: ['요약'],
        sections: [{ type: 'paragraph', text: '이 문서는 시험 문서입니다.' }],
        changeSummary: '시험 변경',
        noticeClass: 'INITIAL',
        consentRequired: false,
        proposedEffectiveDate: lastMonth,
      },
    }).expect(200);
    const made = await post(owner, `/legal/drafts/${draft.body.id as string}/publish-requests`, {
      revision: draft.body.revision as number,
    }).expect(200);
    return {
      id: made.body.id as string,
      contentDigest: made.body.contentDigest as string,
      target: { type: 'LEGAL_DOCUMENT_DRAFT', id: draft.body.id as string },
    };
  }

  const kinds = {
    role: {
      path: '/access/requests',
      requester: () => owner,
      decider: () => secondOwner,
      stranger: () => secondOwner,
      rejectReason: 'not needed',
      actions: {
        approve: 'ACCESS_REQUEST_APPROVE',
        reject: 'ACCESS_REQUEST_REJECT',
        cancel: 'ACCESS_REQUEST_CANCEL',
      },
      async make(): Promise<Made> {
        const made = await post(owner, '/access/requests', {
          kind: 'ROLE_GRANT',
          targetAccountId: roleTarget.accountId,
          targetRole: 'AUDITOR',
        }).expect(200);
        return { id: made.body.id as string, contentDigest: made.body.contentDigest as string };
      },
    },
    legal: {
      path: '/legal/requests',
      requester: () => owner,
      decider: () => secondOwner,
      stranger: () => secondOwner,
      rejectReason: 'wrong date',
      actions: {
        approve: 'LEGAL_PUBLISH_APPROVE',
        reject: 'LEGAL_PUBLISH_REJECT',
        cancel: 'LEGAL_REQUEST_CANCEL',
      },
      make: () => legalRequest(documentKinds[0]!),
    },
    retention: {
      path: '/retention/requests',
      requester: () => officer,
      decider: () => owner,
      stranger: () => secondOfficer,
      rejectReason: 'TARGET_TOO_BROAD',
      actions: {
        approve: 'RETENTION_REQUEST_APPROVE',
        reject: 'RETENTION_REQUEST_REJECT',
        cancel: 'RETENTION_REQUEST_CANCEL',
      },
      async make(): Promise<Made> {
        const { id } = await retained.identity(`${randomUUID()}@school.test`);
        const made = await post(officer, '/retention/requests', {
          kind: 'RETENTION_DISCLOSURE',
          reason: 'REPORT_REVIEW',
          evidenceDocumentNumber: `DOC-${randomUUID().slice(0, 8)}`,
          target: { type: 'RETAINED_IDENTITY', ids: [id] },
          identityItems: ['EMAIL'],
          includeExport: false,
        }).expect(200);
        const { request } = made.body as { request: Made };
        return { id: request.id, contentDigest: request.contentDigest };
      },
    },
  };

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_request_flow');
    keys = createRetainedDataKeys(sandbox);
    retained = new RetainedDataFixture(sandbox, keys);
    test = await startBackofficeTestApp(sandbox, new Date(), { env: keys.env });
    owner = await bootstrapOwner(test);
    secondOwner = await inviteOperator(test, owner, 'second-owner@backoffice.test');
    officer = await inviteOperator(test, owner, 'officer@backoffice.test');
    secondOfficer = await inviteOperator(test, owner, 'second-officer@backoffice.test');
    roleTarget = await inviteOperator(test, owner, 'role-target@backoffice.test');
    for (const [operator, role] of [
      [secondOwner, 'OWNER'],
      [officer, 'RETENTION_OFFICER'],
      [secondOfficer, 'RETENTION_OFFICER'],
    ] as const) {
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role", "grantedAt")
         VALUES ($1, $2, $3, now())`,
        [randomUUID(), operator.accountId, role],
      );
    }
    for (const operator of [owner, secondOwner, officer, secondOfficer]) {
      await reauthenticate(test, operator);
    }
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  // The next case asks for the same role again and publishes a document kind that has no version yet.
  afterEach(async () => {
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('AdminApprovalRequest')} SET "status" = 'CANCELLED', "closedAt" = now()
       WHERE "status" = 'PENDING'`,
    );
    await sandbox.admin.query(
      `UPDATE ${sandbox.table('AdminRoleAssignment')} SET "revokedAt" = now()
       WHERE "accountId" = $1 AND "revokedAt" IS NULL`,
      [roleTarget.accountId],
    );
    const { rows } = await sandbox.admin.query<{ kind: string }>(
      `SELECT DISTINCT "kind" FROM ${sandbox.table('LegalDocumentVersion')}`,
    );
    documentKinds = documentKinds.filter((one) => !rows.some((row) => row.kind === one));
  });

  const send = (
    name: KindName,
    action: 'approve' | 'reject' | 'cancel',
    made: Made,
    operator = action === 'cancel' ? kinds[name].requester() : kinds[name].decider(),
    app = test,
  ) =>
    post(
      operator,
      `${kinds[name].path}/${made.id}/${action}`,
      action === 'cancel'
        ? {}
        : {
            contentDigest: made.contentDigest,
            ...(action === 'reject' ? { reason: kinds[name].rejectReason } : {}),
          },
      app,
    );

  const stateOf = async (made: Made) => {
    const { rows } = await sandbox.admin.query<{
      status: string;
      closed: boolean;
      decidedBy: string | null;
    }>(
      `SELECT "status", "closedAt" IS NOT NULL AS closed, "decidedByAccountId" AS "decidedBy"
       FROM ${sandbox.table('AdminApprovalRequest')} WHERE "id" = $1`,
      [made.id],
    );
    return rows[0]!;
  };

  /** The audit rows of the request after the one of its creation. */
  const auditOf = async (made: Made): Promise<AuditRow[]> => {
    const { rows } = await sandbox.admin.query<AuditRow>(
      `SELECT "action", "actorType", "actorAccountId", "targetType", "targetId", "result", "selfApproved", "reason",
              "metadata"
       FROM ${sandbox.table('AdminAuditEvent')} WHERE "approvalRequestId" = $1
       ORDER BY "occurredAt", "id"`,
      [made.id],
    );
    return rows.slice(1);
  };

  const draftStatus = async (made: Made) => {
    const { rows } = await sandbox.admin.query<{ status: string }>(
      `SELECT "status" FROM ${sandbox.table('LegalDocumentDraft')} WHERE "id" = $1`,
      [made.target!.id],
    );
    return rows[0]!.status;
  };

  const expireNow = (made: Made) =>
    sandbox.admin.query(
      `UPDATE ${sandbox.table('AdminApprovalRequest')}
       SET "createdAt" = "createdAt" - interval '8 days', "expiresAt" = "expiresAt" - interval '8 days'
       WHERE "id" = $1`,
      [made.id],
    );

  const legalDecisions = async (decision: string) => {
    const rendered = await test.metrics.render();
    return rendered
      .split('\n')
      .filter(
        (line) =>
          line.startsWith('backoffice_legal_decisions_total{') &&
          line.includes(`decision="${decision}"`),
      )
      .reduce((sum, line) => sum + Number(line.split(' ').at(-1)), 0);
  };

  const securityEvents = async (event: string) =>
    Number(
      new RegExp(`backoffice_security_events_total\\{event="${event}"[^}]*\\} (\\d+)`, 'u').exec(
        await test.metrics.render(),
      )?.[1] ?? 0,
    );

  // The same exception for retention requests is tested with their evidence number (retention-disclosure suite).
  it.each(['role', 'legal'] as const)(
    'lets the only approver approve their own %s request with a reason, marked and counted',
    async (name) => {
      const kind = kinds[name];
      const setSecondOwner = (revokedAt: string) =>
        sandbox.admin.query(
          `UPDATE ${sandbox.table('AdminRoleAssignment')} SET "revokedAt" = ${revokedAt} WHERE "accountId" = $1`,
          [secondOwner.accountId],
        );
      const made = await kind.make();
      const approve = (reason?: string) =>
        post(owner, `${kind.path}/${made.id}/approve`, {
          contentDigest: made.contentDigest,
          ...(reason ? { reason } : {}),
        });
      await approve('not alone').expect(403);
      const [eventsBefore, decisionsBefore] = [
        await securityEvents('self_approval'),
        await legalDecisions('publish_approved'),
      ];
      await setSecondOwner('now()');
      try {
        await approve().expect(400);
        expect((await stateOf(made)).status).toBe('PENDING');
        await approve('sole approver').expect(200);
      } finally {
        await setSecondOwner('NULL');
      }
      expect(await stateOf(made)).toEqual({
        status: 'APPROVED',
        closed: true,
        decidedBy: owner.accountId,
      });
      expect(await auditOf(made)).toContainEqual({
        action: kind.actions.approve,
        actorType: 'ADMIN',
        actorAccountId: owner.accountId,
        targetType: name === 'legal' ? 'LEGAL_DOCUMENT_VERSION' : 'ADMIN_APPROVAL_REQUEST',
        targetId: name === 'legal' ? expect.any(String) : made.id,
        result: 'SUCCEEDED',
        selfApproved: true,
        reason: 'sole approver',
        metadata:
          name === 'legal'
            ? {
                kind: documentKinds[0],
                noticeClass: 'INITIAL',
                effectiveDate: expect.any(String),
                draftId: made.target!.id,
              }
            : null,
      });
      expect(await securityEvents('self_approval')).toBe(eventsBefore + 1);
      expect(await legalDecisions('publish_approved')).toBe(
        decisionsBefore + (name === 'legal' ? 1 : 0),
      );
    },
  );

  it('records and counts the grant and the revoke of an approved role change beside the approval', async () => {
    const before = [await securityEvents('role_granted'), await securityEvents('role_revoked')];
    const change = { role: 'AUDITOR', accountId: roleTarget.accountId };
    const byDecider = {
      actorType: 'ADMIN',
      actorAccountId: secondOwner.accountId,
      result: 'SUCCEEDED',
      selfApproved: false,
      reason: null,
    };
    let assignmentId: string | undefined;
    for (const [index, action] of (['ROLE_GRANT', 'ROLE_REVOKE'] as const).entries()) {
      const { body } = await post(owner, '/access/requests', {
        kind: action,
        targetAccountId: roleTarget.accountId,
        targetRole: 'AUDITOR',
      }).expect(200);
      const made = body as Made;
      await send('role', 'approve', made).expect(200);
      const held = await sandbox.admin.query<{ id: string }>(
        `SELECT "id" FROM ${sandbox.table('AdminRoleAssignment')} WHERE "accountId" = $1 AND "revokedAt" IS NULL`,
        [roleTarget.accountId],
      );
      expect(held.rows).toHaveLength(action === 'ROLE_GRANT' ? 1 : 0);
      assignmentId ??= held.rows[0]!.id;
      const audit = await auditOf(made);
      expect(audit).toHaveLength(2);
      expect(audit).toContainEqual({
        ...byDecider,
        action,
        targetType: 'ADMIN_ROLE_ASSIGNMENT',
        targetId: assignmentId,
        metadata: change,
      });
      expect(audit).toContainEqual({
        ...byDecider,
        action: 'ACCESS_REQUEST_APPROVE',
        targetType: 'ADMIN_APPROVAL_REQUEST',
        targetId: made.id,
        metadata: null,
      });
      expect([await securityEvents('role_granted'), await securityEvents('role_revoked')]).toEqual([
        before[0]! + 1,
        before[1]! + index,
      ]);
    }
  });

  it('records and counts the rejected and the approved withdrawal of a version', async () => {
    const published = await legalRequest('PRIVACY_POLICY');
    const { body } = await send('legal', 'approve', published).expect(200);
    const version = (body as { version: { id: string } }).version;
    // Only a scheduled version that is not the first of its kind is withdrawn.
    const { rows } = await sandbox.admin.query<{ effectiveDate: string }>(
      `UPDATE ${sandbox.table('LegalDocumentVersion')}
       SET "noticeClass" = 'GENERAL', "effectiveDate" = (now() + interval '30 days')::date
       WHERE "id" = $1 RETURNING to_char("effectiveDate", 'YYYY-MM-DD') AS "effectiveDate"`,
      [version.id],
    );
    const counts = async () => [
      await legalDecisions('withdraw_rejected'),
      await legalDecisions('withdraw_approved'),
    ];
    const [rejectedBefore, approvedBefore] = await counts();
    const row = {
      actorType: 'ADMIN',
      actorAccountId: secondOwner.accountId,
      targetType: 'LEGAL_DOCUMENT_VERSION',
      targetId: version.id,
      result: 'SUCCEEDED',
      selfApproved: false,
    };
    const ask = async () => {
      const made = await post(owner, `/legal/versions/${version.id}/withdraw-requests`).expect(200);
      return made.body as Made;
    };

    const rejected = await ask();
    await send('legal', 'reject', rejected).expect(200);
    expect(await auditOf(rejected)).toEqual([
      {
        ...row,
        action: 'LEGAL_WITHDRAW_REJECT',
        reason: kinds.legal.rejectReason,
        metadata: { kind: 'PRIVACY_POLICY', noticeClass: 'GENERAL' },
      },
    ]);
    expect(await counts()).toEqual([rejectedBefore! + 1, approvedBefore]);

    const approved = await ask();
    await send('legal', 'approve', approved).expect(200);
    expect(await auditOf(approved)).toEqual([
      {
        ...row,
        action: 'LEGAL_WITHDRAW_APPROVE',
        reason: null,
        metadata: {
          kind: 'PRIVACY_POLICY',
          noticeClass: 'GENERAL',
          effectiveDate: rows[0]!.effectiveDate,
          draftId: null,
        },
      },
    ]);
    expect(await counts()).toEqual([rejectedBefore! + 1, approvedBefore! + 1]);
  });

  describe.each(['role', 'legal', 'retention'] as const)('%s', (name) => {
    const kind = kinds[name];

    it('leaves one audit row for a rejection and one for a cancel', async () => {
      const rejectedBefore = await legalDecisions('publish_rejected');
      const rejected = await kind.make();
      await send(name, 'reject', rejected).expect(200);
      expect(await stateOf(rejected)).toEqual({
        status: 'REJECTED',
        closed: true,
        decidedBy: kind.decider().accountId,
      });
      const common = { actorType: 'ADMIN', result: 'SUCCEEDED', selfApproved: false };
      const targetOf = (made: Made) => ({
        targetType: made.target?.type ?? 'ADMIN_APPROVAL_REQUEST',
        targetId: made.target?.id ?? made.id,
      });
      expect(await auditOf(rejected)).toEqual([
        {
          ...common,
          ...targetOf(rejected),
          action: kind.actions.reject,
          actorAccountId: kind.decider().accountId,
          reason: kind.rejectReason,
          metadata: name === 'legal' ? { kind: documentKinds[0], noticeClass: 'INITIAL' } : null,
        },
      ]);
      expect((await legalDecisions('publish_rejected')) - rejectedBefore).toBe(
        name === 'legal' ? 1 : 0,
      );

      const cancelled = await kind.make();
      await send(name, 'cancel', cancelled).expect(200);
      expect(await stateOf(cancelled)).toEqual({
        status: 'CANCELLED',
        closed: true,
        decidedBy: null,
      });
      expect(await auditOf(cancelled)).toEqual([
        {
          ...common,
          ...targetOf(cancelled),
          action: kind.actions.cancel,
          actorAccountId: kind.requester().accountId,
          reason: null,
          metadata: name === 'legal' ? { kind: documentKinds[0] } : null,
        },
      ]);
    });

    it('decides nothing for a requester whose account is no longer active', async () => {
      const made = await kind.make();
      const setStatus = (status: string) =>
        sandbox.admin.query(
          `UPDATE ${sandbox.table('AdminAccount')} SET "status" = '${status}',
             "deactivatedAt" = ${status === 'ACTIVE' ? 'NULL' : 'now()'} WHERE "id" = $1`,
          [kind.requester().accountId],
        );
      await setStatus('DEACTIVATED');
      try {
        await send(name, 'approve', made).expect(409);
        await send(name, 'reject', made).expect(409);
      } finally {
        await setStatus('ACTIVE');
      }
      expect((await stateOf(made)).status).toBe('PENDING');
      await send(name, 'cancel', made).expect(200);
    });

    it('refuses the cancel of another operator and leaves the request waiting', async () => {
      const made = await kind.make();
      const refused = await send(name, 'cancel', made, kind.stranger()).expect(403);
      expect(refused.body.error.code).toBe('permission_denied');
      expect(await stateOf(made)).toEqual({ status: 'PENDING', closed: false, decidedBy: null });
      expect(await auditOf(made)).toEqual([]);
      await send(name, 'cancel', made).expect(200);
    });

    it('answers a second cancel, and a cancel of a decided request, as already closed', async () => {
      const cancelled = await kind.make();
      await send(name, 'cancel', cancelled).expect(200);
      const again = await send(name, 'cancel', cancelled).expect(409);
      expect(again.body.error.code).toBe('conflict');
      expect(await auditOf(cancelled)).toHaveLength(1);

      const rejected = await kind.make();
      await send(name, 'reject', rejected).expect(200);
      await send(name, 'cancel', rejected).expect(409);
      expect((await stateOf(rejected)).status).toBe('REJECTED');
    });

    it('closes a request past its expiry as expired instead of cancelling it', async () => {
      const made = await kind.make();
      await expireNow(made);
      const refused = await send(name, 'cancel', made).expect(409);
      expect(refused.body.error.code).toBe('conflict');
      expect(await stateOf(made)).toEqual({ status: 'EXPIRED', closed: true, decidedBy: null });
      // Only retention records an expiry (OA-R11); no kind records a cancel that did not happen.
      expect((await auditOf(made)).map((row) => [row.actorType, row.action, row.result])).toEqual(
        name === 'retention' ? [['SYSTEM', 'RETENTION_DISCLOSE', 'DENIED']] : [],
      );
      if (name === 'legal') expect(await draftStatus(made)).toBe('EDITING');
    });

    // An app with one connection: a decision whose transaction waited for another one would never get it.
    it('closes an expired request before the decision, not inside its transaction', async () => {
      const narrow = await startBackofficeTestApp(sandbox, test.clock.now(), {
        env: { ...keys.env, BACKOFFICE_DATABASE_POOL_MAX: '1' },
      });
      try {
        for (const action of ['approve', 'reject'] as const) {
          const made = await kind.make();
          await expireNow(made);
          await send(name, action, made, kind.decider(), narrow).expect(409);
          expect(await stateOf(made)).toEqual({ status: 'EXPIRED', closed: true, decidedBy: null });
        }
      } finally {
        await narrow.close();
      }
    });

    // Both requests have read the row as waiting and stand at its UPDATE when the row is let go, in the order they came.
    it.each([
      ['approve', 'cancel'],
      ['cancel', 'approve'],
    ] as const)('lets only the first of %s and %s through', async (first, second) => {
      const made = await kind.make();
      const { admin } = sandbox;
      const waiting = async (count: number) => {
        for (let tries = 0; tries < 200; tries += 1) {
          const { rows } = await admin.query<{ count: number }>(
            `SELECT count(*)::int AS count FROM pg_locks WHERE NOT granted AND
               (transactionid = pg_current_xact_id()::xid OR
                (locktype = 'tuple' AND relation = '${sandbox.table('AdminApprovalRequest')}'::regclass))`,
          );
          if (rows[0]!.count === count) return;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error(`${count} requests never waited for the row`);
      };
      const answers: Promise<{ status: number }>[] = [];
      await admin.query('BEGIN');
      try {
        await admin.query(
          `SELECT 1 FROM ${sandbox.table('AdminApprovalRequest')} WHERE "id" = $1 FOR UPDATE`,
          [made.id],
        );
        for (const action of [first, second]) {
          answers.push(Promise.resolve(send(name, action, made)));
          await waiting(answers.length);
        }
      } finally {
        await admin.query('COMMIT');
      }
      expect((await Promise.all(answers)).map((answer) => answer.status)).toEqual([200, 409]);
      expect((await stateOf(made)).status).toBe(first === 'approve' ? 'APPROVED' : 'CANCELLED');
      expect((await auditOf(made)).map((row) => row.action)).toEqual(
        name === 'role' && first === 'approve'
          ? expect.arrayContaining(['ROLE_GRANT', kind.actions.approve])
          : [kind.actions[first]],
      );
    });
  });
});
