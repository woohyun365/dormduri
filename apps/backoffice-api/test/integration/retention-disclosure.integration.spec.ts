import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import {
  retentionDisclosureResponseSchema,
  retentionLookupResponseSchema,
  retentionRequestDetailResponseSchema,
  retentionRequestListResponseSchema,
  retentionVaultObjectLookupResponseSchema,
  type RetentionRequest,
} from '@repo/shared/backoffice';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BackofficeDisclosurePrisma } from '../../src/platform/database/backoffice-prisma.js';
import { BackofficeLogger } from '../../src/platform/observability/backoffice-logger.js';
import { DisclosureDenials } from '../../src/retention/disclosure-denials.js';
import { OPENABLE_VAULT_TARGETS } from '../../src/retention/retained-payloads.js';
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

interface AuditRow {
  id: string;
  actorType: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  result: string;
  selfApproved: boolean;
  reason: string | null;
  metadata: Record<string, unknown> | null;
}

/** Lookup, request, decision and the one opening of retained personal data (operator-access.md OA-R11). */
describe('retained data disclosure', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let retained: RetainedDataFixture;
  let owner: RegisteredOperator;
  let officer: RegisteredOperator;
  let otherOfficer: RegisteredOperator;
  let denials: DisclosureDenials;
  const logLines: string[] = [];

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_disclosure');
    const keys = createRetainedDataKeys(sandbox);
    retained = new RetainedDataFixture(sandbox, keys);
    test = await startBackofficeTestApp(sandbox, new Date(), {
      env: keys.env,
      logger: new BackofficeLogger(
        'debug',
        new Writable({
          write(chunk: Buffer, _encoding, done) {
            logLines.push(chunk.toString('utf8'));
            done();
          },
        }),
      ),
    });
    owner = await bootstrapOwner(test);
    officer = await officerAccount('officer@backoffice.test');
    otherOfficer = await officerAccount('officer-two@backoffice.test');
    await reauthenticate(test, owner);
    denials = test.app.get(DisclosureDenials, { strict: false });
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  async function giveRetentionRole(operator: RegisteredOperator): Promise<void> {
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role", "grantedAt")
       VALUES ($1, $2, 'RETENTION_OFFICER', now())`,
      [randomUUID(), operator.accountId],
    );
  }

  async function officerAccount(email: string): Promise<RegisteredOperator> {
    const operator = await inviteOperator(test, owner, email);
    await giveRetentionRole(operator);
    await reauthenticate(test, operator);
    return operator;
  }

  const post = (operator: RegisteredOperator, path: string, body: object = {}) =>
    test.http.post(`/retention/${path}`).set(bearer(operator.token)).send(body);
  const get = (operator: RegisteredOperator, path: string) =>
    test.http.get(`/retention/${path}`).set(bearer(operator.token));

  const identityRequest = (ids: string[], more: object = {}) => ({
    kind: 'RETENTION_DISCLOSURE',
    reason: 'LAW_ENFORCEMENT_REQUEST',
    evidenceDocumentNumber: `DOC-${randomUUID().slice(0, 8)}`,
    target: { type: 'RETAINED_IDENTITY', ids },
    identityItems: ['EMAIL'],
    ...more,
  });
  const vaultRequest = (ids: string[], more: object = {}) => ({
    kind: 'RETENTION_DISCLOSURE',
    reason: 'REPORT_REVIEW',
    evidenceDocumentNumber: `REPORT-${randomUUID().slice(0, 8)}`,
    target: { type: 'RETAINED_VAULT_OBJECT', ids },
    ...more,
  });

  async function request(body: object, by = officer): Promise<RetentionRequest> {
    const response = await post(by, 'requests', body).expect(200);
    return retentionRequestDetailResponseSchema.parse(response.body).request;
  }

  async function approve(pending: RetentionRequest, by = owner): Promise<RetentionRequest> {
    const response = await post(by, `requests/${pending.id}/approve`, {
      contentDigest: pending.contentDigest,
    }).expect(200);
    return retentionRequestDetailResponseSchema.parse(response.body).request;
  }

  const approved = async (body: object) => approve(await request(body));

  async function detail(id: string): Promise<RetentionRequest> {
    const response = await get(owner, `requests/${id}`).expect(200);
    return retentionRequestDetailResponseSchema.parse(response.body).request;
  }

  async function auditRows(where: string, value: string): Promise<AuditRow[]> {
    const { rows } = await sandbox.admin.query<AuditRow>(
      `SELECT "id", "actorType", "action", "targetType", "targetId", "result", "selfApproved", "reason", "metadata"
       FROM ${sandbox.table('AdminAuditEvent')} WHERE ${where} ORDER BY "occurredAt", "id"`,
      [value],
    );
    return rows;
  }
  /** The openings of a request in the audit, as `result cause`. */
  const openings = async (id: string) =>
    (await auditRows(`"action" = 'RETENTION_DISCLOSE' AND "approvalRequestId" = $1`, id)).map(
      (row) => [row.actorType, row.result, row.metadata?.cause ?? null],
    );

  async function accessLog(id: string) {
    const { rows } = await sandbox.admin.query<{
      auditEventId: string;
      targetId: string;
      vaultTarget: string | null;
      accessReason: string;
      result: string;
      disclosedFields: unknown;
      days: number;
    }>(
      `SELECT "adminAuditEventId" AS "auditEventId", COALESCE("retainedIdentityId", "retainedVaultObjectId") AS "targetId",
              "vaultTarget", "accessReason", "result", "disclosedFields",
              EXTRACT(DAY FROM "logRetentionHoldUntil" - "createdAt")::int AS "days"
       FROM ${sandbox.table('RetentionAccessLog')} WHERE "adminApprovalRequestId" = $1
       ORDER BY "createdAt", "id"`,
      [id],
    );
    return rows;
  }

  /** Every refusal and failure of a request has one DENIED row per target, named by its audit row. */
  async function expectPairs(id: string, targets: number): Promise<void> {
    const rows = (await auditRows(`"approvalRequestId" = $1`, id)).filter(
      (row) =>
        (row.action === 'RETENTION_DISCLOSE' && row.result !== 'SUCCEEDED') ||
        ['RETENTION_REQUEST_REJECT', 'RETENTION_REQUEST_CANCEL'].includes(row.action),
    );
    expect(rows.length).toBeGreaterThan(0);
    const log = await accessLog(id);
    for (const row of rows) {
      const paired = log.filter((entry) => entry.auditEventId === row.id);
      expect(new Set(paired.map((entry) => entry.targetId)).size, row.action).toBe(targets);
      expect(paired, row.action).toHaveLength(targets);
      expect(new Set(paired.map((entry) => entry.result))).toEqual(new Set(['DENIED']));
    }
  }

  const age = (id: string, column: 'closedAt' | 'expiresAt', interval: string) =>
    sandbox.admin.query(
      `UPDATE ${sandbox.table('AdminApprovalRequest')} SET "${column}" = "${column}" - $2::interval WHERE "id" = $1`,
      [id, interval],
    );

  const metric = async (pattern: RegExp) => Number(pattern.exec(await test.metrics.render())?.[1]);
  const securityEvents = (event: string) =>
    metric(new RegExp(`backoffice_security_events_total\\{event="${event}"[^}]*\\} (\\d+)`, 'u'));
  const missingRecords = () => metric(/backoffice_disclosure_missing_records\{[^}]*\} (\d+)/u);

  describe('lookup', () => {
    it('finds every anchor of an email whatever its case, and records ids but never the email', async () => {
      const first = await retained.identity(
        'Leaver.One@school.test',
        new Date('2026-01-02T00:00:00Z'),
      );
      const second = await retained.identity(
        'leaver.one@school.test',
        new Date('2026-05-02T00:00:00Z'),
      );
      await retained.identity('someone.else@school.test');
      const response = await post(officer, 'lookups/identities', {
        email: '  LEAVER.one@School.test ',
      }).expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const { identities } = retentionLookupResponseSchema.parse(response.body);
      expect(identities.map((identity) => identity.retainedIdentityId)).toEqual([
        second.id,
        first.id,
      ]);
      expect(JSON.stringify(response.body)).not.toMatch(/school\.test/iu);
      for (const { id } of [first, second]) {
        expect(await auditRows('"targetId" = $1', id)).toMatchObject([
          {
            action: 'RETENTION_LOOKUP',
            targetType: 'RETAINED_IDENTITY',
            result: 'SUCCEEDED',
            metadata: { lookup: 'IDENTITY_EMAIL', found: 2 },
          },
        ]);
      }
    });

    it('records a lookup that finds nothing without a target', async () => {
      const before = await auditRows('"action"::text = $1', 'RETENTION_LOOKUP');
      const none = await post(officer, 'lookups/identities', { email: 'nobody@school.test' });
      expect(none.body).toEqual({ identities: [] });
      await post(officer, 'lookups/vault-objects', { retainedVaultObjectId: randomUUID() }).expect(
        200,
      );
      const known = new Set(before.map((row) => row.id));
      const added = (await auditRows('"action"::text = $1', 'RETENTION_LOOKUP')).filter(
        (row) => !known.has(row.id),
      );
      expect(added).toMatchObject([
        { targetType: null, targetId: null, metadata: { lookup: 'IDENTITY_EMAIL', found: 0 } },
        { targetType: null, targetId: null, metadata: { lookup: 'VAULT_OBJECT_ID', found: 0 } },
      ]);
    });

    it('pages the vault objects of an anchor newest first and leaves out one that cannot open', async () => {
      const { id } = await retained.identity('paged@school.test');
      const at = (day: number) => new Date(Date.UTC(2026, 2, day));
      const oldest = await retained.chatMessage(id, 'one', at(1));
      const sameTime = await retained.chatMessages(id, ['two', 'three'], at(2));
      const unopenable = await retained.chatMessage(id, 'four', at(3));
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('RetainedVaultObject')} SET "encryptedPayload" = NULL WHERE "id" = $1`,
        [unopenable],
      );
      const list = { retainedIdentityId: id, target: 'CHAT_MESSAGE_BODY', limit: 2 };
      const first = retentionVaultObjectLookupResponseSchema.parse(
        (await post(officer, 'lookups/vault-objects', list).expect(200)).body,
      );
      expect(first.objects.map((object) => object.retainedVaultObjectId)).toEqual(
        [...sameTime].sort().reverse(),
      );
      const next = retentionVaultObjectLookupResponseSchema.parse(
        (await post(officer, 'lookups/vault-objects', { ...list, ...first.nextPage }).expect(200))
          .body,
      );
      expect(next.objects.map((object) => object.retainedVaultObjectId)).toEqual([oldest]);
      expect(next.nextPage).toBeNull();
    });

    it('finds a message with no anchor by its own id', async () => {
      const id = await retained.chatMessage(null, 'no anchor');
      const response = await post(officer, 'lookups/vault-objects', {
        retainedVaultObjectId: id,
      }).expect(200);
      expect(response.body).toMatchObject({
        objects: [
          { retainedVaultObjectId: id, target: 'CHAT_MESSAGE_BODY', activeHoldReasons: [] },
        ],
        nextPage: null,
      });
    });
  });

  describe('request', () => {
    it('keeps the counts it was made with, and has none once its audit row is purged', async () => {
      const { id } = await retained.identity('counts@school.test');
      const objects = await retained.chatMessages(id, ['a', 'b', 'c']);
      const made = await request(vaultRequest(objects));
      const counts = [{ target: 'CHAT_MESSAGE_BODY', count: 3 }];
      expect(made).toMatchObject({
        status: 'PENDING',
        decisionReason: null,
        vaultObjectCounts: counts,
      });
      expect(await auditRows('"approvalRequestId" = $1', made.id)).toMatchObject([
        {
          action: 'RETENTION_DISCLOSURE_REQUEST',
          targetType: 'ADMIN_APPROVAL_REQUEST',
          metadata: {
            accessReason: 'REPORT_REVIEW',
            targetType: 'RETAINED_VAULT_OBJECT',
            targetCount: 3,
            includeExport: false,
            count_CHAT_MESSAGE_BODY: 3,
          },
        },
      ]);
      await retained.remove('RetainedVaultObject', objects[0]!);
      expect((await detail(made.id)).vaultObjectCounts).toEqual(counts);
      const listed = retentionRequestListResponseSchema.parse(
        (await get(officer, 'requests?status=PENDING&limit=100').expect(200)).body,
      );
      expect(listed.requests.find((row) => row.id === made.id)?.vaultObjectCounts).toEqual(counts);

      await sandbox.admin.query(
        `DELETE FROM ${sandbox.table('AdminAuditEvent')} WHERE "approvalRequestId" = $1`,
        [made.id],
      );
      expect((await detail(made.id)).vaultObjectCounts).toEqual([]);
    });

    it('has no counts for retained identities', async () => {
      const { id } = await retained.identity('identity-counts@school.test');
      expect((await request(identityRequest([id]))).vaultObjectCounts).toEqual([]);
    });

    it('refuses a hold that is too long or has no target, a missing or unopenable target and an export without its reason', async () => {
      const { id } = await retained.identity('refused@school.test');
      const unopenable = await retained.chatMessage(id, 'failed');
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('RetainedVaultObject')} SET "state" = 'FAILED_MANUAL_REVIEW' WHERE "id" = $1`,
        [unopenable],
      );
      const hold = (holdId: string, days: number) => ({
        kind: 'RETENTION_HOLD',
        reason: 'DISPUTE_RESPONSE',
        evidenceDocumentNumber: 'HOLD-1',
        target: { type: 'RETAINED_IDENTITY', ids: [holdId] },
        holdUntil: new Date(test.clock.now().getTime() + days * 86_400_000).toISOString(),
      });
      for (const body of [
        hold(id, 3 * 366 + 1),
        hold(randomUUID(), 30),
        identityRequest([id, randomUUID()]),
        vaultRequest([unopenable]),
        vaultRequest([await retained.chatMessage(id, 'export')], { includeExport: true }),
      ]) {
        const response = await post(officer, 'requests', body).expect(400);
        expect(response.body).toMatchObject({ error: { code: 'invalid_request' } });
      }
    });

    it('refuses the same request while one waits, whatever the order of its targets', async () => {
      const first = await retained.identity('twice-a@school.test');
      const second = await retained.identity('twice-b@school.test');
      const body = identityRequest([first.id, second.id]);
      await request(body);
      await post(officer, 'requests', {
        ...body,
        target: { type: 'RETAINED_IDENTITY', ids: [second.id, first.id] },
      }).expect(409);
    });
  });

  describe('decision', () => {
    it('rejects with a code, which only a rejected request carries, and pairs the refusal', async () => {
      const { id } = await retained.identity('rejected@school.test');
      const made = await request(identityRequest([id]));
      await post(officer, `requests/${made.id}/reject`, {
        contentDigest: made.contentDigest,
        reason: 'WRONG_TARGET',
      }).expect(403);
      const response = await post(owner, `requests/${made.id}/reject`, {
        contentDigest: made.contentDigest,
        reason: 'WRONG_TARGET',
      }).expect(200);
      expect(response.body).toMatchObject({
        request: { status: 'REJECTED', decisionReason: 'WRONG_TARGET' },
      });
      await expectPairs(made.id, 1);
      expect((await approved(identityRequest([id]))).decisionReason).toBeNull();
    });

    it('lets only the requester cancel, once', async () => {
      const { id } = await retained.identity('cancelled@school.test');
      const made = await request(identityRequest([id]));
      await post(otherOfficer, `requests/${made.id}/cancel`).expect(403);
      const response = await post(officer, `requests/${made.id}/cancel`).expect(200);
      expect(response.body).toMatchObject({
        request: { status: 'CANCELLED', decisionReason: null },
      });
      await post(officer, `requests/${made.id}/cancel`).expect(409);
      await expectPairs(made.id, 1);
    });

    it('refuses a changed digest and an inactive requester', async () => {
      const { id } = await retained.identity('stale@school.test');
      const leaving = await officerAccount('leaving@backoffice.test');
      const made = await request(identityRequest([id]), leaving);
      await post(owner, `requests/${made.id}/approve`, { contentDigest: '0'.repeat(64) }).expect(
        409,
      );
      await test.http
        .post(`/accounts/${leaving.accountId}/deactivate`)
        .set(bearer(owner.token))
        .send({ reason: 'left' })
        .expect(204);
      await post(owner, `requests/${made.id}/approve`, {
        contentDigest: made.contentDigest,
      }).expect(409);
      expect((await detail(made.id)).status).toBe('PENDING');
    });

    it('marks and alerts the approval of an own request by the only approver', async () => {
      const { id } = await retained.identity('self@school.test');
      await giveRetentionRole(owner);
      const before = await securityEvents('self_approval');
      try {
        const own = await approve(await request(identityRequest([id]), owner));
        expect(own).toMatchObject({ status: 'APPROVED', selfApproved: true, decisionReason: null });
        expect(await securityEvents('self_approval')).toBe(before + 1);
        const rows = await auditRows('"approvalRequestId" = $1', own.id);
        expect(rows.at(-1)).toMatchObject({
          action: 'RETENTION_REQUEST_APPROVE',
          selfApproved: true,
          reason: null,
        });
      } finally {
        await sandbox.admin.query(
          `UPDATE ${sandbox.table('AdminRoleAssignment')} SET "revokedAt" = now()
           WHERE "accountId" = $1 AND "role" = 'RETENTION_OFFICER'`,
          [owner.accountId],
        );
      }
    });
  });

  describe('opening', () => {
    it('opens the requested items of an anchor once, after the approval', async () => {
      const identity = await retained.identity('once@school.test');
      const made = await request(identityRequest([identity.id]));
      await post(officer, `requests/${made.id}/open`).expect(409);
      await approve(made);
      const response = await post(officer, `requests/${made.id}/open`).expect(200);
      expect(response.headers['cache-control']).toBe('no-store');
      const opened = retentionDisclosureResponseSchema.parse(response.body);
      expect(opened).toMatchObject({
        requestId: made.id,
        openedByAccountId: officer.accountId,
        includeExport: false,
        identities: [{ retainedIdentityId: identity.id, email: 'once@school.test' }],
        vaultObjects: [],
        unavailable: [],
      });
      expect(JSON.stringify(response.body)).not.toContain(identity.userId);
      expect((await detail(made.id)).consumedAt).toBe(opened.openedAt);
      await post(officer, `requests/${made.id}/open`).expect(409);
      expect(await openings(made.id)).toEqual([
        ['ADMIN', 'DENIED', 'not_approved'],
        ['ADMIN', 'SUCCEEDED', null],
        ['ADMIN', 'DENIED', 'already_opened'],
      ]);
      // The opening names its reason code in the audit row itself (OA-R12).
      const audited = await auditRows(
        `"action" = 'RETENTION_DISCLOSE' AND "approvalRequestId" = $1`,
        made.id,
      );
      expect(audited.find((row) => row.result === 'SUCCEEDED')?.metadata).toEqual({
        accessReason: 'LAW_ENFORCEMENT_REQUEST',
        targetType: 'RETAINED_IDENTITY',
        targetCount: 1,
        includeExport: false,
      });
      expect((await accessLog(made.id)).filter((row) => row.result !== 'DENIED')).toMatchObject([
        {
          targetId: identity.id,
          vaultTarget: null,
          accessReason: 'LAW_ENFORCEMENT_REQUEST',
          result: 'DISCLOSED',
          disclosedFields: ['EMAIL'],
          days: 1095,
        },
      ]);
      await expectPairs(made.id, 1);
    });

    it('opens several messages at once, logs each, and lists the one that is gone', async () => {
      const { id } = await retained.identity('several@school.test');
      const objects = await retained.chatMessages(id, ['first body', 'second body', 'third body']);
      const ready = await approved(
        vaultRequest(objects, { reason: 'DISPUTE_RESPONSE', includeExport: true }),
      );
      await retained.remove('RetainedVaultObject', objects[2]!);
      const response = await post(officer, `requests/${ready.id}/open`).expect(200);
      const opened = retentionDisclosureResponseSchema.parse(response.body);
      expect(opened.includeExport).toBe(true);
      expect(opened.vaultObjects.map((object) => object.payload.body).sort()).toEqual([
        'first body',
        'second body',
      ]);
      expect(opened.unavailable).toEqual([{ type: 'RETAINED_VAULT_OBJECT', id: objects[2] }]);
      const log = await accessLog(ready.id);
      expect(log.map((row) => [row.targetId, row.vaultTarget, row.result]).sort()).toEqual(
        [
          [objects[0], 'CHAT_MESSAGE_BODY', 'EXPORTED'],
          [objects[1], 'CHAT_MESSAGE_BODY', 'EXPORTED'],
          [objects[2], null, 'DENIED'],
        ].sort(),
      );
      expect(new Set(log.map((row) => row.auditEventId)).size).toBe(1);
    });

    it('opens every kind that has a parser with its own key, and counts each kind of the request', async () => {
      const at = '2026-11-22T14:03:20.000Z';
      const { id } = await retained.identity('kinds@school.test');
      const kinds = [
        [
          'CHAT_MESSAGE_BODY',
          'CHAT_BODY',
          {
            schemaVersion: 1,
            messageId: 'message',
            threadId: 'thread',
            senderParticipantId: null,
            sentAt: at,
            body: 'a kept message',
            bodyVersionAtRetention: 1,
            retainedAt: at,
            tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
            identityLinkReviewedAt: null,
          },
        ],
        [
          'SEASON_PROFILE_HISTORY',
          'SEASON_PROFILE_HISTORY',
          { schemaVersion: 1, history: { id: 'history', participantId: 'participant' } },
        ],
        [
          'MATCH_HISTORY_ENTRY',
          'MATCH_HISTORY',
          { schemaVersion: 1, subjectRole: 'VIEWER', entry: { id: 'entry', matchScore: 81 } },
        ],
        [
          'NICKNAME_AUDIT_EVENT',
          'NICKNAME_AUDIT',
          {
            schemaVersion: 2,
            eventId: 'event',
            previousNickname: 'before',
            nextNickname: 'after',
            changedAt: at,
            changedBySubject: true,
          },
        ],
        [
          'ACADEMIC_IDENTITY_AUDIT_EVENT',
          'ACADEMIC_IDENTITY_AUDIT',
          {
            schemaVersion: 2,
            eventId: 'event',
            previousCollegeCode: 'IT',
            nextCollegeCode: 'ART',
            previousBirthYear: 2004,
            nextBirthYear: 2005,
            changedAt: at,
            changedBySubject: false,
          },
        ],
        [
          'AUTH_SECURITY_RECORD',
          'AUTH_SECURITY_RECORD',
          { schemaVersion: 1, sessions: [{ id: 'session', deviceName: 'browser' }] },
        ],
      ] as const;
      expect(kinds.map(([target]) => target).sort()).toEqual([...OPENABLE_VAULT_TARGETS].sort());
      const objects: string[] = [];
      for (const [target, purpose, plaintext] of kinds) {
        objects.push(await retained.vaultObject(id, target, purpose, plaintext));
      }
      objects.push(await retained.chatMessage(id, 'another message'));
      const made = await request(vaultRequest(objects));
      expect(new Map(made.vaultObjectCounts.map(({ target, count }) => [target, count]))).toEqual(
        new Map(kinds.map(([target]) => [target, target === 'CHAT_MESSAGE_BODY' ? 2 : 1])),
      );
      await approve(made);
      const opened = retentionDisclosureResponseSchema.parse(
        (await post(officer, `requests/${made.id}/open`).expect(200)).body,
      );
      expect(opened.unavailable).toEqual([]);
      expect(opened.vaultObjects).toHaveLength(objects.length);
      for (const [index, [target, , plaintext]] of kinds.entries()) {
        const object = opened.vaultObjects.find(
          (one) => one.retainedVaultObjectId === objects[index],
        );
        expect([object?.target, object?.payload]).toEqual([target, plaintext]);
      }
    });

    it('lets one of two openings at the same time through', async () => {
      const { id } = await retained.identity('race@school.test');
      const ready = await approved(identityRequest([id]));
      const answers = await Promise.all([
        post(officer, `requests/${ready.id}/open`),
        post(officer, `requests/${ready.id}/open`),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      expect((await openings(ready.id)).map(([, result]) => result).sort()).toEqual([
        'DENIED',
        'SUCCEEDED',
      ]);
      await expectPairs(ready.id, 1);
    });

    it('refuses another officer and an approval older than 24 hours', async () => {
      const { id } = await retained.identity('window@school.test');
      const ready = await approved(identityRequest([id]));
      const foreign = await post(otherOfficer, `requests/${ready.id}/open`).expect(403);
      expect(foreign.body).toMatchObject({ error: { code: 'permission_denied' } });
      await age(ready.id, 'closedAt', '24 hours');
      await post(officer, `requests/${ready.id}/open`).expect(409);
      await denials.collectOnce();
      expect(await openings(ready.id)).toEqual([
        ['ADMIN', 'DENIED', 'not_requester'],
        ['ADMIN', 'DENIED', 'approval_expired'],
      ]);
      await expectPairs(ready.id, 1);
      await post(officer, `requests/${randomUUID()}/open`).expect(404);
    });

    it('opens nothing and keeps the approval when the audit row cannot be written (OA-R7)', async () => {
      const { id } = await retained.identity('audit-fails@school.test');
      const ready = await approved(identityRequest([id]));
      const table = sandbox.table('AdminAuditEvent');
      await sandbox.admin.query(`REVOKE INSERT ON ${table} FROM backoffice_runtime`);
      try {
        const response = await post(officer, `requests/${ready.id}/open`).expect(500);
        expect(JSON.stringify(response.body)).not.toContain('audit-fails@school.test');
      } finally {
        await sandbox.admin.query(
          `GRANT INSERT ("id", "actorType", "actorAccountId", "sessionId", "accessPath", "action", "targetType", "targetId",
             "approvalRequestId", "result", "selfApproved", "reason", "requestId", "metadata") ON ${table} TO backoffice_runtime`,
        );
      }
      expect((await detail(ready.id)).consumedAt).toBeNull();
      expect(await accessLog(ready.id)).toEqual([]);
      await post(officer, `requests/${ready.id}/open`).expect(200);
    });

    it('keeps the approval while the one disclosure connection is taken, and gets the late one back', async () => {
      const { id } = await retained.identity('busy@school.test');
      const ready = await approved(identityRequest([id]));
      const disclosure = test.app.get(BackofficeDisclosurePrisma);
      let free = () => {};
      const held = disclosure.$transaction(
        async (tx) => {
          await tx.retainedIdentity.count();
          await new Promise<void>((resolve) => {
            free = resolve;
          });
        },
        { timeout: 20_000 },
      );
      const started = Date.now();
      await post(officer, `requests/${ready.id}/open`).expect(500);
      expect(Date.now() - started).toBeLessThan(4_000);
      free();
      await held;
      expect((await detail(ready.id)).consumedAt).toBeNull();
      expect(await openings(ready.id)).toEqual([]);
      await post(officer, `requests/${ready.id}/open`).expect(200);
    });

    it('raises the bulk view alert when an hour of openings passes 30 targets (OA-R12)', async () => {
      const bulk = await officerAccount('bulk@backoffice.test');
      const { id } = await retained.identity('bulk@school.test');
      const objects = await retained.chatMessages(
        id,
        Array.from({ length: 31 }, (_, index) => `body ${index}`),
      );
      const before = await securityEvents('bulk_target_view');
      const atLimit = await approve(await request(vaultRequest(objects.slice(0, 30)), bulk));
      await post(bulk, `requests/${atLimit.id}/open`).expect(200);
      expect(await securityEvents('bulk_target_view')).toBe(before);
      const past = await approve(await request(vaultRequest(objects.slice(30)), bulk));
      await post(bulk, `requests/${past.id}/open`).expect(200);
      expect(await securityEvents('bulk_target_view')).toBe(before + 1);
    });
  });

  describe('records timer', () => {
    it('records a failed opening once and fills the denials it could not write', async () => {
      const { id } = await retained.identity('log-fails@school.test');
      const objects = await retained.chatMessages(
        id,
        Array.from({ length: 150 }, () => 'body'),
      );
      const ready = await approved(vaultRequest(objects));
      const table = sandbox.table('RetentionAccessLog');
      await sandbox.admin.query(`REVOKE INSERT ON ${table} FROM retention_disclosure`);
      try {
        await post(officer, `requests/${ready.id}/open`).expect(500);
        expect((await detail(ready.id)).consumedAt).not.toBeNull();
        await denials.collectOnce();
        expect(await missingRecords()).toBe(150);
      } finally {
        await sandbox.admin.query(`GRANT INSERT ON ${table} TO retention_disclosure`);
      }
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('AdminApprovalRequest')} SET "consumedAt" = "consumedAt" - interval '11 minutes' WHERE "id" = $1`,
        [ready.id],
      );
      await denials.collectOnce();
      await denials.collectOnce();
      expect(await missingRecords()).toBe(0);
      expect(await openings(ready.id)).toEqual([
        ['ADMIN', 'SUCCEEDED', null],
        ['ADMIN', 'FAILED', 'open_failed'],
      ]);
      await expectPairs(ready.id, 150);
    });

    it('finds an opening that was cut off, also after someone tried again', async () => {
      const { id } = await retained.identity('cut-off@school.test');
      const ready = await approved(identityRequest([id]));
      // What a process that stopped between the two transactions leaves behind.
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('AdminApprovalRequest')} SET "consumedAt" = now() - interval '11 minutes' WHERE "id" = $1`,
        [ready.id],
      );
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('AdminAuditEvent')}
           ("id", "occurredAt", "actorType", "actorAccountId", "action", "targetType", "targetId", "approvalRequestId", "result")
         VALUES ($1, now() - interval '11 minutes', 'ADMIN', $2, 'RETENTION_DISCLOSE', 'ADMIN_APPROVAL_REQUEST', $3, $3, 'SUCCEEDED')`,
        [randomUUID(), officer.accountId, ready.id],
      );
      await post(officer, `requests/${ready.id}/open`).expect(409);
      await denials.collectOnce();
      await denials.collectOnce();
      expect(await openings(ready.id)).toEqual([
        ['ADMIN', 'SUCCEEDED', null],
        ['ADMIN', 'DENIED', 'already_opened'],
        ['SYSTEM', 'FAILED', 'interrupted'],
      ]);
      await expectPairs(ready.id, 1);
    });

    it('closes a request nobody decided and records an approval nobody used, once each', async () => {
      const { id } = await retained.identity('unused@school.test');
      const undecided = await request(identityRequest([id]));
      const late = await request(identityRequest([id]));
      const unused = await approved(identityRequest([id]));
      await age(undecided.id, 'expiresAt', '7 days');
      await age(late.id, 'expiresAt', '7 days');
      await age(unused.id, 'closedAt', '24 hours');
      expect((await detail(undecided.id)).status).toBe('EXPIRED');
      await post(owner, `requests/${late.id}/approve`, {
        contentDigest: late.contentDigest,
      }).expect(409);
      await denials.collectOnce();
      await denials.collectOnce();
      for (const [requestId, cause] of [
        [undecided.id, 'request_expired'],
        [late.id, 'request_expired'],
        [unused.id, 'approval_expired'],
      ] as const) {
        expect(await openings(requestId)).toEqual([['SYSTEM', 'DENIED', cause]]);
        await expectPairs(requestId, 1);
      }
      expect((await detail(undecided.id)).closedAt).not.toBeNull();
    });
  });

  it('answers internal_error without the disclosure settings, and still lists requests', async () => {
    const plain = await startBackofficeTestApp(sandbox);
    try {
      const lookup = await plain.http
        .post('/retention/lookups/identities')
        .set(bearer(officer.token))
        .send({ email: 'nobody@school.test' });
      expect([lookup.status, lookup.body]).toMatchObject([
        500,
        { error: { code: 'internal_error' } },
      ]);
      await plain.http.get('/retention/requests').set(bearer(officer.token)).expect(200);
    } finally {
      await plain.close();
    }
  });

  it('left no retained value in the log or in the audit', async () => {
    const { rows } = await sandbox.admin.query<{ text: string }>(
      `SELECT row_to_json(event)::text AS "text" FROM ${sandbox.table('AdminAuditEvent')} event
       WHERE "action"::text LIKE 'RETENTION\\_%'`,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(logLines.join('')).toContain('backoffice_request_failed');
    for (const text of [...rows.map((row) => row.text), ...logLines]) {
      expect(text).not.toMatch(/school\.test|(?:first|second|third) body/iu);
    }
  });
});
