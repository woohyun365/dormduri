import { describe, expect, it } from 'vitest';
import {
  backofficeAppealDecisionRequestSchema,
  backofficeAppealDecisionResponseSchema,
  backofficeAppealDetailResponseSchema,
  backofficeAppealQueueQuerySchema,
  backofficeAppealQueueResponseSchema,
  backofficeMailedAppealRequestSchema,
} from '@repo/shared/backoffice';

const TIME = '2026-12-25T00:00:00.000Z';
const DUE = '2027-01-01T00:00:00.000Z';

const row = {
  id: 'ticket-1',
  appealCategory: 'SANCTION',
  status: 'OPEN',
  createdAt: TIME,
  lastMessageAt: TIME,
  dueAt: DUE,
};
const measure = {
  record: 'SANCTION',
  id: 'sanction-1',
  kind: 'SUSPENSION',
  state: 'ACTIVE',
  severity: 'MAJOR',
  reason: 'THREAT',
  reportId: 'report-1',
  basis: null,
  startsAt: TIME,
  endsAt: DUE,
  closedAt: null,
  closeReason: null,
  replacementSteps: { MINOR: 'WARNING', MAJOR: 'SUSPENSION', CRITICAL: 'PERMANENT_BAN' },
};

describe('backoffice appeal queue contract', () => {
  const page = { hasNextPage: false, nextCursor: null };
  const parses = (item: object) =>
    backofficeAppealQueueResponseSchema.safeParse({ items: [item], pageInfo: page }).success;

  it('pages by the cursor of the API and takes no other filter', () => {
    expect(backofficeAppealQueueQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(backofficeAppealQueueQuerySchema.parse({ cursor: 'next', limit: '20' })).toEqual({
      cursor: 'next',
      limit: 20,
    });
    expect(backofficeAppealQueueQuerySchema.safeParse({ status: 'CLOSED' }).success).toBe(false);
  });

  it('a row carries the kind, the state and the deadline, and no text or member', () => {
    expect(parses(row)).toBe(true);
    for (const extra of [
      { subject: '제목' },
      { body: '본문' },
      { requesterUserId: 'user-1' },
      { relatedEntityId: 'sanction.sanction-1' },
    ]) {
      expect([extra, parses({ ...row, ...extra })]).toEqual([extra, false]);
    }
  });
});

describe('backoffice appeal detail contract', () => {
  const detail = {
    appeal: {
      ...row,
      subject: '정지에 이의가 있어요',
      requesterUserId: 'user-1',
      closedAt: null,
      statusChangedAt: TIME,
      decision: null,
    },
    messages: [
      {
        id: 'message-1',
        senderType: 'USER',
        operatorDisplayName: null,
        body: '이의 본문',
        createdAt: TIME,
      },
    ],
    reportId: null,
    measure,
    withdrawn: false,
    participation: null,
  };

  it('carries the thread, the measure and the decision', () => {
    expect(backofficeAppealDetailResponseSchema.parse(detail)).toEqual(detail);
    const decided = {
      ...detail,
      appeal: {
        ...detail.appeal,
        status: 'CLOSED',
        closedAt: TIME,
        decision: { outcome: 'UPHELD', decidedAt: TIME },
      },
    };
    expect(backofficeAppealDetailResponseSchema.parse(decided)).toEqual(decided);
  });

  it('refuses a member contact and an outcome it does not know', () => {
    for (const appeal of [
      { ...detail.appeal, email: 'member@school.test' },
      { ...detail.appeal, decision: { outcome: 'DISMISSED', decidedAt: TIME } },
    ]) {
      expect(backofficeAppealDetailResponseSchema.safeParse({ ...detail, appeal }).success).toBe(
        false,
      );
    }
  });
});

describe('backoffice appeal decision contract', () => {
  const said = { message: '검토 결과를 알려 드려요.', expectedStatusChangedAt: TIME };
  const warning = {
    kind: 'WARNING',
    severity: 'MINOR',
    reason: 'THREAT',
    stepOverrideReason: null,
  };

  it.each([
    ['the measure stands', { decision: 'UPHELD', ...said }],
    ['the measure is taken back', { decision: 'REVOKED', reason: '근거 부족', ...said }],
    [
      'another measure takes its place',
      { decision: 'CHANGED', reason: '단계 조정', measure: warning, ...said },
    ],
    ['the measure was closed before', { decision: 'ALREADY_CLOSED', ...said }],
  ])('takes a decision: %s', (_, request) => {
    expect(backofficeAppealDecisionRequestSchema.parse(request)).toEqual(request);
  });

  it.each([
    ['no answer for the member', { decision: 'UPHELD', expectedStatusChangedAt: TIME }],
    ['a blank answer', { decision: 'UPHELD', ...said, message: ' ' }],
    ['no state the operator read', { decision: 'UPHELD', message: '결과' }],
    ['a revocation without a reason', { decision: 'REVOKED', ...said }],
    ['a change without a measure', { decision: 'CHANGED', reason: '단계 조정', ...said }],
    ['a measure on an upheld one', { decision: 'UPHELD', measure: warning, ...said }],
    ['an unknown decision', { decision: 'DISMISSED', ...said }],
  ])('refuses %s', (_, request) => {
    expect(backofficeAppealDecisionRequestSchema.safeParse(request).success).toBe(false);
  });

  it('answers with the closed appeal and the measure after it', () => {
    const response = {
      ticketId: 'ticket-1',
      status: 'CLOSED',
      closedAt: TIME,
      statusChangedAt: TIME,
      decision: { outcome: 'REVOKED', decidedAt: TIME },
      measure: { ...measure, state: 'REVOKED', closedAt: TIME, replacementSteps: null },
      nicknameRestore: null,
    };
    expect(backofficeAppealDecisionResponseSchema.parse(response)).toEqual(response);
    expect(
      backofficeAppealDecisionResponseSchema.safeParse({ ...response, status: 'RESOLVED' }).success,
    ).toBe(false);
    const restored = { ...response, nicknameRestore: 'KEPT_ORIGINAL_TAKEN' };
    expect(backofficeAppealDecisionResponseSchema.parse(restored)).toEqual(restored);
  });
});

describe('backoffice mailed appeal contract', () => {
  const request = {
    userId: 'user-1',
    measure: { record: 'SANCTION', id: 'sanction-1' },
    email: 'member@school.test',
    subject: '정지에 이의가 있습니다',
    body: '메일에 적은 내용',
  };
  const accepts = (values: object) =>
    backofficeMailedAppealRequestSchema.safeParse({ ...request, ...values }).success;

  it('names one measure of one member and takes text as long as a member can send', () => {
    expect(backofficeMailedAppealRequestSchema.parse(request)).toEqual(request);
    expect(accepts({ measure: { record: 'CONTENT_MEASURE', id: 'measure-1' } })).toBe(true);
    expect(accepts({ subject: '가'.repeat(120), body: '가'.repeat(4_000) })).toBe(true);
  });

  it.each([
    ['a blank subject', { subject: ' ' }],
    ['a long subject', { subject: '가'.repeat(121) }],
    ['a blank text', { body: ' ' }],
    ['a long text', { body: '가'.repeat(4_001) }],
    ['no address', { email: ' ' }],
    ['another record', { measure: { record: 'REPORT', id: 'report-1' } }],
    ['a field it does not know', { emailReplyConsent: true }],
  ])('refuses %s', (_, values) => {
    expect(accepts(values)).toBe(false);
  });
});
