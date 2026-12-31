import { readdirSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BffRouteContext } from '@/bff/mutation-route';
import { appealUpheld, suspensionAppeal } from '@/ui/__stories__/appeal-fixtures';
import {
  nicknameEnforced,
  recheckAnswer,
  reviewDismissed,
  termSaved,
} from '@/ui/__stories__/moderation-fixtures';
import { endedLink, posterLink } from '@/ui/__stories__/product-metrics-fixtures';
import { earlierAccounts, memberMeasures, warned } from '@/ui/__stories__/report-fixtures';
import { ticketAppeal } from '@/ui/__stories__/support-fixtures';
import { codeMail, member } from '@/ui/__stories__/user-fixtures';

/**
 * Every BFF route, the upstream call it makes and what the page gets back (README §3). A new route
 * fails this test until it is listed here, so no route opens without the same-origin guard and the
 * session check, and each route module runs its success path against an upstream fake: the upstream
 * path, the forwarded body, the 200 (body) or 204 (none) pairing, the page projection and the cookie.
 */
const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const TOKEN = 't'.repeat(43);
const NOW = '2026-11-22T04:00:00.000Z';
const CHALLENGE = { challengeId: ID, options: { challenge: 'c'.repeat(43) } };
const AUTH_CREDENTIAL = {
  id: 'Y3JlZA',
  rawId: 'Y3JlZA',
  type: 'public-key',
  response: { clientDataJSON: 'Y2Q', authenticatorData: 'YWQ', signature: 'c2ln' },
  clientExtensionResults: {},
};
const REGISTRATION_CREDENTIAL = {
  id: 'Y3JlZA',
  rawId: 'Y3JlZA',
  type: 'public-key',
  response: { clientDataJSON: 'Y2Q', attestationObject: 'YXR0' },
  clientExtensionResults: {},
};
const session = (scope: 'FULL' | 'RECOVERY') => ({
  session: { token: TOKEN, scope, absoluteExpiresAt: NOW },
});
const TOTP = { secret: 'A'.repeat(32), uri: 'otpauth://totp/Dormduri:owner' };
const RECOVERY_CODES = ['ABCDE-FGHIJ', 'KLMNO-PQRST'];
const ACCESS_REQUEST = {
  id: ID,
  kind: 'ROLE_GRANT',
  status: 'PENDING',
  contentDigest: 'a'.repeat(64),
  targetAccountId: ID,
  targetRole: 'AUDITOR',
  requestedByAccountId: ID,
  requestReason: null,
  expiresAt: NOW,
  decidedByAccountId: null,
  closedAt: null,
  decisionReason: null,
  selfApproved: false,
  createdAt: NOW,
};

const LEGAL_DRAFT_BODY = {
  kind: 'AGE_14_OR_ABOVE_NOTICE',
  contentSchemaVersion: 1,
  title: '만 14세 이상 확인',
  summaryItems: [],
  sections: [{ type: 'paragraph', text: '만 14세 이상만 가입할 수 있습니다.' }],
  changeSummary: '첫 게시',
  noticeClass: 'INITIAL',
  consentRequired: false,
  proposedEffectiveDate: '2026-06-22',
};
const LEGAL_DRAFT = {
  id: ID,
  kind: 'AGE_14_OR_ABOVE_NOTICE',
  status: 'EDITING',
  revision: 1,
  basedOnVersionId: null,
  authorAccountId: ID,
  content: { ...LEGAL_DRAFT_BODY, appliesUntil: null },
  contentDigest: 'b'.repeat(64),
  createdAt: NOW,
  updatedAt: NOW,
};
const LEGAL_REQUEST = {
  id: ID,
  kind: 'LEGAL_PUBLISH',
  status: 'PENDING',
  contentDigest: 'b'.repeat(64),
  targetLegalDraftId: ID,
  targetLegalVersionId: null,
  requestedByAccountId: ID,
  requestReason: null,
  expiresAt: NOW,
  decidedByAccountId: null,
  closedAt: null,
  decisionReason: null,
  selfApproved: false,
  createdAt: NOW,
};
const LEGAL_VERSION = {
  id: ID,
  kind: 'AGE_14_OR_ABOVE_NOTICE',
  version: 'age-14-or-above-notice-2026-06-22',
  title: '만 14세 이상 확인',
  changeSummary: '첫 게시',
  noticeClass: 'INITIAL',
  consentRequired: false,
  effectiveDate: '2026-06-22',
  appliesUntil: null,
  contentDigest: 'b'.repeat(64),
  publishedAt: NOW,
  withdrawnAt: null,
  requestedByAccountId: ID,
  approvedByAccountId: ID,
  selfApproved: true,
};
const NOTICE_CONTENT = {
  title: '정기 점검 안내',
  summary: '새벽에 서비스를 멈춥니다.',
  severity: 'MAINTENANCE',
  expiresAt: '2026-11-24T19:00:00.000Z',
  maintenanceStartsAt: '2026-11-24T17:00:00.000Z',
  maintenanceEndsAt: '2026-11-24T19:00:00.000Z',
  body: '점검 동안 로그인과 매칭을 쓸 수 없습니다.',
};
const NOTICE = {
  ...NOTICE_CONTENT,
  id: ID,
  status: 'DRAFT',
  revision: 1,
  publishedAt: null,
  withdrawnAt: null,
  createdByName: '콘텐츠 운영자',
  updatedByName: '콘텐츠 운영자',
  createdAt: NOW,
  updatedAt: NOW,
};
const FAQ_CONTENT = {
  category: 'ACCOUNT',
  question: '누가 가입할 수 있나요?',
  answer: '학교 이메일로 인증한 재학생이면 가입할 수 있어요.',
  placements: [{ surface: 'SUPPORT_CENTER', sortOrder: 10 }],
};
const FAQ_ARTICLE = { ...FAQ_CONTENT, id: ID, published: false, createdAt: NOW, updatedAt: NOW };

const RETENTION_DISCLOSURE = {
  kind: 'RETENTION_DISCLOSURE',
  reason: 'REPORT_REVIEW',
  evidenceDocumentNumber: 'REPORT-12',
  target: { type: 'RETAINED_IDENTITY', ids: [ID] },
  identityItems: ['EMAIL'],
  includeExport: false,
};
const RETENTION_REQUEST = {
  id: ID,
  kind: 'RETENTION_DISCLOSURE',
  status: 'PENDING',
  contentDigest: 'c'.repeat(64),
  content: RETENTION_DISCLOSURE,
  vaultObjectCounts: [],
  requestedByAccountId: ID,
  expiresAt: NOW,
  decidedByAccountId: null,
  closedAt: null,
  decisionReason: null,
  selfApproved: false,
  consumedAt: null,
  createdAt: NOW,
};

const REPORT_RESOLVED = {
  reportId: ID,
  status: 'RESOLVED',
  reviewStartedAt: NOW,
  closedAt: NOW,
  resolution: 'NO_ACTION',
};
const WARNING_STEP = {
  kind: 'WARNING',
  severity: 'MINOR',
  reason: 'SPAM_OR_AD',
  stepOverrideReason: null,
};

interface RouteSpec {
  readonly access: 'public' | 'session';
  /** Upstream path with every path id set to ID. */
  readonly upstream: string;
  /** The upstream method when it is not POST (a draft save is a PUT); the browser always posts. */
  readonly upstreamMethod?: 'PUT' | 'GET';
  readonly body?: unknown;
  /** What the page posts for a GET upstream: it goes on as the query, without a body. */
  readonly query?: Readonly<Record<string, string>>;
  /** The upstream's success answer: a JSON body (200) or none (204). */
  readonly upstreamBody?: unknown;
  /** What the page gets: the upstream body unless the route projects it; none means 204. */
  readonly page?: unknown;
  /** A request the screen makes on its own: the answer marks no activity (operator-access.md OA-R3). */
  readonly background?: boolean;
  /** Login and registration put the token in the cookie, never in the page body. */
  readonly issuesSession?: boolean;
}

const EXPECTED_ROUTES: Record<string, RouteSpec> = {
  'auth/login/password': {
    access: 'public',
    upstream: '/auth/login/password',
    body: { email: 'owner@backoffice.test', password: 'p'.repeat(12) },
    upstreamBody: { ...CHALLENGE, recovery: { totp: true, recoveryCode: false } },
  },
  'auth/login/passkey': {
    access: 'public',
    upstream: '/auth/login/passkey',
    body: { challengeId: ID, credential: AUTH_CREDENTIAL },
    upstreamBody: session('FULL'),
    page: { scope: 'FULL' },
    issuesSession: true,
  },
  'auth/login/totp': {
    access: 'public',
    upstream: '/auth/login/totp',
    body: { challengeId: ID, code: '123456' },
    upstreamBody: session('RECOVERY'),
    page: { scope: 'RECOVERY' },
    issuesSession: true,
  },
  'auth/login/recovery-code': {
    access: 'public',
    upstream: '/auth/login/recovery-code',
    body: { challengeId: ID, code: 'ABCDE-FGHIJ' },
    upstreamBody: session('RECOVERY'),
    page: { scope: 'RECOVERY' },
    issuesSession: true,
  },
  'auth/registration/options': {
    access: 'public',
    upstream: '/auth/registration/options',
    body: { code: 'c'.repeat(16) },
    upstreamBody: { ...CHALLENGE, email: 'owner@backoffice.test', displayName: 'Owner' },
  },
  'auth/registration': {
    access: 'public',
    upstream: '/auth/registration',
    body: {
      code: 'c'.repeat(16),
      password: 'p'.repeat(12),
      challengeId: ID,
      credential: REGISTRATION_CREDENTIAL,
    },
    upstreamBody: {
      ...session('FULL'),
      accountId: ID,
      totp: TOTP,
      recoveryCodes: RECOVERY_CODES,
    },
    page: { scope: 'FULL', totp: TOTP, recoveryCodes: RECOVERY_CODES },
    issuesSession: true,
  },
  'auth/password-reset': {
    access: 'public',
    upstream: '/auth/password-reset',
    body: { code: 'c'.repeat(16), newPassword: 'p'.repeat(12) },
  },
  'auth/password': {
    access: 'session',
    upstream: '/auth/password',
    body: { newPassword: 'p'.repeat(12) },
  },
  'auth/logout': { access: 'session', upstream: '/auth/logout' },
  'auth/passkeys/options': {
    access: 'session',
    upstream: '/auth/passkeys/options',
    upstreamBody: CHALLENGE,
  },
  'auth/passkeys': {
    access: 'session',
    upstream: '/auth/passkeys',
    body: { challengeId: ID, credential: REGISTRATION_CREDENTIAL, label: 'MacBook' },
    upstreamBody: { passkeyId: ID },
  },
  'auth/reauthentication/options': {
    access: 'session',
    upstream: '/auth/reauthentication/options',
    upstreamBody: CHALLENGE,
  },
  'auth/reauthentication': {
    access: 'session',
    upstream: '/auth/reauthentication',
    body: { challengeId: ID, credential: AUTH_CREDENTIAL },
    upstreamBody: { reauthenticatedUntil: NOW },
  },
  'auth/totp/confirm': {
    access: 'session',
    upstream: '/auth/totp/confirm',
    body: { code: '123456' },
  },
  'auth/totp': { access: 'session', upstream: '/auth/totp', upstreamBody: TOTP },
  'auth/recovery-codes': {
    access: 'session',
    upstream: '/auth/recovery-codes',
    upstreamBody: { recoveryCodes: RECOVERY_CODES },
  },
  'accounts/invitations': {
    access: 'session',
    upstream: '/accounts/invitations',
    body: { email: 'auditor@backoffice.test', displayName: '감사 운영자' },
    upstreamBody: { invitationId: ID, code: 'c'.repeat(20), expiresAt: NOW },
  },
  'accounts/invitations/[invitationId]/revoke': {
    access: 'session',
    upstream: `/accounts/invitations/${ID}/revoke`,
  },
  'accounts/[accountId]/deactivate': {
    access: 'session',
    upstream: `/accounts/${ID}/deactivate`,
    body: { reason: '퇴직' },
  },
  'accounts/[accountId]/password-reset': {
    access: 'session',
    upstream: `/accounts/${ID}/password-reset`,
    upstreamBody: { resetId: ID, code: 'c'.repeat(43), expiresAt: NOW },
  },
  'access/requests': {
    access: 'session',
    upstream: '/access/requests',
    body: { kind: 'ROLE_GRANT', targetAccountId: ID, targetRole: 'AUDITOR' },
    upstreamBody: ACCESS_REQUEST,
  },
  'access/requests/[requestId]/approve': {
    access: 'session',
    upstream: `/access/requests/${ID}/approve`,
    body: { contentDigest: 'a'.repeat(64) },
    upstreamBody: { ...ACCESS_REQUEST, status: 'APPROVED', decidedByAccountId: ID },
  },
  'access/requests/[requestId]/reject': {
    access: 'session',
    upstream: `/access/requests/${ID}/reject`,
    body: { contentDigest: 'a'.repeat(64), reason: '대상이 맞지 않음' },
    upstreamBody: { ...ACCESS_REQUEST, status: 'REJECTED', decidedByAccountId: ID },
  },
  'access/requests/[requestId]/cancel': {
    access: 'session',
    upstream: `/access/requests/${ID}/cancel`,
    upstreamBody: { ...ACCESS_REQUEST, status: 'CANCELLED' },
  },
  'audit/reviews': {
    access: 'session',
    upstream: '/audit/reviews',
    body: { note: '11월 점검' },
    upstreamBody: { auditEventId: ID },
  },
  'legal/drafts': {
    access: 'session',
    upstream: '/legal/drafts',
    body: { source: 'import', draft: LEGAL_DRAFT_BODY },
    upstreamBody: LEGAL_DRAFT,
  },
  'legal/drafts/[draftId]': {
    access: 'session',
    upstream: `/legal/drafts/${ID}`,
    upstreamMethod: 'PUT',
    body: { revision: 1, draft: LEGAL_DRAFT_BODY },
    upstreamBody: { ...LEGAL_DRAFT, revision: 2 },
  },
  'legal/drafts/[draftId]/discard': {
    access: 'session',
    upstream: `/legal/drafts/${ID}/discard`,
    body: { revision: 2 },
    upstreamBody: { ...LEGAL_DRAFT, status: 'DISCARDED', revision: 3 },
  },
  'legal/drafts/[draftId]/publish-requests': {
    access: 'session',
    upstream: `/legal/drafts/${ID}/publish-requests`,
    body: { revision: 2, reason: '첫 게시' },
    upstreamBody: LEGAL_REQUEST,
  },
  'legal/versions/[versionId]/withdraw-requests': {
    access: 'session',
    upstream: `/legal/versions/${ID}/withdraw-requests`,
    body: { reason: '시행일을 다시 정함' },
    upstreamBody: {
      ...LEGAL_REQUEST,
      kind: 'LEGAL_WITHDRAW',
      targetLegalDraftId: null,
      targetLegalVersionId: ID,
    },
  },
  'legal/requests/[requestId]/approve': {
    access: 'session',
    upstream: `/legal/requests/${ID}/approve`,
    body: { contentDigest: 'b'.repeat(64), reason: '승인 권한 운영자가 한 명뿐임' },
    upstreamBody: {
      request: { ...LEGAL_REQUEST, status: 'APPROVED', decidedByAccountId: ID, selfApproved: true },
      version: LEGAL_VERSION,
    },
  },
  'legal/requests/[requestId]/reject': {
    access: 'session',
    upstream: `/legal/requests/${ID}/reject`,
    body: { contentDigest: 'b'.repeat(64), reason: '시행일이 너무 이름' },
    upstreamBody: {
      request: { ...LEGAL_REQUEST, status: 'REJECTED', decidedByAccountId: ID },
      version: null,
    },
  },
  'legal/requests/[requestId]/cancel': {
    access: 'session',
    upstream: `/legal/requests/${ID}/cancel`,
    upstreamBody: { ...LEGAL_REQUEST, status: 'CANCELLED' },
  },
  'member-feedback/notes/[noteId]/delete': {
    access: 'session',
    upstream: `/member-feedback/notes/${ID}/delete`,
  },
  notices: {
    access: 'session',
    upstream: '/notices',
    body: { ...NOTICE_CONTENT, publishedAt: null },
    upstreamBody: { notice: NOTICE },
  },
  'notices/[noticeId]': {
    access: 'session',
    upstream: `/notices/${ID}`,
    upstreamMethod: 'PUT',
    body: { ...NOTICE_CONTENT, publishedAt: null, revision: 1 },
    upstreamBody: { notice: { ...NOTICE, revision: 2 } },
  },
  'notices/[noticeId]/discard': {
    access: 'session',
    upstream: `/notices/${ID}/discard`,
    body: { revision: 2 },
  },
  'notices/[noticeId]/publish': {
    access: 'session',
    upstream: `/notices/${ID}/publish`,
    body: { revision: 2, publishedAt: null },
    upstreamBody: { notice: { ...NOTICE, status: 'PUBLISHED', revision: 3, publishedAt: NOW } },
  },
  'notices/[noticeId]/cancel-schedule': {
    access: 'session',
    upstream: `/notices/${ID}/cancel-schedule`,
    body: { revision: 3 },
    upstreamBody: { notice: { ...NOTICE, revision: 4, publishedAt: NOW } },
  },
  'notices/[noticeId]/published': {
    access: 'session',
    upstream: `/notices/${ID}/published`,
    upstreamMethod: 'PUT',
    body: { ...NOTICE_CONTENT, revision: 3 },
    upstreamBody: { notice: { ...NOTICE, status: 'PUBLISHED', revision: 4, publishedAt: NOW } },
  },
  'notices/[noticeId]/withdraw': {
    access: 'session',
    upstream: `/notices/${ID}/withdraw`,
    body: { revision: 4 },
    upstreamBody: {
      notice: { ...NOTICE, status: 'WITHDRAWN', revision: 5, publishedAt: NOW, withdrawnAt: NOW },
    },
  },
  'faq/articles': {
    access: 'session',
    upstream: '/faq/articles',
    body: FAQ_CONTENT,
    upstreamBody: { article: FAQ_ARTICLE },
  },
  'faq/articles/[articleId]': {
    access: 'session',
    upstream: `/faq/articles/${ID}`,
    upstreamMethod: 'PUT',
    body: { ...FAQ_CONTENT, expectedUpdatedAt: NOW },
    upstreamBody: { article: FAQ_ARTICLE },
  },
  'faq/articles/[articleId]/published': {
    access: 'session',
    upstream: `/faq/articles/${ID}/published`,
    upstreamMethod: 'PUT',
    body: { ...FAQ_CONTENT, expectedUpdatedAt: NOW },
    upstreamBody: { article: { ...FAQ_ARTICLE, published: true } },
  },
  'faq/articles/[articleId]/publication': {
    access: 'session',
    upstream: `/faq/articles/${ID}/publication`,
    body: { published: true, expectedUpdatedAt: NOW },
    upstreamBody: { article: { ...FAQ_ARTICLE, published: true } },
  },
  'promotion-links': {
    access: 'session',
    upstream: '/promotion-links',
    body: {
      name: posterLink.name,
      channel: posterLink.channel,
      page: posterLink.page,
      tags: posterLink.tags,
    },
    upstreamBody: { link: posterLink },
  },
  'promotion-links/[linkId]/end': {
    access: 'session',
    upstream: `/promotion-links/${ID}/end`,
    upstreamBody: { link: endedLink },
  },
  'support/tickets/[ticketId]/replies': {
    access: 'session',
    upstream: `/support/tickets/${ID}/replies`,
    body: { body: '확인했습니다.', status: 'WAITING_USER', expectedStatusChangedAt: NOW },
    upstreamBody: { ticketId: ID, status: 'WAITING_USER', closedAt: null, statusChangedAt: NOW },
  },
  'support/tickets/[ticketId]/state': {
    access: 'session',
    upstreamMethod: 'GET',
    upstream: `/support/tickets/${ID}/state`,
    upstreamBody: { status: 'WAITING_OPERATOR', statusChangedAt: NOW },
    background: true,
  },
  'support/tickets/[ticketId]/latest': {
    access: 'session',
    upstreamMethod: 'GET',
    upstream: `/support/tickets/${ID}/latest`,
    upstreamBody: ticketAppeal,
    background: true,
  },
  'support/tickets/[ticketId]/read': {
    access: 'session',
    upstreamMethod: 'GET',
    upstream: `/support/tickets/${ID}`,
    upstreamBody: ticketAppeal,
  },
  'support/tickets/[ticketId]/resolve': {
    access: 'session',
    upstream: `/support/tickets/${ID}/resolve`,
    body: { status: 'CLOSED', expectedStatusChangedAt: NOW },
    upstreamBody: { ticketId: ID, status: 'CLOSED', closedAt: NOW, statusChangedAt: NOW },
  },
  'retention/lookups/identities': {
    access: 'session',
    upstream: '/retention/lookups/identities',
    body: { email: 'withdrawn@example.test' },
    upstreamBody: {
      identities: [
        {
          retainedIdentityId: ID,
          deletedAt: NOW,
          disposeAfter: null,
          activeHoldReasons: ['LEGAL_HOLD'],
        },
      ],
    },
  },
  'retention/lookups/vault-objects': {
    access: 'session',
    upstream: '/retention/lookups/vault-objects',
    body: { retainedIdentityId: ID, target: 'CHAT_MESSAGE_BODY', limit: 50 },
    upstreamBody: {
      objects: [
        {
          retainedVaultObjectId: ID,
          target: 'CHAT_MESSAGE_BODY',
          retainedAt: NOW,
          disposeAfter: NOW,
          activeHoldReasons: ['CHAT_THREAD_ARCHIVE'],
        },
      ],
      nextPage: null,
    },
  },
  'retention/requests': {
    access: 'session',
    upstream: '/retention/requests',
    body: RETENTION_DISCLOSURE,
    upstreamBody: { request: RETENTION_REQUEST },
  },
  'retention/requests/[requestId]/approve': {
    access: 'session',
    upstream: `/retention/requests/${ID}/approve`,
    body: { contentDigest: 'c'.repeat(64) },
    upstreamBody: {
      request: { ...RETENTION_REQUEST, status: 'APPROVED', decidedByAccountId: ID, closedAt: NOW },
    },
  },
  'retention/requests/[requestId]/reject': {
    access: 'session',
    upstream: `/retention/requests/${ID}/reject`,
    body: { contentDigest: 'c'.repeat(64), reason: 'WRONG_TARGET' },
    upstreamBody: {
      request: {
        ...RETENTION_REQUEST,
        status: 'REJECTED',
        decidedByAccountId: ID,
        closedAt: NOW,
        decisionReason: 'WRONG_TARGET',
      },
    },
  },
  'retention/requests/[requestId]/cancel': {
    access: 'session',
    upstream: `/retention/requests/${ID}/cancel`,
    upstreamBody: { request: { ...RETENTION_REQUEST, status: 'CANCELLED', closedAt: NOW } },
  },
  'retention/requests/[requestId]/open': {
    access: 'session',
    upstream: `/retention/requests/${ID}/open`,
    upstreamBody: {
      requestId: ID,
      openedAt: NOW,
      openedByAccountId: ID,
      includeExport: false,
      identities: [{ retainedIdentityId: ID, email: 'withdrawn@example.test' }],
      vaultObjects: [],
      unavailable: [],
    },
  },
  'users/lookup': {
    access: 'session',
    upstream: '/users/lookup',
    body: { email: 'member-one@example.test', purpose: 'SUPPORT_HANDLING' },
    upstreamBody: member,
  },
  'users/code-mail-lookup': {
    access: 'session',
    upstream: '/users/code-mail-lookup',
    body: { email: 'member-one@example.test', purpose: 'SUPPORT_HANDLING' },
    upstreamBody: codeMail,
  },
  'users/[userId]/sessions/end': {
    access: 'session',
    upstream: `/users/${ID}/sessions/end`,
    body: { reason: 'MEMBER_REQUEST' },
    upstreamBody: { endedSessionCount: 2 },
  },
  'users/[userId]/academic-grants': {
    access: 'session',
    upstream: `/users/${ID}/academic-grants`,
    body: { kind: 'COLLEGE', reason: 'MEMBER_REQUEST' },
    upstreamBody: { kind: 'COLLEGE' },
  },
  'users/[userId]/nickname/enforce': {
    access: 'session',
    upstream: `/users/${ID}/nickname/enforce`,
    body: {
      expectedNickname: '푸른고래',
      reason: 'REPORT_REVIEW',
      category: 'HATE_OR_DISCRIMINATION',
    },
    upstreamBody: nicknameEnforced,
  },
  'users/[userId]/sanctions': {
    access: 'session',
    upstream: `/users/${ID}/sanctions?purpose=REPORT_REVIEW`,
    upstreamMethod: 'GET',
    query: { purpose: 'REPORT_REVIEW' },
    upstreamBody: memberMeasures,
  },
  'users/[userId]/earlier-accounts': {
    access: 'session',
    upstream: `/users/${ID}/earlier-accounts?purpose=REPORT_REVIEW`,
    upstreamMethod: 'GET',
    query: { purpose: 'REPORT_REVIEW' },
    upstreamBody: earlierAccounts,
  },
  'users/[userId]/restricted-withdrawal': {
    access: 'session',
    upstream: `/users/${ID}/restricted-withdrawal`,
    body: { email: 'member-one@example.test', reason: '메일로 받은 탈퇴 요청' },
    upstreamBody: { requestedAt: NOW, skipped: null },
  },
  'reports/[reportId]/review-start': {
    access: 'session',
    upstream: `/reports/${ID}/review-start`,
    upstreamBody: {
      ...REPORT_RESOLVED,
      status: 'IN_REVIEW',
      closedAt: null,
      resolution: null,
    },
  },
  'reports/[reportId]/decision': {
    access: 'session',
    upstream: `/reports/${ID}/decision`,
    body: { resolution: 'NO_ACTION' },
    upstreamBody: REPORT_RESOLVED,
  },
  appeals: {
    access: 'session',
    upstream: '/appeals',
    body: {
      userId: ID,
      measure: { record: 'SANCTION', id: ID },
      email: 'member-one@example.test',
      subject: '정지에 이의가 있습니다',
      body: '메일에 적은 내용',
    },
    upstreamBody: { ticketId: ID },
  },
  'appeals/[ticketId]/decision': {
    access: 'session',
    upstream: `/appeals/${ID}/decision`,
    body: { decision: 'UPHELD', message: '다시 확인했습니다.', expectedStatusChangedAt: NOW },
    upstreamBody: appealUpheld,
  },
  'appeals/[ticketId]/read': {
    access: 'session',
    upstreamMethod: 'GET',
    upstream: `/appeals/${ID}`,
    upstreamBody: suspensionAppeal,
  },
  sanctions: {
    access: 'session',
    upstream: '/sanctions',
    body: {
      userId: ID,
      basis: '운영자가 확인한 광고 글',
      lastMeasureId: null,
      measure: WARNING_STEP,
    },
    upstreamBody: warned,
  },
  'sanctions/[sanctionId]/revoke': {
    access: 'session',
    upstream: `/sanctions/${ID}/revoke`,
    body: { reason: '잘못 본 글' },
    upstreamBody: warned,
  },
  'sanctions/[sanctionId]/replace': {
    access: 'session',
    upstream: `/sanctions/${ID}/replace`,
    body: { reason: '정도를 낮춤', measure: WARNING_STEP },
    upstreamBody: warned,
  },
  'content-measures/[measureId]/restore': {
    access: 'session',
    upstream: `/content-measures/${ID}/restore`,
    body: { reason: '문제없는 글' },
    upstreamBody: warned,
  },
  'moderation/terms': {
    access: 'session',
    upstream: '/moderation/terms',
    body: {
      term: '예시금칙어',
      category: 'BLOCKED_TEXT',
      matchMode: 'INCLUDES',
      surface: 'ALL',
      reason: 'REVIEW_FINDING',
    },
    upstreamBody: termSaved,
  },
  'moderation/terms/[termId]': {
    access: 'session',
    upstream: `/moderation/terms/${ID}`,
    upstreamMethod: 'PUT',
    body: {
      category: 'BLOCKED_TEXT',
      matchMode: 'INCLUDES',
      surface: 'ALL',
      isActive: false,
      expectedUpdatedAt: NOW,
      reason: 'FALSE_POSITIVE',
    },
    upstreamBody: termSaved,
  },
  'moderation/nickname-reviews/recheck': {
    access: 'session',
    upstream: '/moderation/nickname-reviews/recheck',
    upstreamBody: recheckAnswer,
  },
  'moderation/nickname-reviews/[itemId]/dismiss': {
    access: 'session',
    upstream: `/moderation/nickname-reviews/${ID}/dismiss`,
    body: { expectedNickname: '예시닉네임' },
    upstreamBody: reviewDismissed,
  },
};

const API = 'http://backoffice-api.test:4310';
const SAME_ORIGIN = {
  origin: 'http://localhost:4300',
  'sec-fetch-site': 'same-origin',
  host: 'localhost:4300',
};
const API_DIR = path.dirname(new URL(import.meta.url).pathname);
const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

function routeFiles(dir = API_DIR, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return routeFiles(path.join(dir, entry.name), relative);
    return entry.name === 'route.ts' ? [prefix] : [];
  });
}

function contextFor(route: string): BffRouteContext {
  const params = Object.fromEntries(
    [...route.matchAll(/\[([^\]]+)\]/gu)].map((match) => [match[1]!, ID]),
  );
  return { params: Promise.resolve(params) };
}

function request(route: string, headers: Record<string, string>, body: unknown = {}) {
  const url = `http://localhost:4300/api/${route.replace(/\[[^\]]+\]/gu, ID)}`;
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function upstreamAnswer(body: unknown): Response {
  return body === undefined
    ? new Response(null, { status: 204 })
    : new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
}

type RouteModule = Record<string, unknown> & {
  POST: (request: NextRequest, context: BffRouteContext) => Promise<Response>;
};

// Vite resolves the route modules at build time; the fs listing above checks nothing is missed.
const ROUTE_MODULES = import.meta.glob<RouteModule>('./**/route.ts');

async function load(route: string): Promise<RouteModule> {
  const loader = ROUTE_MODULES[`./${route}/route.ts`];
  if (!loader) throw new Error(`no route module for ${route}`);
  return loader();
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv('BACKOFFICE_API_URL', API);
  vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('BFF route table', () => {
  it('lists every route file', () => {
    expect(routeFiles().sort()).toEqual(Object.keys(EXPECTED_ROUTES).sort());
  });

  describe.each(Object.entries(EXPECTED_ROUTES))('%s', (route, spec) => {
    const { access } = spec;
    it('exports POST only (GET never changes state, README §3)', async () => {
      const routeModule = await load(route);
      expect(HTTP_METHODS.filter((method) => method in routeModule)).toEqual(['POST']);
    });

    it.each([
      [
        'a cross-origin request',
        { origin: 'http://localhost:3000', 'sec-fetch-site': 'same-site', host: 'localhost:4300' },
      ],
      [
        'a request without Fetch Metadata',
        { origin: 'http://localhost:4300', host: 'localhost:4300' },
      ],
      [
        'a rebound host',
        {
          origin: 'http://localhost:4300',
          'sec-fetch-site': 'same-origin',
          host: 'attacker.example:4300',
        },
      ],
    ])('refuses %s with 403 before calling the API', async (_name, headers) => {
      const { POST } = await load(route);
      const response = await POST(request(route, headers), contextFor(route));
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: { code: 'forbidden_origin' } });
      expect(response.headers.get('x-backoffice-session-activity')).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('calls its upstream path once and gives the page its projection', async () => {
      fetchMock.mockResolvedValueOnce(upstreamAnswer(spec.upstreamBody));
      const { POST } = await load(route);
      const response = await POST(
        request(
          route,
          { ...SAME_ORIGIN, cookie: `dormduri_bo_session=session-token` },
          spec.query ?? spec.body,
        ),
        contextFor(route),
      );

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(String(url)).toBe(`${API}${spec.upstream}`);
      expect(init?.method).toBe(spec.upstreamMethod ?? 'POST');
      expect(init?.body === undefined ? undefined : JSON.parse(String(init.body))).toEqual(
        spec.body,
      );
      expect(new Headers(init?.headers).get('authorization')).toBe(
        access === 'session' ? 'Bearer session-token' : null,
      );

      const page = spec.page ?? spec.upstreamBody;
      const text = await response.text();
      expect(response.status).toBe(page === undefined ? 204 : 200);
      expect(text === '' ? undefined : JSON.parse(text)).toEqual(page);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const cookies = response.headers.getSetCookie();
      if (spec.issuesSession) {
        expect(text).not.toContain(TOKEN);
        expect(cookies[0]).toContain(`dormduri_bo_session=${TOKEN};`);
      } else if (route === 'auth/logout') {
        expect(cookies[0]).toMatch(/Max-Age=0/u);
      } else {
        expect(cookies).toEqual([]);
      }
      expect(response.headers.get('x-backoffice-session-activity')).toBe(
        access === 'session' && route !== 'auth/logout' && !spec.background ? '1' : null,
      );
    });

    it('answers 502 when the upstream status does not match the route (200 with a body or 204)', async () => {
      fetchMock.mockResolvedValueOnce(
        upstreamAnswer(spec.upstreamBody === undefined ? { unexpected: true } : undefined),
      );
      const { POST } = await load(route);
      const response = await POST(
        request(
          route,
          { ...SAME_ORIGIN, cookie: `dormduri_bo_session=session-token` },
          spec.query ?? spec.body,
        ),
        contextFor(route),
      );
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: { code: 'upstream_invalid' } });
      expect(response.headers.getSetCookie()).toEqual(
        route === 'auth/logout' ? [expect.stringMatching(/Max-Age=0/u)] : [],
      );
    });

    if (access === 'session') {
      it('needs the session cookie before calling the API', async () => {
        const { POST } = await load(route);
        const response = await POST(
          request(route, {
            origin: 'http://localhost:4300',
            'sec-fetch-site': 'same-origin',
            host: 'localhost:4300',
          }),
          contextFor(route),
        );
        // Logout without a session is already done; every other route asks for one.
        expect(response.status).toBe(route === 'auth/logout' ? 204 : 401);
        expect(fetchMock).not.toHaveBeenCalled();
      });
    }
  });
});
