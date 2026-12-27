import { describe, expect, it } from 'vitest';
import {
  backofficeReportCommandResponseSchema,
  backofficeReportDecisionRequestSchema,
  backofficeReportDetailResponseSchema,
  backofficeReportQueueQuerySchema,
  backofficeReportQueueResponseSchema,
} from '@repo/shared/backoffice';

const TIME = '2026-12-24T03:00:00.000Z';

const row = {
  id: 'report-1',
  targetType: 'PROFILE',
  reason: 'FALSE_PROFILE',
  riskTier: 'HIGH',
  receivedAt: TIME,
  status: 'SUBMITTED',
  reviewStartedAt: null,
  closedAt: null,
  resolution: null,
};

const reportedText = {
  kind: 'SEASON_PROFILE_INTRO',
  author: 'REPORTED_MEMBER',
  state: 'SHOWN',
  text: '소개',
  sentAt: null,
  reported: true,
};

const detail = {
  report: {
    ...row,
    reporterUserId: 'reporter',
    detail: '프로필이 사실과 달라요.',
    targetDisplayName: '지우',
    season: { id: 'season-1', name: '2026년 2학기' },
  },
  reportedTexts: [reportedText],
  reportedMember: {
    userId: 'reported',
    withdrawn: false,
    sanctions: [],
    contentMeasures: [],
    suggestedSteps: { MINOR: 'WARNING', MAJOR: 'CONTENT_RESTRICTION', CRITICAL: 'SUSPENSION' },
  },
  available: { hideReportedText: true, contentRestriction: true },
};

const accepts = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('backoffice report queue contract', () => {
  it('reads the open reports by default and filters by state and risk', () => {
    expect(backofficeReportQueueQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(
      backofficeReportQueueQuerySchema.parse({ status: 'RESOLVED', riskTier: 'HIGH', limit: '20' }),
    ).toEqual({ status: 'RESOLVED', riskTier: 'HIGH', limit: 20 });
    for (const query of [{ status: 'RECEIVED' }, { limit: '101' }, { reporterUserId: 'user-1' }]) {
      expect(accepts(backofficeReportQueueQuerySchema, query)).toBe(false);
    }
  });

  it('refuses a row that names a member or holds what they wrote (OA-R12)', () => {
    const page = (item: unknown) => ({
      items: [item],
      pageInfo: { hasNextPage: false, nextCursor: null },
    });

    expect(accepts(backofficeReportQueueResponseSchema, page(row))).toBe(true);
    for (const extra of [
      { reporterUserId: 'reporter' },
      { targetUserId: 'reported' },
      { targetDisplayName: '지우' },
      { detail: '글' },
    ]) {
      expect(accepts(backofficeReportQueueResponseSchema, page({ ...row, ...extra }))).toBe(false);
    }
  });
});

describe('backoffice report detail contract', () => {
  it('reads a report whose member or season is gone', () => {
    expect(backofficeReportDetailResponseSchema.parse(detail)).toEqual(detail);
    expect(
      accepts(backofficeReportDetailResponseSchema, {
        ...detail,
        report: { ...detail.report, detail: null, targetDisplayName: null, season: null },
        reportedTexts: [],
        reportedMember: null,
      }),
    ).toBe(true);
  });

  it.each([
    ['SHOWN', '글', true],
    ['HIDDEN', '글', true],
    ['RETAINED', null, true],
    ['DELETED', null, true],
    ['EMPTY', null, true],
    ['SHOWN', null, false],
    ['HIDDEN', null, false],
    ['RETAINED', '글', false],
    ['DELETED', '글', false],
    ['EMPTY', '글', false],
  ])('a %s text with the original %s: %s', (state, text, expected) => {
    expect(
      accepts(backofficeReportDetailResponseSchema, {
        ...detail,
        reportedTexts: [{ ...reportedText, state, text }],
      }),
    ).toBe(expected);
  });

  it('says how many measures of earlier accounts the suggested steps count, only when there are any', () => {
    const withCount = (earlierMeasureCount: unknown) => ({
      ...detail,
      reportedMember: { ...detail.reportedMember, earlierMeasureCount },
    });

    expect(backofficeReportDetailResponseSchema.parse(withCount(2))).toEqual(withCount(2));
    for (const count of [0, -1, 1.5, null]) {
      expect(accepts(backofficeReportDetailResponseSchema, withCount(count))).toBe(false);
    }
  });

  it('refuses the name and the address of a member and an attachment count', () => {
    for (const changed of [
      { ...detail, report: { ...detail.report, reporterEmail: 'member@example.test' } },
      { ...detail, report: { ...detail.report, attachmentCount: 0 } },
      { ...detail, reportedMember: { ...detail.reportedMember, nickname: '지우' } },
      { ...detail, reportedTexts: [{ ...reportedText, senderParticipantId: 'participant-1' }] },
    ]) {
      expect(accepts(backofficeReportDetailResponseSchema, changed)).toBe(false);
    }
  });
});

describe('backoffice report decision contract', () => {
  const action = {
    resolution: 'ACTION_TAKEN',
    reason: 'FALSE_PROFILE',
    sanction: null,
    hideReportedText: false,
  };
  const step = { severity: 'MINOR', stepOverrideReason: null };

  it.each([
    ['closes without a measure', { resolution: 'NO_ACTION' }],
    ['dismisses', { resolution: 'DISMISSED' }],
    ['hides the text alone', { ...action, hideReportedText: true }],
    ['sends feedback on a profile mismatch', { ...action, sanction: { kind: 'FEEDBACK' } }],
    ['warns', { ...action, sanction: { kind: 'WARNING', ...step } }],
    [
      'restricts a participation',
      {
        ...action,
        sanction: { kind: 'CONTENT_RESTRICTION', participationHold: 'DEACTIVATE', ...step },
      },
    ],
    [
      'suspends and hides the text',
      { ...action, hideReportedText: true, sanction: { kind: 'SUSPENSION', ...step } },
    ],
  ])('%s', (_name, decision) => {
    expect(accepts(backofficeReportDecisionRequestSchema, decision)).toBe(true);
  });

  it.each([
    ['an action that names no measure', action],
    [
      'a closed report with a sanction',
      { resolution: 'NO_ACTION', sanction: { kind: 'WARNING', ...step } },
    ],
    [
      'feedback for another reason',
      { ...action, reason: 'THREAT', sanction: { kind: 'FEEDBACK' } },
    ],
    ['feedback with a severity', { ...action, sanction: { kind: 'FEEDBACK', ...step } }],
    [
      'a restriction without its hold',
      { ...action, sanction: { kind: 'CONTENT_RESTRICTION', ...step } },
    ],
    [
      'a suspension with a hold',
      { ...action, sanction: { kind: 'SUSPENSION', participationHold: 'HIDE', ...step } },
    ],
    [
      'an end the operator picked',
      { ...action, sanction: { kind: 'SUSPENSION', endsAt: TIME, ...step } },
    ],
    [
      'a blank reason for another step',
      { ...action, sanction: { kind: 'WARNING', severity: 'MINOR', stepOverrideReason: ' ' } },
    ],
  ])('refuses %s', (_name, decision) => {
    expect(accepts(backofficeReportDecisionRequestSchema, decision)).toBe(false);
  });

  it('answers a command with the new state alone', () => {
    const { status, reviewStartedAt, closedAt, resolution } = row;
    const answer = { reportId: 'report-1', status, reviewStartedAt, closedAt, resolution };

    expect(accepts(backofficeReportCommandResponseSchema, answer)).toBe(true);
    expect(
      accepts(backofficeReportCommandResponseSchema, { ...answer, reportedMember: null }),
    ).toBe(false);
  });
});
