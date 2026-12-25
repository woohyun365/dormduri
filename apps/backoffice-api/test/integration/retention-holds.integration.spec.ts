import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import {
  retentionHoldDetailResponseSchema,
  retentionHoldListResponseSchema,
  retentionRequestDetailResponseSchema,
  retentionRequestListResponseSchema,
  type RetentionHold,
  type RetentionRequest,
} from '@repo/shared/backoffice';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { BackofficeDisclosurePrisma } from '../../src/platform/database/backoffice-prisma.js';
import { BackofficeLogger } from '../../src/platform/observability/backoffice-logger.js';
import { HoldExecutions } from '../../src/retention/hold-executions.js';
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
/** The longest the BFF waits for this API (apps/backoffice-web/src/bff/upstream.ts). */
const BFF_LIMIT_MS = 10_000;

interface HoldRow {
  subjectId: string;
  retentionCaseId: string;
  holdReason: string;
  holdUntil: Date | null;
  releasedAt: Date | null;
  releaseReason: string | null;
}

interface CaseRow {
  id: string;
  reason: string;
  reviewDueAt: Date | null;
}

/** Requests to place, continue and release a hold, and how an approved one is carried out (operator-access.md OA-R11). */
describe('retention holds', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let retained: RetainedDataFixture;
  let owner: RegisteredOperator;
  let officer: RegisteredOperator;
  let executions: HoldExecutions;
  const logLines: string[] = [];
  /** Every id of retained data and of a case this suite made; no log line may carry one. */
  const secretIds = new Set<string>();

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_holds');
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
    officer = await inviteOperator(test, owner, 'officer@backoffice.test');
    await sandbox.admin.query(
      `INSERT INTO ${sandbox.table('AdminRoleAssignment')} ("id", "accountId", "role", "grantedAt")
       VALUES ($1, $2, 'RETENTION_OFFICER', now())`,
      [randomUUID(), officer.accountId],
    );
    await reauthenticate(test, officer);
    await reauthenticate(test, owner);
    executions = test.app.get(HoldExecutions, { strict: false });
  });

  afterEach(async () => {
    await sandbox.admin.query('DROP FUNCTION IF EXISTS refuse_hold() CASCADE');
    // A request left waiting would run in the next case.
    await executions.collectOnce();
  });

  afterAll(async () => {
    await test?.close();
    await sandbox?.cleanup();
  });

  const post = (operator: RegisteredOperator, path: string, body: object = {}) =>
    test.http.post(`/retention/${path}`).set(bearer(operator.token)).send(body);
  const get = (operator: RegisteredOperator, path: string) =>
    test.http.get(`/retention/${path}`).set(bearer(operator.token));
  const inDays = (days: number) => new Date(test.clock.now().getTime() + days * DAY_MS);

  /** A withdrawn member with `messages` retained chat messages. */
  async function member(messages = 0): Promise<{ id: string; objects: string[] }> {
    const { id } = await retained.identity(`${randomUUID()}@school.test`);
    const objects =
      messages > 0
        ? await retained.chatMessages(
            id,
            Array.from({ length: messages }, (_, index) => `message ${index}`),
          )
        : [];
    for (const one of [id, ...objects]) {
      secretIds.add(one);
    }
    return { id, objects: objects.sort() };
  }

  const onIdentities = (ids: string[], more: object = {}) => ({
    kind: 'RETENTION_HOLD',
    reason: 'DISPUTE_RESPONSE',
    evidenceDocumentNumber: `DOC-${randomUUID().slice(0, 8)}`,
    target: { type: 'RETAINED_IDENTITY', ids },
    holdUntil: inDays(200).toISOString(),
    ...more,
  });
  const legal = {
    reason: 'LEGAL_HOLD',
    legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
    holdUntil: null,
  };
  const releaseOf = (retentionCaseId: string) => ({
    kind: 'RETENTION_HOLD_RELEASE',
    retentionCaseId,
    releaseReason: 'DISPUTE_RESOLVED',
    evidenceDocumentNumber: `END-${randomUUID().slice(0, 8)}`,
  });

  const requestIn = (body: unknown) => retentionRequestDetailResponseSchema.parse(body).request;
  const request = async (body: object): Promise<RetentionRequest> =>
    requestIn((await post(officer, 'requests', body).expect(200)).body);
  const approve = async ({ id, contentDigest }: RetentionRequest): Promise<RetentionRequest> =>
    requestIn((await post(owner, `requests/${id}/approve`, { contentDigest }).expect(200)).body);
  const approved = async (body: object) => approve(await request(body));
  const detail = async (id: string): Promise<RetentionRequest> =>
    requestIn((await get(owner, `requests/${id}`).expect(200)).body);

  async function rows<Row extends object>(sql: string, ...values: unknown[]): Promise<Row[]> {
    return (await sandbox.admin.query<Row>(sql, values)).rows;
  }

  async function casesOf(approvalRequestId: string): Promise<CaseRow[]> {
    const cases = await rows<CaseRow>(
      `SELECT "id", "reason", "reviewDueAt" FROM ${sandbox.table('RetentionCase')}
       WHERE "adminApprovalRequestId" = $1`,
      approvalRequestId,
    );
    for (const { id } of cases) {
      secretIds.add(id);
    }
    return cases;
  }

  async function caseOf(approvalRequestId: string): Promise<CaseRow> {
    const cases = await casesOf(approvalRequestId);
    expect(cases).toHaveLength(1);
    return cases[0]!;
  }

  /** The holds of a case, identities first, each kind by id. */
  async function holdsOf(retentionCaseId: string): Promise<HoldRow[]> {
    const select = (table: string, column: string) =>
      rows<HoldRow>(
        `SELECT "${column}" AS "subjectId", "retentionCaseId", "holdReason", "holdUntil", "releasedAt", "releaseReason"
         FROM ${sandbox.table(table)} WHERE "retentionCaseId" = $1 ORDER BY 1`,
        retentionCaseId,
      );
    return [
      ...(await select('RetainedIdentityHold', 'retainedIdentityId')),
      ...(await select('RetainedVaultObjectHold', 'retainedVaultObjectId')),
    ];
  }

  async function disposeAfterOf(table: 'RetainedIdentity' | 'RetainedVaultObject', ids: string[]) {
    const found = await rows<{ disposeAfter: Date | null }>(
      `SELECT "disposeAfter" FROM ${sandbox.table(table)} WHERE "id" = ANY($1)`,
      ids,
    );
    return found.map((row) => row.disposeAfter);
  }

  const audit = (approvalRequestId: string) =>
    rows<{
      actorType: string;
      action: string;
      targetType: string;
      result: string;
      metadata: Record<string, unknown> | null;
    }>(
      `SELECT "actorType", "action", "targetType", "result", "metadata" FROM ${sandbox.table('AdminAuditEvent')}
       WHERE "approvalRequestId" = $1 ORDER BY "occurredAt", "id"`,
      approvalRequestId,
    );
  const auditSteps = async (approvalRequestId: string) =>
    (await audit(approvalRequestId)).map((row) => [row.actorType, row.action, row.result]);

  /** Makes every hold on this row fail until the case ends. */
  async function refuseHoldOn(
    table: 'RetainedIdentityHold' | 'RetainedVaultObjectHold',
    id: string,
  ) {
    const column =
      table === 'RetainedIdentityHold' ? 'retainedIdentityId' : 'retainedVaultObjectId';
    await sandbox.admin.query(
      `CREATE FUNCTION refuse_hold() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refused %', NEW."${column}"; END $$`,
    );
    await sandbox.admin.query(
      `CREATE TRIGGER refuse_hold BEFORE INSERT ON ${sandbox.table(table)}
       FOR EACH ROW WHEN (NEW."${column}" = '${id}') EXECUTE FUNCTION refuse_hold()`,
    );
  }
  const allowHolds = () => sandbox.admin.query('DROP FUNCTION refuse_hold() CASCADE');

  const updateRequest = (id: string, set: string) =>
    sandbox.admin.query(
      `UPDATE ${sandbox.table('AdminApprovalRequest')} SET ${set} WHERE "id" = $1`,
      [id],
    );
  const gauge = async (name: string) =>
    Number(
      new RegExp(`${name}(?:\\{[^}]*\\})? ([\\d.e+]+)`, 'u').exec(await test.metrics.render())?.[1],
    );

  async function list(
    query = '',
  ): Promise<ReturnType<typeof retentionHoldListResponseSchema.parse>> {
    return retentionHoldListResponseSchema.parse(
      (await get(officer, `holds${query}`).expect(200)).body,
    );
  }
  const holdIn = async (retentionCaseId: string): Promise<RetentionHold | undefined> =>
    (await list('?limit=100')).holds.find((hold) => hold.retentionCaseId === retentionCaseId);

  describe('request', () => {
    it('shows the approver when the first target is disposed and what it holds', async () => {
      const first = await member();
      const second = await member();
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('RetainedIdentity')} SET "disposeAfter" = $2 WHERE "id" = $1`,
        [second.id, inDays(3)],
      );
      const made = await request(onIdentities([first.id, second.id]));
      expect(made).toMatchObject({
        status: 'PENDING',
        vaultObjectCounts: [],
        earliestDisposeAfter: inDays(3).toISOString(),
      });
      expect(made).not.toHaveProperty('appliedTargetCount');
      expect(await audit(made.id)).toMatchObject([
        {
          action: 'RETENTION_HOLD_REQUEST',
          targetType: 'ADMIN_APPROVAL_REQUEST',
          metadata: { holdReason: 'DISPUTE_RESPONSE', targetCount: 2, continued: false },
        },
      ]);

      const { objects } = await member(2);
      const vault = { target: { type: 'RETAINED_VAULT_OBJECT', ids: objects } };
      expect((await request(onIdentities([], vault))).vaultObjectCounts).toEqual([
        { target: 'CHAT_MESSAGE_BODY', count: 2 },
      ]);
    });

    it('refuses an end that is past or too late, a missing target and the same request twice', async () => {
      const { id } = await member();
      for (const body of [
        onIdentities([id], { holdUntil: inDays(-1).toISOString() }),
        onIdentities([id], { holdUntil: inDays(3 * 366 + 1).toISOString() }),
        onIdentities([id], { ...legal, holdUntil: inDays(-1).toISOString() }),
        onIdentities([id, randomUUID()]),
        releaseOf(randomUUID()),
      ]) {
        const response = await post(officer, 'requests', body).expect(400);
        expect(response.body).toMatchObject({ error: { code: 'invalid_request' } });
      }
      const body = onIdentities([id]);
      await request(body);
      await post(officer, 'requests', body).expect(409);
      await post(owner, 'requests', onIdentities([id])).expect(403);
    });

    it('takes no end for a legal hold, and an end past three years', async () => {
      const { id } = await member();
      await request(onIdentities([id], legal));
      await request(onIdentities([id], { ...legal, holdUntil: inDays(2_000).toISOString() }));
    });

    it('does not release a hold that no request placed', async () => {
      const { id } = await member();
      const caseId = randomUUID();
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('RetentionCase')} ("id", "reason", "sourceTable", "sourceId", "policyVersion", "updatedAt")
         VALUES ($1, 'ACCOUNT_DELETION', 'RetainedIdentity', $2, 'rrpd-v1', now())`,
        [caseId, id],
      );
      await sandbox.admin.query(
        `INSERT INTO ${sandbox.table('RetainedIdentityHold')} ("id", "retainedIdentityId", "retentionCaseId", "holdReason", "holdUntil")
         VALUES ($1, $2, $3, 'ACCOUNT_DELETION', $4)`,
        [randomUUID(), id, caseId, inDays(5)],
      );
      await post(officer, 'requests', releaseOf(caseId)).expect(400);
      expect(await holdIn(caseId)).toBeUndefined();
      await get(officer, `holds/${caseId}`).expect(404);
    });
  });

  describe('placing', () => {
    it('holds the identity and its vault objects under one case, right after the approval', async () => {
      const { id, objects } = await member(3);
      const other = await member(1);
      const made = await request(onIdentities([id], legal));
      expect(await casesOf(made.id)).toEqual([]);

      const done = await approve(made);

      expect(done).toMatchObject({ status: 'APPROVED', appliedTargetCount: 4 });
      expect(done.consumedAt).not.toBeNull();
      const { id: caseId, reason, reviewDueAt } = await caseOf(made.id);
      expect(reason).toBe('LEGAL_HOLD');
      const review = new Date(done.closedAt!);
      review.setUTCFullYear(review.getUTCFullYear() + 1);
      expect(reviewDueAt).toEqual(review);
      const holds = await holdsOf(caseId);
      expect(holds.map((hold) => hold.subjectId)).toEqual([id, ...objects]);
      expect(holds.every((hold) => hold.holdUntil === null && hold.releasedAt === null)).toBe(true);
      expect(await disposeAfterOf('RetainedIdentity', [id])).toEqual([null]);
      expect(await disposeAfterOf('RetainedVaultObject', objects)).toEqual([null, null, null]);
      expect(await disposeAfterOf('RetainedVaultObject', other.objects)).not.toContain(null);
      expect(await auditSteps(made.id)).toEqual([
        ['ADMIN', 'RETENTION_HOLD_REQUEST', 'SUCCEEDED'],
        ['ADMIN', 'RETENTION_REQUEST_APPROVE', 'SUCCEEDED'],
        ['ADMIN', 'RETENTION_HOLD_PLACE', 'SUCCEEDED'],
      ]);
      expect((await audit(made.id)).at(-1)?.metadata).toEqual({
        appliedTargetCount: 4,
        identityCount: 1,
        vaultObjectCount: 3,
      });
    });

    it('is reviewed after a year only when it lasts longer than that', async () => {
      const { id } = await member();
      const short = await approved(onIdentities([id], { holdUntil: inDays(360).toISOString() }));
      const long = await approved(onIdentities([id], { holdUntil: inDays(700).toISOString() }));
      expect((await caseOf(short.id)).reviewDueAt).toBeNull();
      expect((await caseOf(long.id)).reviewDueAt).not.toBeNull();
      // The deadline follows the hold that lasts longest.
      expect(await disposeAfterOf('RetainedIdentity', [id])).toEqual([inDays(700)]);
    });

    it('takes many vault objects over several transactions and holds each once', async () => {
      const { id, objects } = await member(120);
      const done = await approved(onIdentities([id]));
      await executions.collectOnce();
      expect(await detail(done.id)).toMatchObject({ appliedTargetCount: 121 });
      const holds = await holdsOf((await caseOf(done.id)).id);
      expect(holds.map((hold) => hold.subjectId)).toEqual([id, ...objects]);
    });

    it('reaches nothing and opens no case when every target is disposed before the approval', async () => {
      const { id } = await member();
      const made = await request(onIdentities([id]));
      await retained.remove('RetainedIdentity', id);
      expect(await approve(made)).toMatchObject({ status: 'APPROVED', appliedTargetCount: 0 });
      expect(await casesOf(made.id)).toEqual([]);
    });
  });

  describe('running again', () => {
    it('keeps the approval when the hold fails, then the timer finishes what was left', async () => {
      const { id, objects } = await member(70);
      await refuseHoldOn('RetainedVaultObjectHold', objects.at(-1)!);
      const made = await approved(onIdentities([id]));
      expect(made).toMatchObject({ status: 'APPROVED', consumedAt: null });
      const { id: caseId } = await caseOf(made.id);
      const before = await holdsOf(caseId);
      expect(before).toHaveLength(50);
      expect((await list('?limit=1')).attention.waiting).toBe(1);
      const waiting = retentionRequestListResponseSchema.parse(
        (await get(officer, 'requests?waiting=true').expect(200)).body,
      );
      expect(waiting.requests.map((row) => row.id)).toEqual([made.id]);

      // Neither a release nor a continuation is taken while targets are left (they would come back).
      await post(officer, 'requests', releaseOf(caseId)).expect(409);

      await executions.collectOnce();
      await executions.collectOnce();
      expect(await holdsOf(caseId)).toEqual(before);
      expect(await gauge('backoffice_retention_hold_executions_overdue')).toBe(0);
      await updateRequest(made.id, `"closedAt" = "closedAt" - interval '31 minutes'`);
      await executions.collectOnce();
      expect(await gauge('backoffice_retention_hold_executions_overdue')).toBe(1);

      await allowHolds();
      await executions.collectOnce();
      expect(await detail(made.id)).toMatchObject({ appliedTargetCount: 71 });
      expect((await holdsOf(caseId)).map((hold) => hold.subjectId)).toEqual([id, ...objects]);
      expect(await casesOf(made.id)).toHaveLength(1);
      expect(await gauge('backoffice_retention_hold_executions_overdue')).toBe(0);
      expect(await gauge('backoffice_retention_hold_last_run_timestamp_seconds')).toBeGreaterThan(
        Date.now() / 1_000 - 60,
      );
      // One FAILED row, however often it was tried.
      expect((await auditSteps(made.id)).slice(2)).toEqual([
        ['ADMIN', 'RETENTION_HOLD_PLACE', 'FAILED'],
        ['SYSTEM', 'RETENTION_HOLD_PLACE', 'SUCCEEDED'],
      ]);
    });

    it('counts once when two runs take the same request', async () => {
      const { id, objects } = await member(60);
      await refuseHoldOn('RetainedIdentityHold', id);
      const made = await approved(onIdentities([id]));
      expect(await casesOf(made.id)).toEqual([]);
      await allowHolds();
      await Promise.all([executions.collectOnce(), executions.collectOnce()]);
      await executions.collectOnce();
      expect(await detail(made.id)).toMatchObject({ appliedTargetCount: 61 });
      expect(await holdsOf((await caseOf(made.id)).id)).toHaveLength(objects.length + 1);
      expect(
        (await auditSteps(made.id)).filter(([, , result]) => result === 'SUCCEEDED'),
      ).toHaveLength(3);
    });

    it('does not bring a released hold back', async () => {
      const { id } = await member(2);
      const placed = await approved(onIdentities([id]));
      const { id: caseId } = await caseOf(placed.id);
      await approved(releaseOf(caseId));
      const released = await holdsOf(caseId);
      // As if the first run had changed the holds and died before it marked the request.
      await updateRequest(placed.id, '"consumedAt" = NULL');
      await executions.collectOnce();
      expect((await detail(placed.id)).consumedAt).not.toBeNull();
      expect(await holdsOf(caseId)).toEqual(released);
      expect(released.every((hold) => hold.releasedAt !== null)).toBe(true);
    });

    it('answers the approval in time while another transaction holds the row', async () => {
      const { id } = await member(1);
      const made = await request(onIdentities([id]));
      await sandbox.admin.query('BEGIN');
      try {
        await sandbox.admin.query(
          `SELECT "id" FROM ${sandbox.table('RetainedIdentity')} WHERE "id" = $1 FOR UPDATE`,
          [id],
        );
        const started = performance.now();
        const response = await post(owner, `requests/${made.id}/approve`, {
          contentDigest: made.contentDigest,
        }).expect(200);
        expect(performance.now() - started).toBeLessThan(BFF_LIMIT_MS);
        expect(requestIn(response.body)).toMatchObject({ status: 'APPROVED', consumedAt: null });
      } finally {
        await sandbox.admin.query('ROLLBACK');
      }
      await executions.collectOnce();
      expect(await detail(made.id)).toMatchObject({ appliedTargetCount: 2 });
    });

    it('answers the approval in time while the one disclosure connection is busy', async () => {
      const { id } = await member(1);
      const made = await request(onIdentities([id]));
      let free!: () => void;
      let markBusy!: () => void;
      const released = new Promise<void>((resolve) => (free = resolve));
      const busy = new Promise<void>((resolve) => (markBusy = resolve));
      const holding = test.app.get(BackofficeDisclosurePrisma, { strict: false }).$transaction(
        async (tx) => {
          await tx.retentionCase.count();
          markBusy();
          await released;
        },
        { timeout: 30_000 },
      );
      await busy;
      try {
        const started = performance.now();
        const response = await post(owner, `requests/${made.id}/approve`, {
          contentDigest: made.contentDigest,
        }).expect(200);
        expect(performance.now() - started).toBeLessThan(BFF_LIMIT_MS);
        expect(requestIn(response.body)).toMatchObject({ status: 'APPROVED', consumedAt: null });
      } finally {
        free();
        await holding;
      }
      await executions.collectOnce();
      expect(await detail(made.id)).toMatchObject({ appliedTargetCount: 2 });
    });
  });

  describe('continuing', () => {
    it('gives every hold of the case the new end and the next review', async () => {
      const { id, objects } = await member(2);
      const placed = await approved(onIdentities([id], { holdUntil: inDays(400).toISOString() }));
      const { id: caseId } = await caseOf(placed.id);
      const { hold, target } = retentionHoldDetailResponseSchema.parse(
        (await get(officer, `holds/${caseId}`).expect(200)).body,
      );
      expect(target).toEqual({ type: 'RETAINED_IDENTITY', ids: [id] });
      expect(hold).toMatchObject({
        targetType: 'RETAINED_IDENTITY',
        identityCount: 1,
        vaultObjectCounts: [{ target: 'CHAT_MESSAGE_BODY', count: 2 }],
        reviewDue: false,
        openRequest: null,
      });

      test.clock.advance(1);
      const until = inDays(1_000);
      const again = await approved(
        onIdentities([id], { holdUntil: until.toISOString(), retentionCaseId: caseId }),
      );
      expect(again).toMatchObject({ appliedTargetCount: 3 });
      expect(await casesOf(again.id)).toEqual([]);
      const holds = await holdsOf(caseId);
      expect(holds.map((one) => one.subjectId)).toEqual([id, ...objects]);
      expect(holds.map((one) => one.holdUntil)).toEqual([until, until, until]);
      const review = new Date(again.closedAt!);
      review.setUTCFullYear(review.getUTCFullYear() + 1);
      expect((await caseOf(placed.id)).reviewDueAt).toEqual(review);
      const listed = await holdIn(caseId);
      expect(listed?.evidenceDocumentNumber).toBe(again.content.evidenceDocumentNumber);
      expect(listed?.holdUntil).toBe(until.toISOString());
    });

    it('refuses other targets, another reason and an earlier end', async () => {
      const { id } = await member();
      const other = await member();
      const placed = await approved(onIdentities([id], { holdUntil: inDays(400).toISOString() }));
      const { id: retentionCaseId } = await caseOf(placed.id);
      const longer = { retentionCaseId, holdUntil: inDays(500).toISOString() };
      for (const body of [
        onIdentities([id, other.id], longer),
        onIdentities([id], { ...longer, reason: 'REPORT_REVIEW' }),
        onIdentities([id], { ...longer, ...legal }),
        onIdentities([id], { ...longer, holdUntil: inDays(399).toISOString() }),
        onIdentities([id], { ...longer, retentionCaseId: randomUUID() }),
      ]) {
        await post(officer, 'requests', body).expect(400);
      }
      await request(onIdentities([id], longer));
      expect((await holdIn(retentionCaseId))?.openRequest).toMatchObject({
        kind: 'RETENTION_HOLD',
        status: 'PENDING',
      });
      await post(officer, 'requests', releaseOf(retentionCaseId)).expect(409);
    });
  });

  describe('releasing', () => {
    it('ends the holds of the case alone, and the longest hold left sets the deadline', async () => {
      const { id, objects } = await member(2);
      const kept = await approved(onIdentities([id], { holdUntil: inDays(300).toISOString() }));
      const lifted = await approved(onIdentities([id], legal));
      const { id: caseId } = await caseOf(lifted.id);

      const done = await approved(releaseOf(caseId));

      expect(done).toMatchObject({ appliedTargetCount: 3 });
      const holds = await holdsOf(caseId);
      expect(holds.map((hold) => hold.releaseReason)).toEqual([
        'DISPUTE_RESOLVED',
        'DISPUTE_RESOLVED',
        'DISPUTE_RESOLVED',
      ]);
      expect(holds.every((hold) => hold.releasedAt !== null)).toBe(true);
      expect((await caseOf(lifted.id)).reviewDueAt).toBeNull();
      const until = new Date((kept.content as { holdUntil: string }).holdUntil);
      expect(await disposeAfterOf('RetainedIdentity', [id])).toEqual([until]);
      expect(await disposeAfterOf('RetainedVaultObject', objects)).toEqual([until, until]);
      expect(await holdIn(caseId)).toBeUndefined();
      await post(officer, 'requests', releaseOf(caseId)).expect(400);
      expect((await auditSteps(done.id)).at(-1)).toEqual([
        'ADMIN',
        'RETENTION_HOLD_RELEASE',
        'SUCCEEDED',
      ]);

      // The last hold gone, the release time is the deadline: the next disposal takes the rows.
      const last = await caseOf(kept.id);
      await approved(releaseOf(last.id));
      const [released] = await holdsOf(last.id);
      expect(await disposeAfterOf('RetainedIdentity', [id])).toEqual([released?.releasedAt]);
    });

    it('releases a hold on vault objects alone', async () => {
      const { objects } = await member(2);
      const target = { type: 'RETAINED_VAULT_OBJECT', ids: [objects[0]!] };
      const placed = await approved(onIdentities([], { target }));
      const { id: caseId } = await caseOf(placed.id);
      expect(await holdIn(caseId)).toMatchObject({
        targetType: 'RETAINED_VAULT_OBJECT',
        identityCount: 0,
        vaultObjectCounts: [{ target: 'CHAT_MESSAGE_BODY', count: 1 }],
      });
      expect(await approved(releaseOf(caseId))).toMatchObject({ appliedTargetCount: 1 });
    });
  });

  describe('decision', () => {
    it('rejects, cancels and expires without a hold or an access record', async () => {
      const { id } = await member();
      const rejected = await request(onIdentities([id]));
      await post(owner, `requests/${rejected.id}/reject`, {
        contentDigest: rejected.contentDigest,
        reason: 'TARGET_TOO_BROAD',
      }).expect(200);
      const cancelled = await request(onIdentities([id]));
      await post(officer, `requests/${cancelled.id}/cancel`).expect(200);
      const expired = await request(onIdentities([id]));
      await updateRequest(
        expired.id,
        `"createdAt" = "createdAt" - interval '8 days', "expiresAt" = "expiresAt" - interval '8 days'`,
      );
      await post(owner, `requests/${expired.id}/approve`, {
        contentDigest: expired.contentDigest,
      }).expect(409);
      await executions.collectOnce();

      expect(
        await Promise.all(
          [rejected, cancelled, expired].map(async (one) => (await detail(one.id)).status),
        ),
      ).toEqual(['REJECTED', 'CANCELLED', 'EXPIRED']);
      const last = async (one: RetentionRequest) => (await auditSteps(one.id)).slice(1);
      expect(await last(rejected)).toEqual([['ADMIN', 'RETENTION_REQUEST_REJECT', 'SUCCEEDED']]);
      expect(await last(cancelled)).toEqual([['ADMIN', 'RETENTION_REQUEST_CANCEL', 'SUCCEEDED']]);
      expect(await last(expired)).toEqual([['SYSTEM', 'RETENTION_HOLD_PLACE', 'DENIED']]);
      for (const one of [rejected, cancelled, expired]) {
        expect(await casesOf(one.id)).toEqual([]);
      }
      expect(await rows(`SELECT "id" FROM ${sandbox.table('RetentionAccessLog')}`)).toEqual([]);
    });
  });

  it('refuses the approval once the end asked for has passed, and leaves the request to reject', async () => {
    const { id } = await member();
    const made = await request(onIdentities([id], { holdUntil: inDays(1).toISOString() }));
    await updateRequest(made.id, `"retentionHoldUntil" = "retentionHoldUntil" - interval '2 days'`);
    const { contentDigest } = made;
    const refused = await post(owner, `requests/${made.id}/approve`, { contentDigest }).expect(409);
    expect(refused.body).toMatchObject({ error: { code: 'conflict' } });
    expect((await detail(made.id)).status).toBe('PENDING');
    expect(await casesOf(made.id)).toEqual([]);
    await post(owner, `requests/${made.id}/reject`, {
      contentDigest,
      reason: 'TARGET_TOO_BROAD',
    }).expect(200);
  });

  describe('list', () => {
    it('pages the holds newest first and picks the ones whose review is due', async () => {
      const { id } = await member();
      const due = await approved(onIdentities([id], legal));
      const { id: dueCase } = await caseOf(due.id);
      await sandbox.admin.query(
        `UPDATE ${sandbox.table('RetentionCase')} SET "reviewDueAt" = $2 WHERE "id" = $1`,
        [dueCase, test.clock.now()],
      );
      const newer = await approved(onIdentities([id]));
      const { id: newerCase } = await caseOf(newer.id);

      const first = await list('?limit=1');
      expect(first.holds.map((hold) => hold.retentionCaseId)).toEqual([newerCase]);
      expect(first.attention).toEqual({ reviewDue: 1, waiting: 0 });
      const cursor = first.nextPage!;
      const next = await list(
        `?limit=1&beforeTime=${encodeURIComponent(cursor.beforeTime)}&beforeId=${cursor.beforeId}`,
      );
      expect(next.holds.map((hold) => hold.retentionCaseId)).toEqual([dueCase]);
      expect((await list('?reviewDue=true')).holds).toMatchObject([
        { retentionCaseId: dueCase, reviewDue: true, holdUntil: null },
      ]);
    });

    it('opens to the officer and the approver, not to another operator', async () => {
      const support = await inviteOperator(test, owner, 'support@backoffice.test');
      await get(owner, 'holds').expect(200);
      await get(support, 'holds').expect(403);
      await get(support, `holds/${randomUUID()}`).expect(403);
    });
  });

  it('names no target, case or evidence in the log', () => {
    expect(secretIds.size).toBeGreaterThan(0);
    const text = logLines.join('');
    expect(text).toContain('backoffice_retention_hold_execution_failed');
    for (const id of secretIds) {
      expect(text).not.toContain(id);
    }
    expect(text).not.toMatch(/(?:DOC|END)-[0-9a-f]{8}/u);
  });
});
