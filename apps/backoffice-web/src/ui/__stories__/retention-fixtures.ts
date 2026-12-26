import type {
  AccountListResponse,
  RetentionDisclosureResponse,
  RetentionHold,
  RetentionHoldDetailResponse,
  RetentionLookupResponse,
  RetentionVaultObjectLookupResponse,
  SessionInfoResponse,
} from '@repo/shared/backoffice';
import type { DisclosureRequest } from '../../screens/retention/disclosure-request';
import type { HoldRequest } from '../../screens/retention/hold-request';
import type { ActiveSession } from '../../server/session';
import { OWNER_ID, accountList, activeOwner } from './fixtures';

// Retained personal data fixtures (design guide ⑨): fake values only, `@example.test` addresses and fixed ids.

export const OFFICER_ID = '7f9c83e5-0000-4000-8000-000000000007';
/** The server time the story pages were drawn at. */
export const RETENTION_NOW = '2026-11-24T10:00:00+09:00';

/** The owner as approver of these requests: decides, and cannot look up or open. */
export const activeRetentionApprover: ActiveSession = {
  ...activeOwner,
  session: {
    ...activeOwner.session,
    permissions: [...activeOwner.session.permissions, 'admin:retention:approve'],
  } satisfies SessionInfoResponse,
};

export const activeRetentionOfficer: ActiveSession = {
  ...activeOwner,
  session: {
    ...activeOwner.session,
    account: { id: OFFICER_ID, email: 'retention@example.test', displayName: '보존 담당 운영자' },
    roles: ['RETENTION_OFFICER'],
    permissions: [
      'admin:restricted:retained-vault-read',
      'admin:restricted:retained-vault-export',
      'admin:restricted:retention-hold',
    ],
  } satisfies SessionInfoResponse,
};

/** The account list the owner reads, with the officer whose requests the stories show. */
export const retentionAccountList: AccountListResponse = {
  ...accountList,
  accounts: [
    ...accountList.accounts,
    {
      ...accountList.accounts[0]!,
      ...activeRetentionOfficer.session.account,
      roles: ['RETENTION_OFFICER'],
    },
  ],
};

const IDENTITY_IDS = [
  '5b1e0c74-0000-4000-8000-0000000000b1',
  '8d2f1d85-0000-4000-8000-0000000000b2',
] as const;
const CHAT_IDS = [
  'c1a0f3b6-0000-4000-8000-0000000000c1',
  'c2b1a4c7-0000-4000-8000-0000000000c2',
  'c3c2b5d8-0000-4000-8000-0000000000c3',
] as const;
const SEGMENT_ID = 'c4d3c6e9-0000-4000-8000-0000000000c4';

export const retainedIdentities: RetentionLookupResponse = {
  identities: [
    {
      retainedIdentityId: IDENTITY_IDS[0],
      deletedAt: '2026-11-22T14:03:20+09:00',
      disposeAfter: '2027-11-22T14:03:20+09:00',
      activeHoldReasons: ['REPORT_REVIEW'],
    },
    {
      retainedIdentityId: IDENTITY_IDS[1],
      deletedAt: '2026-08-30T09:41:07+09:00',
      disposeAfter: null,
      activeHoldReasons: ['ENFORCEMENT_RECORD', 'LEGAL_HOLD'],
    },
  ],
};

export const retainedChatObjects: RetentionVaultObjectLookupResponse = {
  objects: CHAT_IDS.map((retainedVaultObjectId, index) => ({
    retainedVaultObjectId,
    target: 'CHAT_MESSAGE_BODY' as const,
    retainedAt: `2026-11-22T14:0${5 - index}:20+09:00`,
    disposeAfter: '2029-11-22T14:03:20+09:00',
    activeHoldReasons: ['CHAT_THREAD_ARCHIVE' as const],
  })),
  nextPage: { beforeTime: '2026-11-22T14:03:20+09:00', beforeId: CHAT_IDS[2] },
};

/** A conversation segment is found and cannot be chosen yet. */
export const retainedSegmentObject: RetentionVaultObjectLookupResponse = {
  objects: [
    {
      retainedVaultObjectId: SEGMENT_ID,
      target: 'CHAT_MESSAGE_SEGMENT',
      retainedAt: '2026-11-20T11:00:00+09:00',
      disposeAfter: null,
      activeHoldReasons: ['LEGAL_HOLD'],
    },
  ],
  nextPage: null,
};

/** Another operator's request, waiting: two chat messages and one match for a police request, with an export. */
export const disclosureRequest: DisclosureRequest = {
  id: '9a3b2c1d-0000-4000-8000-0000000000d1',
  kind: 'RETENTION_DISCLOSURE',
  status: 'PENDING',
  contentDigest: 'c'.repeat(64),
  content: {
    kind: 'RETENTION_DISCLOSURE',
    reason: 'LAW_ENFORCEMENT_REQUEST',
    evidenceDocumentNumber: '2026-수사협조-0147',
    target: { type: 'RETAINED_VAULT_OBJECT', ids: [...CHAT_IDS] },
    includeExport: true,
  },
  vaultObjectCounts: [
    { target: 'CHAT_MESSAGE_BODY', count: 2 },
    { target: 'MATCH_HISTORY_ENTRY', count: 1 },
  ],
  requestedByAccountId: OFFICER_ID,
  expiresAt: '2026-12-01T09:30:00+09:00',
  decidedByAccountId: null,
  closedAt: null,
  decisionReason: null,
  selfApproved: false,
  consumedAt: null,
  createdAt: '2026-11-24T09:30:00+09:00',
};

export const identityDisclosureRequest: DisclosureRequest = {
  ...disclosureRequest,
  id: '8b4c3d2e-0000-4000-8000-0000000000d2',
  content: {
    kind: 'RETENTION_DISCLOSURE',
    reason: 'REPORT_REVIEW',
    evidenceDocumentNumber: 'REPORT-20261120-12',
    target: { type: 'RETAINED_IDENTITY', ids: [IDENTITY_IDS[0]] },
    identityItems: ['EMAIL', 'ORIGINAL_USER_ID'],
    includeExport: false,
  },
  vaultObjectCounts: [],
  createdAt: '2026-11-24T09:12:00+09:00',
};

const approved = {
  status: 'APPROVED',
  decidedByAccountId: OWNER_ID,
  closedAt: '2026-11-24T09:45:10+09:00',
} as const;

export const approvedDisclosureRequest: DisclosureRequest = { ...disclosureRequest, ...approved };

/** The owner, the one active approver, made and approved it. */
export const selfApprovedDisclosureRequest: DisclosureRequest = {
  ...identityDisclosureRequest,
  ...approved,
  id: '7c5d4e3f-0000-4000-8000-0000000000d3',
  requestedByAccountId: OWNER_ID,
  selfApproved: true,
};

export const openedDisclosureRequest: DisclosureRequest = {
  ...approvedDisclosureRequest,
  id: '6d6e5f40-0000-4000-8000-0000000000d4',
  consumedAt: '2026-11-24T09:50:32+09:00',
};

export const lapsedDisclosureRequest: DisclosureRequest = {
  ...identityDisclosureRequest,
  ...approved,
  id: '5e7f6051-0000-4000-8000-0000000000d5',
  closedAt: '2026-11-22T16:20:00+09:00',
  createdAt: '2026-11-22T15:00:00+09:00',
};

export const rejectedDisclosureRequest: DisclosureRequest = {
  ...disclosureRequest,
  id: '4f807162-0000-4000-8000-0000000000d6',
  status: 'REJECTED',
  decidedByAccountId: OWNER_ID,
  closedAt: '2026-11-21T10:00:00+09:00',
  decisionReason: 'TARGET_TOO_BROAD',
  createdAt: '2026-11-21T09:00:00+09:00',
};

export const cancelledDisclosureRequest: DisclosureRequest = {
  ...identityDisclosureRequest,
  id: '30918273-0000-4000-8000-0000000000d7',
  status: 'CANCELLED',
  closedAt: '2026-11-20T10:00:00+09:00',
  createdAt: '2026-11-20T09:00:00+09:00',
};

export const expiredDisclosureRequest: DisclosureRequest = {
  ...identityDisclosureRequest,
  id: '21a29384-0000-4000-8000-0000000000d8',
  status: 'EXPIRED',
  createdAt: '2026-11-10T09:00:00+09:00',
  expiresAt: '2026-11-17T09:00:00+09:00',
  closedAt: '2026-11-17T09:00:00+09:00',
};

export const pendingDisclosureRequests = [disclosureRequest, identityDisclosureRequest];
export const everyDisclosureRequest = [
  disclosureRequest,
  { ...approvedDisclosureRequest, id: 'a0b1c2d3-0000-4000-8000-0000000000d9' },
  openedDisclosureRequest,
  lapsedDisclosureRequest,
  rejectedDisclosureRequest,
  cancelledDisclosureRequest,
  expiredDisclosureRequest,
];

const chatPayload = (index: number, body: string, sentAt: string) => ({
  schemaVersion: 1,
  messageId: `d${index}000000-0000-4000-8000-0000000000e1`,
  threadId: 'e1000000-0000-4000-8000-0000000000e1',
  senderParticipantId: 'f1000000-0000-4000-8000-0000000000e1',
  sentAt,
  body,
  bodyVersionAtRetention: 1,
  retainedAt: '2026-11-22T14:05:20+09:00',
  tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
  identityLinkReviewedAt: null,
});

/** Two chat messages opened and the match gone since the request, with the export approved. */
export const chatDisclosure: RetentionDisclosureResponse = {
  requestId: approvedDisclosureRequest.id,
  openedAt: '2026-11-24T10:00:04+09:00',
  openedByAccountId: OFFICER_ID,
  includeExport: true,
  identities: [],
  vaultObjects: [
    {
      retainedVaultObjectId: CHAT_IDS[0],
      target: 'CHAT_MESSAGE_BODY',
      retainedAt: '2026-11-22T14:05:20+09:00',
      payloadSchemaVersion: 1,
      payload: chatPayload(
        1,
        '안녕하세요! 저는 보통 11시쯤 자요.\n혹시 주말에는 몇 시에 일어나세요?',
        '2026-11-10T21:14:05+09:00',
      ),
    },
    {
      retainedVaultObjectId: CHAT_IDS[1],
      target: 'CHAT_MESSAGE_BODY',
      retainedAt: '2026-11-22T14:04:20+09:00',
      payloadSchemaVersion: 1,
      payload: chatPayload(2, '네, 그럼 내일 다시 이야기해요.', '2026-11-10T21:16:40+09:00'),
    },
  ],
  unavailable: [{ type: 'RETAINED_VAULT_OBJECT', id: CHAT_IDS[2] }],
};

export const identityDisclosure: RetentionDisclosureResponse = {
  requestId: identityDisclosureRequest.id,
  openedAt: '2026-11-24T10:00:04+09:00',
  openedByAccountId: OFFICER_ID,
  includeExport: false,
  identities: [
    {
      retainedIdentityId: IDENTITY_IDS[0],
      email: 'withdrawn-member@example.test',
      originalUserId: '02a3b4c5-0000-4000-8000-0000000000f1',
    },
  ],
  vaultObjects: [],
  unavailable: [],
};

/** The kinds other than chat: long profile, match, name and college changes, and a list of sign-ins. */
export const everyKindDisclosure: RetentionDisclosureResponse = {
  ...chatDisclosure,
  includeExport: false,
  vaultObjects: [
    {
      retainedVaultObjectId: '13000000-0000-4000-8000-0000000000c5',
      target: 'SEASON_PROFILE_HISTORY',
      retainedAt: '2026-11-22T14:05:20+09:00',
      payloadSchemaVersion: 1,
      payload: {
        schemaVersion: 1,
        history: {
          id: '13000000-0000-4000-8000-0000000000e5',
          participantId: 'f1000000-0000-4000-8000-0000000000e1',
          seasonId: 'a1000000-0000-4000-8000-0000000000e5',
          nicknameSnapshot: '조용한너구리',
          collegeCode: 'IT',
          birthYear: 2005,
          intro: '일찍 자고 일찍 일어나는 편이에요.',
          bedtime: 'BETWEEN_22_24',
          smokingBehavior: 'NON_SMOKER',
          smokingTolerance: 'NON_SMOKER_ONLY',
          registeredAtSnapshot: '2026-08-20T10:00:00+09:00',
          source: 'REGISTRATION',
          createdAt: '2026-08-20T10:00:00+09:00',
        },
      },
    },
    {
      retainedVaultObjectId: '14000000-0000-4000-8000-0000000000c6',
      target: 'NICKNAME_AUDIT_EVENT',
      retainedAt: '2026-11-22T14:05:20+09:00',
      payloadSchemaVersion: 2,
      payload: {
        schemaVersion: 2,
        eventId: '14000000-0000-4000-8000-0000000000e6',
        previousNickname: '조용한너구리',
        nextNickname: '새벽수달',
        changedAt: '2026-09-02T13:20:00+09:00',
        changedBySubject: true,
      },
    },
    {
      retainedVaultObjectId: '15000000-0000-4000-8000-0000000000c7',
      target: 'AUTH_SECURITY_RECORD',
      retainedAt: '2026-11-22T14:05:20+09:00',
      payloadSchemaVersion: 1,
      payload: {
        schemaVersion: 1,
        sessions: [
          {
            id: '15000000-0000-4000-8000-0000000000e7',
            deviceName: 'Chrome · macOS',
            createdAt: '2026-11-01T09:00:00+09:00',
            expiresAt: '2026-12-01T09:00:00+09:00',
            revokedAt: '2026-11-22T14:03:20+09:00',
          },
          {
            id: '16000000-0000-4000-8000-0000000000e8',
            deviceName: 'Safari · iOS',
            createdAt: '2026-11-15T22:10:00+09:00',
            expiresAt: '2026-12-15T22:10:00+09:00',
            revokedAt: null,
          },
        ],
      },
    },
  ],
  unavailable: [],
};

// Holds an approved request placed, and the requests about them.
const HOLD_IDS = [
  'e1a40b5c-0000-4000-8000-0000000000f1',
  'e2b51c6d-0000-4000-8000-0000000000f2',
  'e3c62d7e-0000-4000-8000-0000000000f3',
] as const;

export const reviewDueHold: RetentionHold = {
  retentionCaseId: HOLD_IDS[0],
  reason: 'LEGAL_HOLD',
  legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
  targetType: 'RETAINED_IDENTITY',
  identityCount: 1,
  vaultObjectCounts: [
    { target: 'CHAT_MESSAGE_BODY', count: 12 },
    { target: 'MATCH_HISTORY_ENTRY', count: 2 },
    { target: 'AUTH_SECURITY_RECORD', count: 5 },
  ],
  holdUntil: null,
  reviewDueAt: '2026-11-20T10:15:00+09:00',
  reviewDue: true,
  evidenceDocumentNumber: '2025-수사협조-0098',
  placedAt: '2025-11-20T10:15:00+09:00',
  openRequest: null,
};

export const disputeHold: RetentionHold = {
  ...reviewDueHold,
  retentionCaseId: HOLD_IDS[1],
  reason: 'DISPUTE_RESPONSE',
  legalHoldReason: null,
  targetType: 'RETAINED_VAULT_OBJECT',
  identityCount: 0,
  vaultObjectCounts: [{ target: 'CHAT_MESSAGE_BODY', count: 3 }],
  holdUntil: '2028-06-30T23:59:59+09:00',
  reviewDueAt: '2027-10-02T14:20:00+09:00',
  reviewDue: false,
  evidenceDocumentNumber: '2026-분쟁-0031',
  placedAt: '2026-10-02T14:20:00+09:00',
};

export const shortHold: RetentionHold = {
  ...disputeHold,
  retentionCaseId: HOLD_IDS[2],
  reason: 'REPORT_REVIEW',
  vaultObjectCounts: [{ target: 'NICKNAME_AUDIT_EVENT', count: 1 }],
  holdUntil: '2027-05-31T23:59:59+09:00',
  reviewDueAt: null,
  evidenceDocumentNumber: 'REPORT-20261111-04',
  placedAt: '2026-11-12T09:05:00+09:00',
};

export const holdList = [reviewDueHold, disputeHold, shortHold];

export function holdDetail(hold: RetentionHold): RetentionHoldDetailResponse {
  return {
    hold,
    target:
      hold.targetType === 'RETAINED_IDENTITY'
        ? { type: 'RETAINED_IDENTITY', ids: [IDENTITY_IDS[1]] }
        : { type: 'RETAINED_VAULT_OBJECT', ids: [...CHAT_IDS] },
  };
}

export const placeHoldRequest: HoldRequest = {
  ...disclosureRequest,
  id: 'f1d73e8f-0000-4000-8000-0000000000a1',
  kind: 'RETENTION_HOLD',
  content: {
    kind: 'RETENTION_HOLD',
    reason: 'LEGAL_HOLD',
    legalHoldReason: 'LAW_ENFORCEMENT_REQUEST',
    evidenceDocumentNumber: '2026-수사협조-0147',
    target: { type: 'RETAINED_IDENTITY', ids: [IDENTITY_IDS[0]] },
    holdUntil: null,
  },
  vaultObjectCounts: [],
  earliestDisposeAfter: '2026-11-27T14:03:20+09:00',
};

export const releaseHoldRequest: HoldRequest = {
  ...disclosureRequest,
  id: 'f2e84f90-0000-4000-8000-0000000000a2',
  kind: 'RETENTION_HOLD_RELEASE',
  content: {
    kind: 'RETENTION_HOLD_RELEASE',
    retentionCaseId: HOLD_IDS[0],
    releaseReason: 'LEGAL_HOLD_LIFTED',
    evidenceDocumentNumber: '2026-수사종결-0012',
  },
  vaultObjectCounts: [],
  createdAt: '2026-11-24T08:40:00+09:00',
  expiresAt: '2026-12-01T08:40:00+09:00',
};

export const waitingHoldRequest: HoldRequest = {
  ...placeHoldRequest,
  ...approved,
  id: 'f3f950a1-0000-4000-8000-0000000000a3',
  createdAt: '2026-11-24T09:05:00+09:00',
};

export const doneHoldRequest: HoldRequest = {
  ...waitingHoldRequest,
  id: 'f40a61b2-0000-4000-8000-0000000000a4',
  consumedAt: '2026-11-24T09:45:12+09:00',
  appliedTargetCount: 20,
};

export const goneHoldRequest: HoldRequest = {
  ...doneHoldRequest,
  id: 'f51b72c3-0000-4000-8000-0000000000a5',
  appliedTargetCount: 0,
};
