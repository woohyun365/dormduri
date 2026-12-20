import { describe, expect, it } from 'vitest';
import {
  RETENTION_REQUEST_MAX_TARGETS,
  retentionDisclosureResponseSchema,
  retentionLookupRequestSchema,
  retentionLookupResponseSchema,
  retentionRequestCreateSchema,
  retentionRequestListQuerySchema,
} from '@repo/shared/backoffice';

const ANCHOR_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const OBJECT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const CASE_ID = '9b2f1c1e-3d4a-4b5c-8d6e-7f8091a2b3c4';

const identityDisclosure = {
  kind: 'RETENTION_DISCLOSURE',
  reason: 'LAW_ENFORCEMENT_REQUEST',
  evidenceDocumentNumber: '2026-수사-0012',
  target: { type: 'RETAINED_IDENTITY', ids: [ANCHOR_ID] },
  identityItems: ['EMAIL'],
} as const;

const disputeHold = {
  kind: 'RETENTION_HOLD',
  reason: 'DISPUTE_RESPONSE',
  evidenceDocumentNumber: 'DISPUTE/2026.04',
  target: { type: 'RETAINED_VAULT_OBJECT', ids: [OBJECT_ID] },
  holdUntil: '2027-12-20T00:00:00.000Z',
} as const;

function issuePaths(value: unknown): string[] {
  const result = retentionRequestCreateSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('RRPD request contract', () => {
  it('takes a disclosure of retained identities with the items to open and no export by default', () => {
    expect(retentionRequestCreateSchema.parse(identityDisclosure)).toEqual({
      ...identityDisclosure,
      includeExport: false,
    });
  });

  it('needs identity items for retained identities and refuses them for vault objects', () => {
    expect(issuePaths({ ...identityDisclosure, identityItems: undefined })).toEqual([
      'identityItems',
    ]);
    expect(
      issuePaths({
        ...identityDisclosure,
        target: { type: 'RETAINED_VAULT_OBJECT', ids: [OBJECT_ID] },
      }),
    ).toEqual(['identityItems']);
    expect(issuePaths({ ...identityDisclosure, identityItems: ['EMAIL', 'EMAIL'] })).toEqual([
      'identityItems',
    ]);
  });

  it('allows an export only for a law enforcement request or a dispute', () => {
    expect(issuePaths({ ...identityDisclosure, includeExport: true })).toEqual([]);
    expect(
      issuePaths({ ...identityDisclosure, reason: 'DISPUTE_RESPONSE', includeExport: true }),
    ).toEqual([]);
    for (const reason of [
      'REPORT_REVIEW',
      'ENFORCEMENT_REVIEW',
      'SECURITY_AUDIT',
      'RETENTION_EXPIRY_REVIEW',
    ]) {
      expect(issuePaths({ ...identityDisclosure, reason, includeExport: true }), reason).toEqual([
        'includeExport',
      ]);
    }
  });

  it('takes an evidence document number and no sentence or free text field (OA-R7)', () => {
    expect(
      issuePaths({ ...identityDisclosure, evidenceDocumentNumber: '수사 협조 요청 문서' }),
    ).toEqual(['evidenceDocumentNumber']);
    expect(issuePaths({ ...identityDisclosure, evidenceDocumentNumber: 'A'.repeat(65) })).toEqual([
      'evidenceDocumentNumber',
    ]);
    expect(issuePaths({ ...identityDisclosure, evidenceDocumentNumber: '' })).toEqual([
      'evidenceDocumentNumber',
    ]);
    expect(issuePaths({ ...identityDisclosure, purpose: 'free text' })).toEqual(['']);
  });

  it('names targets of one kind, at least one, at most the limit and none twice', () => {
    const withIds = (ids: string[]) => ({
      ...disputeHold,
      target: { type: 'RETAINED_VAULT_OBJECT', ids },
    });
    expect(issuePaths(withIds([]))).toEqual(['target.ids']);
    expect(issuePaths(withIds([OBJECT_ID, OBJECT_ID]))).toEqual(['target.ids']);
    const many = Array.from(
      { length: RETENTION_REQUEST_MAX_TARGETS + 1 },
      (_, index) => `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`,
    );
    expect(issuePaths(withIds(many))).toEqual(['target.ids']);
    expect(issuePaths(withIds(many.slice(0, RETENTION_REQUEST_MAX_TARGETS)))).toEqual([]);
    expect(
      issuePaths({ ...disputeHold, target: { type: 'RETENTION_CASE', ids: [CASE_ID] } }),
    ).not.toEqual([]);
  });

  it('lets only a legal hold have no end, and a legal hold and only a legal hold names its kind', () => {
    expect(issuePaths(disputeHold)).toEqual([]);
    expect(issuePaths({ ...disputeHold, holdUntil: null })).toEqual(['holdUntil']);
    expect(
      issuePaths({
        ...disputeHold,
        reason: 'LEGAL_HOLD',
        legalHoldReason: 'SAFETY_INCIDENT',
        holdUntil: null,
      }),
    ).toEqual([]);
    expect(issuePaths({ ...disputeHold, reason: 'LEGAL_HOLD', holdUntil: null })).toEqual([
      'legalHoldReason',
    ]);
    expect(issuePaths({ ...disputeHold, legalHoldReason: 'SAFETY_INCIDENT' })).toEqual([
      'legalHoldReason',
    ]);
    expect(issuePaths({ ...disputeHold, reason: 'ACCOUNT_DELETION' })).toEqual(['reason']);
  });

  it('continues the hold of a case under review by its case id', () => {
    expect(issuePaths({ ...disputeHold, retentionCaseId: CASE_ID })).toEqual([]);
  });

  it('releases the holds of a case with a release reason code', () => {
    const release = {
      kind: 'RETENTION_HOLD_RELEASE',
      retentionCaseId: CASE_ID,
      releaseReason: 'DISPUTE_RESOLVED',
      evidenceDocumentNumber: 'DISPUTE/2026.04',
    };
    expect(issuePaths(release)).toEqual([]);
    expect(issuePaths({ ...release, releaseReason: 'dispute over' })).toEqual(['releaseReason']);
    expect(issuePaths({ ...release, retentionCaseId: undefined })).toEqual(['retentionCaseId']);
  });

  it('lists requests by kind and status with a complete cursor', () => {
    expect(retentionRequestListQuerySchema.parse({ kind: 'RETENTION_HOLD', limit: '20' })).toEqual({
      kind: 'RETENTION_HOLD',
      limit: 20,
    });
    expect(
      retentionRequestListQuerySchema.safeParse({ beforeTime: '2026-12-20T00:00:00.000Z' }).success,
    ).toBe(false);
  });
});

describe('RRPD lookup and disclosure contract', () => {
  it('looks up by a normalized email in the body', () => {
    expect(retentionLookupRequestSchema.parse({ email: ' Member@Example.COM ' })).toEqual({
      email: 'member@example.com',
    });
    expect(retentionLookupRequestSchema.safeParse({ email: 'not an email' }).success).toBe(false);
  });

  it('shows ids, deadlines and hold reasons from a lookup and nothing of the identifier payload', () => {
    const body = {
      identities: [
        {
          retainedIdentityId: ANCHOR_ID,
          deletedAt: '2026-01-02T03:04:05.000Z',
          disposeAfter: null,
          activeHoldReasons: ['LEGAL_HOLD'],
        },
      ],
    };
    expect(retentionLookupResponseSchema.parse(body)).toEqual(body);
    const parsed = retentionLookupResponseSchema.parse({
      identities: [{ ...body.identities[0], email: 'member@example.com' }],
    });
    expect(parsed.identities[0]).not.toHaveProperty('email');
  });

  it('carries the opened targets, the payloads and the targets that could not be opened', () => {
    const body = {
      requestId: CASE_ID,
      openedAt: '2026-12-20T08:00:00.000Z',
      openedByAccountId: ANCHOR_ID,
      includeExport: false,
      identities: [{ retainedIdentityId: ANCHOR_ID, email: 'member@example.com' }],
      vaultObjects: [
        {
          retainedVaultObjectId: OBJECT_ID,
          target: 'NICKNAME_AUDIT_EVENT',
          retainedAt: '2026-01-02T03:04:05.000Z',
          payloadSchemaVersion: 2,
          payload: { schemaVersion: 2, previousNickname: 'a', nextNickname: 'b' },
        },
      ],
      unavailable: [{ type: 'RETAINED_VAULT_OBJECT', id: CASE_ID }],
    };
    expect(retentionDisclosureResponseSchema.parse(body)).toEqual(body);
    expect(
      retentionDisclosureResponseSchema.safeParse({
        ...body,
        vaultObjects: [{ ...body.vaultObjects[0], target: 'UNKNOWN_TARGET' }],
      }).success,
    ).toBe(false);
  });
});
