import { createHash, randomUUID } from 'node:crypto';
import { placeRetentionHoldTx, releaseRetentionHoldTx } from '@repo/retention-data-access';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BackofficeDisclosurePrisma } from '../../src/platform/database/backoffice-prisma.js';
import { runDatabaseLoginSmoke } from '../../src/platform/database/database-login-smoke.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';

/**
 * What the database itself holds for retained data access (operator-access.md OA-R11): the disclosure LOGIN user, one
 * successful opening per approved target, the shape of a retention request and the email hash lookup.
 */
describe('retained data access in the database', () => {
  let sandbox: IntegrationSandbox;
  let disclosure: BackofficeDisclosurePrisma;

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_retained');
    disclosure = new BackofficeDisclosurePrisma({
      url: sandbox.disclosureUrl,
      poolMax: 1,
      applicationName: 'retained-data-test',
    });
  });

  afterAll(async () => {
    await disclosure?.close();
    await sandbox?.cleanup();
  });

  async function insertIdentity(emailHash: string | null = null): Promise<string> {
    const id = randomUUID();
    await sandbox.admin.query(
      `INSERT INTO "RetainedIdentity" ("id", "anonymizedActorKey", "displayLabel", "deletedAt", "emailHash", "disposeAfter")
       VALUES ($1, $1, 'withdrawn member', now(), $2, now() + interval '3 years')`,
      [id, emailHash],
    );
    return id;
  }

  describe('login smoke', () => {
    const urls = () => ({
      BACKOFFICE_DATABASE_URL: sandbox.runtimeUrl,
      BACKOFFICE_RETENTION_DATABASE_URL: sandbox.retentionUrl,
      BACKOFFICE_DISCLOSURE_DATABASE_URL: sandbox.disclosureUrl,
    });

    it('passes the three LOGIN users under the grant table', async () => {
      const results = await runDatabaseLoginSmoke(urls());
      expect(results.map(({ loginUser, failure }) => [loginUser, failure])).toEqual([
        ['dormduri_backoffice', null],
        ['dormduri_backoffice_retention', null],
        ['dormduri_backoffice_disclosure', null],
      ]);
    });

    it('fails a URL of another LOGIN user and a retained read the grant table does not give', async () => {
      const swapped = await runDatabaseLoginSmoke({
        ...urls(),
        BACKOFFICE_DATABASE_URL: sandbox.disclosureUrl,
      });
      expect(swapped[0]?.failure).toBe('login_user_mismatch');
      await sandbox.admin.query('GRANT SELECT ON "RetainedIdentity" TO backoffice_runtime');
      try {
        const opened = await runDatabaseLoginSmoke(urls());
        expect(opened.map((result) => result.failure)).toEqual([
          'refused_read_allowed',
          null,
          null,
        ]);
      } finally {
        await sandbox.admin.query('REVOKE SELECT ON "RetainedIdentity" FROM backoffice_runtime');
      }
    });
  });

  it('places, reviews and releases a hold as the disclosure user', async () => {
    const retainedIdentityId = await insertIdentity();
    const adminApprovalRequestId = randomUUID();
    const reviewDueAt = new Date('2027-12-21T00:00:00.000Z');
    const openCase = () =>
      disclosure.retentionCase.create({
        data: {
          reason: 'LEGAL_HOLD',
          legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
          adminApprovalRequestId,
          reviewDueAt,
          policyVersion: 'test',
        },
      });
    const retentionCase = await openCase();
    const subject = { kind: 'retained-identity', id: retainedIdentityId } as const;
    await disclosure.$transaction((tx) =>
      placeRetentionHoldTx(tx, {
        subject,
        retentionCaseId: retentionCase.id,
        holdReason: 'LEGAL_HOLD',
        holdUntil: null,
      }),
    );
    const held = await disclosure.retainedIdentity.findUniqueOrThrow({
      where: { id: retainedIdentityId },
    });
    expect(held.disposeAfter).toBeNull();
    // One approval request opens one case, so carrying it out again cannot open a second one.
    await expect(openCase()).rejects.toMatchObject({ code: 'P2002' });
    await disclosure.retentionCase.update({
      where: { id: retentionCase.id },
      data: { reviewDueAt: new Date('2028-12-21T00:00:00.000Z') },
    });

    const releasedAt = new Date('2027-01-01T00:00:00.000Z');
    await expect(
      disclosure.$transaction((tx) =>
        releaseRetentionHoldTx(tx, {
          subject,
          retentionCaseId: retentionCase.id,
          releaseReason: 'INVESTIGATION_CLOSED',
          releasedAt,
        }),
      ),
    ).resolves.toEqual({ released: true });
    const released = await disclosure.retainedIdentity.findUniqueOrThrow({
      where: { id: retainedIdentityId },
    });
    expect(released.disposeAfter).toEqual(releasedAt);
  });

  describe('access log', () => {
    const log = (data: {
      retainedIdentityId?: string;
      retainedVaultObjectId?: string;
      adminApprovalRequestId?: string | null;
      result: 'DISCLOSED' | 'EXPORTED' | 'DENIED';
    }) =>
      disclosure.retentionAccessLog.create({
        data: {
          targetType: data.retainedVaultObjectId ? 'VAULT_OBJECT' : 'IDENTITY_ANCHOR',
          accessReason: 'LAW_ENFORCEMENT_REQUEST',
          adminAuditEventId: randomUUID(),
          ...data,
        },
      });

    it('lets one approval open each target once, and any number of targets and denials', async () => {
      const adminApprovalRequestId = randomUUID();
      const [first, second] = [randomUUID(), randomUUID()];
      await log({ adminApprovalRequestId, retainedIdentityId: first, result: 'DISCLOSED' });
      for (const result of ['DISCLOSED', 'EXPORTED'] as const) {
        await expect(
          log({ adminApprovalRequestId, retainedIdentityId: first, result }),
        ).rejects.toMatchObject({ code: 'P2002' });
      }
      await log({ adminApprovalRequestId, retainedIdentityId: second, result: 'DISCLOSED' });
      await log({ adminApprovalRequestId, retainedVaultObjectId: first, result: 'EXPORTED' });
      await expect(
        log({ adminApprovalRequestId, retainedVaultObjectId: first, result: 'DISCLOSED' }),
      ).rejects.toMatchObject({ code: 'P2002' });
      await log({ adminApprovalRequestId, retainedIdentityId: first, result: 'DENIED' });
      await log({ adminApprovalRequestId, retainedIdentityId: first, result: 'DENIED' });
      await log({
        adminApprovalRequestId: randomUUID(),
        retainedIdentityId: first,
        result: 'DISCLOSED',
      });
    });

    it('refuses a success without its approval request or its target, and keeps a denial without one', async () => {
      await expect(
        log({
          adminApprovalRequestId: null,
          retainedIdentityId: randomUUID(),
          result: 'DISCLOSED',
        }),
      ).rejects.toThrow(/RetentionAccessLog_success_reference_check/u);
      await expect(
        log({ adminApprovalRequestId: randomUUID(), result: 'DISCLOSED' }),
      ).rejects.toThrow(/RetentionAccessLog_success_reference_check/u);
      await log({
        adminApprovalRequestId: null,
        retainedIdentityId: randomUUID(),
        result: 'DENIED',
      });
    });
  });

  describe('approval request shape', () => {
    let requesterId: string;

    beforeAll(async () => {
      requesterId = randomUUID();
      await sandbox.admin.query(
        `INSERT INTO "AdminAccount" ("id", "email", "displayName", "updatedAt")
         VALUES ($1, 'officer@backoffice.test', 'Officer', now())`,
        [requesterId],
      );
    });

    type Columns = Record<string, unknown>;
    const DISCLOSURE: Columns = {
      kind: 'RETENTION_DISCLOSURE',
      evidenceDocumentNumber: '수사-2026/12_1.2',
      retentionTargetType: 'IDENTITY_ANCHOR',
      retentionTargetIds: ['anchor-1'],
      retentionAccessReason: 'LAW_ENFORCEMENT_REQUEST',
      retentionIdentityItems: ['EMAIL'],
      retentionIncludeExport: true,
    };
    const HOLD: Columns = {
      kind: 'RETENTION_HOLD',
      evidenceDocumentNumber: 'DOC-1',
      retentionTargetType: 'VAULT_OBJECT',
      retentionTargetIds: ['object-1', 'object-2'],
      retentionHoldReason: 'LEGAL_HOLD',
      retentionLegalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
    };
    const RELEASE: Columns = {
      kind: 'RETENTION_HOLD_RELEASE',
      evidenceDocumentNumber: 'DOC-1',
      retentionCaseId: 'case-1',
      retentionReleaseReason: 'INVESTIGATION_CLOSED',
    };

    const insert = (columns: Columns) => {
      const row: Columns = {
        id: randomUUID(),
        contentDigest: 'digest',
        requestedByAccountId: requesterId,
        expiresAt: '2027-01-01T00:00:00Z',
        ...columns,
      };
      const names = Object.keys(row);
      return sandbox.admin.query(
        `INSERT INTO "AdminApprovalRequest" (${names.map((name) => `"${name}"`).join(', ')})
         VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
        Object.values(row),
      );
    };

    it('stores each retention request kind', async () => {
      for (const columns of [
        DISCLOSURE,
        {
          ...DISCLOSURE,
          retentionTargetType: 'VAULT_OBJECT',
          retentionIdentityItems: [],
          retentionAccessReason: 'REPORT_REVIEW',
          retentionIncludeExport: false,
        },
        HOLD,
        { ...HOLD, retentionCaseId: 'case-1' },
        {
          ...HOLD,
          retentionHoldReason: 'DISPUTE_RESPONSE',
          retentionLegalHoldReason: null,
          retentionHoldUntil: '2027-06-01T00:00:00Z',
        },
        RELEASE,
      ]) {
        await expect(insert(columns), JSON.stringify(columns)).resolves.toBeDefined();
      }
    });

    it.each<[string, Columns, string]>([
      ['no document number', { ...DISCLOSURE, evidenceDocumentNumber: null }, 'evidence'],
      ['a document number with spaces', { ...HOLD, evidenceDocumentNumber: 'a b' }, 'evidence'],
      ['free text', { ...DISCLOSURE, requestReason: 'free text' }, 'evidence'],
      ['no target', { ...DISCLOSURE, retentionTargetIds: [] }, 'target'],
      ['a release without its case', { ...RELEASE, retentionCaseId: null }, 'target'],
      ['an opening of a case', { ...DISCLOSURE, retentionCaseId: 'case-1' }, 'target'],
      [
        'no identifier item for an anchor',
        { ...DISCLOSURE, retentionIdentityItems: [] },
        'disclosure',
      ],
      [
        'an unknown identifier item',
        { ...DISCLOSURE, retentionIdentityItems: ['PHONE'] },
        'disclosure',
      ],
      [
        'an export for a report review',
        { ...DISCLOSURE, retentionAccessReason: 'REPORT_REVIEW' },
        'disclosure',
      ],
      ['a legal hold without its kind', { ...HOLD, retentionLegalHoldReason: null }, 'hold'],
      [
        'another hold without an end',
        { ...HOLD, retentionHoldReason: 'REPORT_REVIEW', retentionLegalHoldReason: null },
        'hold',
      ],
      [
        'a hold for an account deletion',
        { ...HOLD, retentionHoldReason: 'ACCOUNT_DELETION' },
        'hold',
      ],
      ['a release without its reason', { ...RELEASE, retentionReleaseReason: null }, 'hold'],
      [
        'a pending request already used',
        { ...DISCLOSURE, consumedAt: '2026-12-21T00:00:00Z' },
        'consumed',
      ],
    ])('refuses %s', async (_name, columns, constraint) => {
      await expect(insert(columns)).rejects.toMatchObject({
        constraint: `AdminApprovalRequest_retention_${constraint}_check`,
      });
    });

    it('refuses a retention column on another request kind', async () => {
      await expect(
        insert({
          kind: 'ROLE_GRANT',
          targetAccountId: requesterId,
          targetRole: 'AUDITOR',
          evidenceDocumentNumber: 'DOC-1',
        }),
      ).rejects.toMatchObject({ constraint: 'AdminApprovalRequest_retention_columns_check' });
    });
  });

  it('finds the anchors of an email hash through the index', async () => {
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    await sandbox.admin.query(
      `INSERT INTO "RetainedIdentity" ("id", "anonymizedActorKey", "displayLabel", "deletedAt", "emailHash")
       SELECT 'filler-' || n, 'filler-' || n, 'withdrawn member', now(), encode(sha256(('filler-' || n)::bytea), 'hex')
         FROM generate_series(1, 5000) AS n`,
    );
    const ids = [await insertIdentity(hash('target')), await insertIdentity(hash('target'))];
    await sandbox.admin.query('ANALYZE "RetainedIdentity"');
    const found = await disclosure.retainedIdentity.findMany({
      where: { emailHash: hash('target') },
      select: { id: true },
    });
    expect(found.map((row) => row.id).sort()).toEqual([...ids].sort());
    const { rows } = await sandbox.admin.query<{ 'QUERY PLAN': string }>(
      `EXPLAIN SELECT "id" FROM "RetainedIdentity" WHERE "emailHash" = '${hash('target')}'`,
    );
    expect(rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(
      'RetainedIdentity_emailHash_idx',
    );
  });
});
