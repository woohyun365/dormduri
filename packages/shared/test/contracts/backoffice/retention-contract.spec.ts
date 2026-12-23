import { describe, expect, it } from 'vitest';
import {
  RETENTION_DISCLOSURE_WINDOW_HOURS,
  RETENTION_REQUEST_MAX_TARGETS,
  retentionDisclosureResponseSchema,
  retentionHoldDetailResponseSchema,
  retentionHoldListQuerySchema,
  retentionHoldListResponseSchema,
  retentionLookupRequestSchema,
  retentionLookupResponseSchema,
  retentionRequestApproveRequestSchema,
  retentionRequestCreateSchema,
  retentionRequestListQuerySchema,
  retentionRequestRejectRequestSchema,
  retentionRequestSchema,
  retentionVaultObjectLookupRequestSchema,
  retentionVaultObjectLookupResponseSchema,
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

const DIGEST = 'a'.repeat(64);

/** A pending disclosure of two retained chat messages, as the API lists it. */
const listedRequest = {
  id: CASE_ID,
  kind: 'RETENTION_DISCLOSURE',
  status: 'PENDING',
  contentDigest: DIGEST,
  content: {
    kind: 'RETENTION_DISCLOSURE',
    reason: 'REPORT_REVIEW',
    evidenceDocumentNumber: 'REPORT-17',
    target: { type: 'RETAINED_VAULT_OBJECT', ids: [OBJECT_ID, ANCHOR_ID] },
    includeExport: false,
  },
  vaultObjectCounts: [{ target: 'CHAT_MESSAGE_BODY', count: 2 }],
  requestedByAccountId: ANCHOR_ID,
  expiresAt: '2026-12-29T00:00:00.000Z',
  decidedByAccountId: null,
  closedAt: null,
  decisionReason: null,
  selfApproved: false,
  consumedAt: null,
  createdAt: '2026-12-22T00:00:00.000Z',
};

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

  it('lists the requests about holds and the ones that wait to be carried out', () => {
    expect(retentionRequestListQuerySchema.parse({ holds: 'true', waiting: 'false' })).toEqual({
      holds: true,
      waiting: false,
      limit: 50,
    });
    expect(retentionRequestListQuerySchema.safeParse({ waiting: 'soon' }).success).toBe(false);
  });
});

describe('RRPD hold contract', () => {
  const hold = {
    retentionCaseId: CASE_ID,
    reason: 'LEGAL_HOLD',
    legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
    targetType: 'RETAINED_IDENTITY',
    identityCount: 1,
    vaultObjectCounts: [{ target: 'CHAT_MESSAGE_BODY', count: 12 }],
    holdUntil: null,
    reviewDueAt: '2027-12-20T00:00:00.000Z',
    reviewDue: false,
    evidenceDocumentNumber: '2026-수사-0012',
    placedAt: '2026-12-20T00:00:00.000Z',
    openRequest: { id: ANCHOR_ID, kind: 'RETENTION_HOLD_RELEASE', status: 'PENDING' },
  };

  it('shows what a request to hold judges by, and what it reached once it was carried out', () => {
    const request = {
      ...listedRequest,
      kind: 'RETENTION_HOLD',
      content: disputeHold,
      vaultObjectCounts: [{ target: 'CHAT_MESSAGE_BODY', count: 1 }],
      earliestDisposeAfter: '2026-12-25T00:00:00.000Z',
    };
    expect(retentionRequestSchema.parse(request)).toEqual(request);
    const done = {
      ...request,
      status: 'APPROVED',
      earliestDisposeAfter: null,
      appliedTargetCount: 0,
    };
    expect(retentionRequestSchema.parse(done)).toEqual(done);
    expect(retentionRequestSchema.safeParse({ ...done, appliedTargetCount: -1 }).success).toBe(
      false,
    );
  });

  it('lists holds with counts and codes, what waits over every page, and nothing of the data', () => {
    expect(retentionHoldListQuerySchema.parse({ reviewDue: 'true', limit: '20' })).toEqual({
      reviewDue: true,
      limit: 20,
    });
    expect(retentionHoldListQuerySchema.safeParse({ beforeId: CASE_ID }).success).toBe(false);
    const body = { holds: [hold], attention: { reviewDue: 1, waiting: 2 }, nextPage: null };
    expect(retentionHoldListResponseSchema.parse(body)).toEqual(body);
    const [parsed] = retentionHoldListResponseSchema.parse({
      ...body,
      holds: [{ ...hold, email: 'member@example.com' }],
    }).holds;
    expect(parsed).not.toHaveProperty('email');
    expect(
      retentionHoldListResponseSchema.safeParse({
        ...body,
        holds: [{ ...hold, reason: 'ACCOUNT_DELETION' }],
      }).success,
    ).toBe(false);
  });

  it('gives one hold with the targets a request to continue it names again', () => {
    const body = { hold, target: { type: 'RETAINED_IDENTITY', ids: [ANCHOR_ID] } };
    expect(retentionHoldDetailResponseSchema.parse(body)).toEqual(body);
    expect(retentionHoldDetailResponseSchema.safeParse({ hold }).success).toBe(false);
  });
});

describe('RRPD decision contract', () => {
  it('approves by the digest alone, with no reason to write', () => {
    expect(retentionRequestApproveRequestSchema.parse({ contentDigest: DIGEST })).toEqual({
      contentDigest: DIGEST,
    });
    expect(
      retentionRequestApproveRequestSchema.safeParse({
        contentDigest: DIGEST,
        reason: '근거 문서를 확인함',
      }).success,
    ).toBe(false);
  });

  it('rejects with one of five reason codes and never a sentence (OA-R7)', () => {
    for (const reason of [
      'EVIDENCE_NOT_CONFIRMED',
      'REASON_TARGET_MISMATCH',
      'TARGET_TOO_BROAD',
      'WRONG_TARGET',
      'DUPLICATE_REQUEST',
    ]) {
      expect(
        retentionRequestRejectRequestSchema.safeParse({ contentDigest: DIGEST, reason }).success,
        reason,
      ).toBe(true);
    }
    for (const reason of ['근거 문서를 확인하지 못했습니다', '', undefined]) {
      expect(
        retentionRequestRejectRequestSchema.safeParse({ contentDigest: DIGEST, reason }).success,
        String(reason),
      ).toBe(false);
    }
  });

  it('lists a request with the kinds and counts of its vault objects and a code as its decision reason', () => {
    expect(retentionRequestSchema.parse(listedRequest)).toEqual(listedRequest);
    expect(
      retentionRequestSchema.safeParse({ ...listedRequest, vaultObjectCounts: undefined }).success,
    ).toBe(false);
    expect(
      retentionRequestSchema.safeParse({ ...listedRequest, decisionReason: 'WRONG_TARGET' })
        .success,
    ).toBe(true);
    expect(
      retentionRequestSchema.safeParse({ ...listedRequest, decisionReason: '대상이 틀렸습니다' })
        .success,
    ).toBe(false);
  });

  it('refuses a request whose kind is not the kind of its content', () => {
    const result = retentionRequestSchema.safeParse({ ...listedRequest, kind: 'RETENTION_HOLD' });
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual(['content.kind']);
  });

  it('opens an approved request within one day', () => {
    expect(RETENTION_DISCLOSURE_WINDOW_HOURS).toBe(24);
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

  it('looks up a retained identity by its id too, and takes one of the two', () => {
    expect(retentionLookupRequestSchema.parse({ retainedIdentityId: ANCHOR_ID })).toEqual({
      retainedIdentityId: ANCHOR_ID,
    });
    for (const body of [
      {},
      { email: 'member@example.com', retainedIdentityId: ANCHOR_ID },
      { retainedIdentityId: 'not an id' },
    ]) {
      expect(retentionLookupRequestSchema.safeParse(body).success, JSON.stringify(body)).toBe(
        false,
      );
    }
  });

  it('looks up the vault objects of an identity by kind and page, or one object by its id', () => {
    const byIdentity = { retainedIdentityId: ANCHOR_ID, target: 'CHAT_MESSAGE_BODY' };
    const cursor = { beforeTime: '2026-12-20T00:00:00.000Z', beforeId: OBJECT_ID };
    expect(retentionVaultObjectLookupRequestSchema.parse(byIdentity)).toEqual({
      ...byIdentity,
      limit: 50,
    });
    expect(
      retentionVaultObjectLookupRequestSchema.parse({ ...byIdentity, ...cursor, limit: 100 }),
    ).toEqual({ ...byIdentity, ...cursor, limit: 100 });
    const byObject = { retainedVaultObjectId: OBJECT_ID };
    expect(retentionVaultObjectLookupRequestSchema.parse(byObject)).toEqual(byObject);
    for (const body of [
      {},
      { retainedIdentityId: ANCHOR_ID },
      { ...byIdentity, target: 'UNKNOWN_TARGET' },
      { ...byIdentity, ...byObject },
      { ...byObject, limit: 20 },
      { ...byIdentity, beforeTime: cursor.beforeTime },
      { ...byIdentity, beforeId: cursor.beforeId },
      { ...byIdentity, limit: 0 },
      { ...byIdentity, limit: 101 },
      { ...byIdentity, limit: '20' },
    ]) {
      expect(
        retentionVaultObjectLookupRequestSchema.safeParse(body).success,
        JSON.stringify(body),
      ).toBe(false);
    }
  });

  it('shows the id, kind, times and hold reasons of vault objects and nothing of the payload', () => {
    const object = {
      retainedVaultObjectId: OBJECT_ID,
      target: 'CHAT_MESSAGE_BODY',
      retainedAt: '2026-01-02T03:04:05.000Z',
      disposeAfter: null,
      activeHoldReasons: ['REPORT_REVIEW'],
    };
    const body = {
      objects: [object],
      nextPage: { beforeTime: object.retainedAt, beforeId: OBJECT_ID },
    };
    expect(retentionVaultObjectLookupResponseSchema.parse(body)).toEqual(body);
    const parsed = retentionVaultObjectLookupResponseSchema.parse({
      objects: [{ ...object, payload: { body: 'text' }, senderId: ANCHOR_ID }],
      nextPage: null,
    });
    expect(parsed).toEqual({ objects: [object], nextPage: null });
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
