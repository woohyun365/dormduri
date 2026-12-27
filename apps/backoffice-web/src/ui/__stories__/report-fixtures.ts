import type {
  BackofficeEarlierAccountsResponse,
  BackofficeReportDetailResponse,
  BackofficeReportQueueResponse,
  BackofficeUserSanctionsResponse,
  MeasureCommandResponse,
  MemberMeasure,
  NicknameRestoreOutcome,
  SessionInfoResponse,
} from '@repo/shared/backoffice';
import type { ActiveSession } from '../../server/session';
import { activeCaseOperator, MEMBER_ID } from './user-fixtures';

// Report and measure story fixtures (design guide ⑨): made-up members, texts and ids only (public repository).

/** The case handling role with the report and measure permissions its screens ask for. */
export const activeReportOperator: ActiveSession = {
  ...activeCaseOperator,
  session: {
    ...activeCaseOperator.session,
    permissions: [
      ...activeCaseOperator.session.permissions,
      'admin:report:read',
      'admin:report:decide',
      'admin:sanction:decide',
    ],
  } satisfies SessionInfoResponse,
};

const id = (head: string, tail: string) => `${head}-0000-4000-8000-00000000${tail}`;
export const RENDERED_AT = '2026-12-23T03:00:00.000Z';
export const REPORT_ID = id('5b70e1a2', 'f001');
const REPORTER_ID = id('2f9d4c10', 'f101');

type QueueReport = BackofficeReportQueueResponse['items'][number];
const row = (
  head: string,
  fields: Omit<QueueReport, 'id' | 'reviewStartedAt' | 'closedAt' | 'resolution'> &
    Partial<QueueReport>,
): QueueReport => ({
  id: id(head, 'f001'),
  reviewStartedAt: null,
  closedAt: null,
  resolution: null,
  ...fields,
});

export const openReports: readonly QueueReport[] = [
  row('5b70e1a2', {
    targetType: 'CHAT_MESSAGE',
    reason: 'THREAT',
    riskTier: 'HIGH',
    receivedAt: '2026-12-22T20:10:00.000Z',
    status: 'SUBMITTED',
  }),
  row('91c2d7f4', {
    targetType: 'CHAT_THREAD',
    reason: 'SEXUAL_HARASSMENT',
    riskTier: 'HIGH',
    receivedAt: '2026-12-22T23:40:00.000Z',
    status: 'IN_REVIEW',
    reviewStartedAt: '2026-12-23T01:00:00.000Z',
  }),
  row('0ad46b83', {
    targetType: 'PROFILE',
    reason: 'HATE_OR_DISCRIMINATION',
    riskTier: 'MEDIUM',
    receivedAt: '2026-12-21T04:15:00.000Z',
    status: 'SUBMITTED',
  }),
  row('c81f0e5d', {
    targetType: 'MATCH_REQUEST',
    reason: 'SPAM_OR_AD',
    riskTier: 'LOW',
    receivedAt: '2026-12-20T11:30:00.000Z',
    status: 'SUBMITTED',
  }),
];

export const handledReports: readonly QueueReport[] = [
  row('7e2b9a06', {
    targetType: 'PROFILE',
    reason: 'FALSE_PROFILE',
    riskTier: 'LOW',
    receivedAt: '2026-12-18T02:00:00.000Z',
    status: 'RESOLVED',
    reviewStartedAt: '2026-12-18T05:00:00.000Z',
    closedAt: '2026-12-18T05:20:00.000Z',
    resolution: 'ACTION_TAKEN',
  }),
  row('d45c1f38', {
    targetType: 'CHAT_THREAD',
    reason: 'OTHER',
    riskTier: 'LOW',
    receivedAt: '2026-12-17T09:00:00.000Z',
    status: 'RESOLVED',
    reviewStartedAt: '2026-12-17T10:00:00.000Z',
    closedAt: '2026-12-17T10:12:00.000Z',
    resolution: 'NO_ACTION',
  }),
];

type Text = BackofficeReportDetailResponse['reportedTexts'][number];
const line = (author: Text['author'], text: string, sentAt: string, reported = false): Text => ({
  kind: 'CHAT_MESSAGE',
  author,
  state: 'SHOWN',
  text,
  sentAt,
  reported,
});

export const messageReport: BackofficeReportDetailResponse = {
  report: {
    ...openReports[0]!,
    id: REPORT_ID,
    reporterUserId: REPORTER_ID,
    detail: '방을 같이 쓰지 않겠다고 했더니 겁을 주는 말을 했어요.',
    targetDisplayName: null,
    season: { id: 'season-2027-spring', name: '2027년 1학기' },
  },
  reportedTexts: [
    line('REPORTED_MEMBER', '내일까지 답 주세요.', '2026-12-22T19:58:00.000Z'),
    line('REPORTER', '죄송하지만 다른 분과 하기로 했어요.', '2026-12-22T20:01:00.000Z'),
    line(
      'REPORTED_MEMBER',
      '(지어낸 예시) 학교에서 마주치면 가만두지 않겠다는 말',
      '2026-12-22T20:03:00.000Z',
      true,
    ),
    line('REPORTER', '그만 연락해 주세요.', '2026-12-22T20:05:00.000Z'),
  ],
  reportedMember: {
    userId: MEMBER_ID,
    withdrawn: false,
    sanctions: [
      {
        id: id('e1000001', 'f201'),
        kind: 'WARNING',
        severity: 'MINOR',
        reason: 'SPAM_OR_AD',
        startsAt: '2026-10-11T02:00:00.000Z',
        endsAt: null,
        revokedAt: null,
        replaced: false,
      },
    ],
    contentMeasures: [],
    suggestedSteps: {
      MINOR: 'CONTENT_RESTRICTION',
      MAJOR: 'CONTENT_RESTRICTION',
      CRITICAL: 'SUSPENSION',
    },
  },
  available: { hideReportedText: false, contentRestriction: true },
};

/** Measures of the member's earlier accounts count in the suggested step. */
export const earlierMeasuresReport: BackofficeReportDetailResponse = {
  ...messageReport,
  reportedMember: {
    ...messageReport.reportedMember!,
    suggestedSteps: { MINOR: 'SUSPENSION', MAJOR: 'SUSPENSION', CRITICAL: 'PERMANENT_BAN' },
    earlierMeasureCount: 2,
  },
};

/** The operator put a warning in the place of a suspension. */
export const replacedMeasureReport: BackofficeReportDetailResponse = {
  ...messageReport,
  reportedMember: {
    ...messageReport.reportedMember!,
    sanctions: [
      ...messageReport.reportedMember!.sanctions,
      {
        id: id('e1000004', 'f201'),
        kind: 'SUSPENSION',
        severity: 'MINOR',
        reason: 'SPAM_OR_AD',
        startsAt: '2026-10-11T01:00:00.000Z',
        endsAt: '2026-10-18T01:00:00.000Z',
        revokedAt: '2026-10-11T02:00:00.000Z',
        replaced: true,
      },
    ],
  },
};

export const profileReport: BackofficeReportDetailResponse = {
  ...messageReport,
  report: {
    ...messageReport.report,
    ...openReports[2]!,
    reviewStartedAt: '2026-12-23T01:00:00.000Z',
    status: 'IN_REVIEW',
    detail: null,
    targetDisplayName: '푸른고래',
  },
  reportedTexts: [
    {
      kind: 'SEASON_PROFILE_INTRO',
      author: 'REPORTED_MEMBER',
      state: 'SHOWN',
      text: '(지어낸 예시) 특정 집단은 연락하지 말라는 소개 글',
      sentAt: null,
      reported: true,
    },
  ],
  reportedMember: {
    ...messageReport.reportedMember!,
    sanctions: [],
    suggestedSteps: { MINOR: 'WARNING', MAJOR: 'CONTENT_RESTRICTION', CRITICAL: 'SUSPENSION' },
  },
  available: { hideReportedText: true, contentRestriction: true },
};

/** The reported member withdrew: the texts moved to the restricted store. */
export const withdrawnReport: BackofficeReportDetailResponse = {
  ...profileReport,
  reportedTexts: [{ ...profileReport.reportedTexts[0]!, state: 'RETAINED', text: null }],
  reportedMember: { ...profileReport.reportedMember!, withdrawn: true },
  available: { hideReportedText: false, contentRestriction: false },
};

export const resolvedReport: BackofficeReportDetailResponse = {
  ...profileReport,
  report: {
    ...profileReport.report,
    status: 'RESOLVED',
    closedAt: '2026-12-23T01:20:00.000Z',
    resolution: 'ACTION_TAKEN',
  },
  reportedTexts: [{ ...profileReport.reportedTexts[0]!, state: 'HIDDEN' }],
};

type SanctionRow = Extract<MemberMeasure, { record: 'SANCTION' }>;
const sanction = (head: string, fields: Partial<SanctionRow>): SanctionRow => ({
  record: 'SANCTION',
  id: id(head, 'f201'),
  kind: 'WARNING',
  state: 'ENDED',
  severity: 'MINOR',
  reason: 'SPAM_OR_AD',
  reportId: null,
  basis: null,
  startsAt: '2026-10-11T02:00:00.000Z',
  endsAt: null,
  closedAt: null,
  closeReason: null,
  replacementSteps: null,
  ...fields,
});
const FIRST_STEPS = {
  MINOR: 'WARNING',
  MAJOR: 'CONTENT_RESTRICTION',
  CRITICAL: 'SUSPENSION',
} as const;
const AFTER_WARNING = { ...FIRST_STEPS, MINOR: 'CONTENT_RESTRICTION' } as const;

const warning = sanction('e1000001', {
  state: 'ACTIVE',
  reportId: id('7e2b9a06', 'f001'),
  replacementSteps: FIRST_STEPS,
});
const revoked = sanction('e1000002', {
  kind: 'SUSPENSION',
  state: 'REVOKED',
  reason: 'FALSE_PROFILE',
  reportId: id('3c9e0b71', 'f001'),
  startsAt: '2026-11-02T05:00:00.000Z',
  endsAt: '2026-11-09T05:00:00.000Z',
  closedAt: '2026-11-03T01:30:00.000Z',
  closeReason: '이의 신청을 확인해 보니 건물 정보가 맞았음',
});
export const openEnded = sanction('e1000003', {
  kind: 'SUSPENSION',
  state: 'ACTIVE',
  severity: 'CRITICAL',
  reason: 'THREAT',
  reportId: REPORT_ID,
  startsAt: '2026-12-22T21:00:00.000Z',
  replacementSteps: AFTER_WARNING,
});
const hidden: MemberMeasure = {
  record: 'CONTENT_MEASURE',
  id: id('e2000001', 'f202'),
  targetType: 'SEASON_PROFILE_INTRO',
  state: 'HIDDEN',
  reason: 'HATE_OR_DISCRIMINATION',
  reportId: id('0ad46b83', 'f001'),
  startsAt: '2026-12-12T06:00:00.000Z',
  closedAt: null,
  closeReason: null,
};

const renamed: Extract<MemberMeasure, { record: 'CONTENT_MEASURE' }> = {
  ...hidden,
  id: id('e2000002', 'f202'),
  targetType: 'NICKNAME',
  reportId: null,
  startsAt: '2026-12-20T04:00:00.000Z',
};

export const memberMeasures: BackofficeUserSanctionsResponse = {
  withdrawn: false,
  measures: [hidden, revoked, warning],
  suggestedSteps: {
    MINOR: 'CONTENT_RESTRICTION',
    MAJOR: 'CONTENT_RESTRICTION',
    CRITICAL: 'SUSPENSION',
  },
  participation: { participantId: 'participant-story', seasonName: '2027년 1학기' },
  withdrawal: null,
  appealed: [{ measureId: revoked.id, ticketId: id('d4a7c102', 'f301') }],
};
/** A nickname that can still be put back and one that is final. */
export const nicknameMeasures: BackofficeUserSanctionsResponse = {
  ...memberMeasures,
  measures: [
    renamed,
    {
      ...renamed,
      id: id('e2000003', 'f202'),
      state: 'DELETED',
      startsAt: '2026-10-20T04:00:00.000Z',
      closedAt: '2026-11-19T04:00:00.000Z',
    },
    warning,
  ],
};
export const RENAMED_ID = renamed.id;
export const nicknameRestored = (
  nicknameRestore: NicknameRestoreOutcome | null,
): MeasureCommandResponse => ({
  measures: [
    {
      ...renamed,
      state: 'RESTORED',
      closedAt: '2026-12-23T03:00:00.000Z',
      closeReason: '이의 신청을 확인해 보니 다른 뜻으로 쓴 말이었음',
    },
  ],
  suggestedSteps: AFTER_WARNING,
  account: { status: 'ACTIVE', suspendedUntil: null },
  nicknameRestore,
});
export const noMeasures: BackofficeUserSanctionsResponse = {
  ...memberMeasures,
  measures: [],
  suggestedSteps: { MINOR: 'WARNING', MAJOR: 'CONTENT_RESTRICTION', CRITICAL: 'SUSPENSION' },
  participation: null,
  appealed: [],
};
export const openEndedMeasures: BackofficeUserSanctionsResponse = {
  ...memberMeasures,
  measures: [openEnded, ...memberMeasures.measures],
  suggestedSteps: { ...AFTER_WARNING, CRITICAL: 'PERMANENT_BAN' },
};
export const skippedWithdrawal: BackofficeUserSanctionsResponse = {
  ...openEndedMeasures,
  withdrawal: {
    requestedAt: '2026-12-23T01:00:00.000Z',
    skipped: {
      at: '2026-12-23T01:15:00.000Z',
      reason: 'SEASON_STAGE',
      seasonEndsAt: '2027-02-28T15:00:00.000Z',
    },
  },
};
/** The season was left, then the suspension ended before the withdrawal. */
export const stoppedWithdrawal: BackofficeUserSanctionsResponse = {
  ...memberMeasures,
  participation: null,
  withdrawal: {
    requestedAt: '2026-12-23T01:00:00.000Z',
    skipped: {
      at: '2026-12-23T01:15:00.000Z',
      reason: 'RESTRICTION_ENDED',
      seasonEndsAt: '2027-02-28T15:00:00.000Z',
    },
  },
};
export const withdrawnMeasures: BackofficeUserSanctionsResponse = {
  withdrawn: true,
  measures: openEndedMeasures.measures.map((measure) => ({
    ...measure,
    ...(measure.record === 'SANCTION'
      ? { severity: null, basis: null, replacementSteps: null }
      : {}),
    reason: null,
    reportId: null,
    closeReason: null,
  })) as MemberMeasure[],
  suggestedSteps: null,
  participation: null,
  withdrawal: null,
  appealed: [],
};

export const suspensionRevoked: MeasureCommandResponse = {
  measures: [
    {
      ...openEnded,
      state: 'REVOKED',
      closedAt: '2026-12-23T03:00:00.000Z',
      closeReason: '다른 회원의 글을 잘못 본 것으로 확인함',
      replacementSteps: null,
    },
  ],
  suggestedSteps: AFTER_WARNING,
  account: { status: 'ACTIVE', suspendedUntil: null },
  nicknameRestore: null,
};
export const suspensionReplaced: MeasureCommandResponse = {
  measures: [
    sanction('e1000009', {
      kind: 'SUSPENSION',
      state: 'ACTIVE',
      severity: 'MAJOR',
      reason: 'THREAT',
      reportId: openEnded.reportId,
      startsAt: openEnded.startsAt,
      endsAt: '2027-01-21T21:00:00.000Z',
      replacementSteps: AFTER_WARNING,
    }),
    {
      ...openEnded,
      state: 'REPLACED',
      closedAt: '2026-12-23T03:00:00.000Z',
      closeReason: '대화 전체를 보고 정도를 낮춤',
      replacementSteps: null,
    },
  ],
  suggestedSteps: { ...AFTER_WARNING, MAJOR: 'SUSPENSION', CRITICAL: 'PERMANENT_BAN' },
  account: { status: 'SUSPENDED', suspendedUntil: '2027-01-21T21:00:00.000Z' },
  nicknameRestore: null,
};
export const warned: MeasureCommandResponse = {
  measures: [
    sanction('e1000008', {
      state: 'ACTIVE',
      basis: '문의 답변 중 같은 광고 글을 여러 번 보낸 것을 확인함',
      startsAt: RENDERED_AT,
      replacementSteps: FIRST_STEPS,
    }),
  ],
  suggestedSteps: AFTER_WARNING,
  account: { status: 'ACTIVE', suspendedUntil: null },
  nicknameRestore: null,
};

export const noEarlierAccounts: BackofficeEarlierAccountsResponse = { accounts: [] };
export const earlierAccount: BackofficeEarlierAccountsResponse = {
  accounts: [
    {
      userId: id('a71c04d2', 'd011'),
      withdrawnAt: '2026-08-20T04:12:30.000Z',
      measures: [
        {
          record: 'SANCTION',
          kind: 'SUSPENSION',
          state: 'ENDED',
          startsAt: '2026-08-03T05:20:00.000Z',
          endsAt: '2026-08-10T05:20:00.000Z',
        },
        {
          record: 'CONTENT_MEASURE',
          targetType: 'SEASON_PROFILE_INTRO',
          state: 'DELETED',
          startsAt: '2026-08-03T05:20:00.000Z',
          closedAt: '2026-08-20T04:12:30.000Z',
        },
      ],
    },
  ],
};
export const earlierAccounts: BackofficeEarlierAccountsResponse = {
  accounts: [
    ...earlierAccount.accounts,
    {
      userId: id('5e80b3f6', 'd012'),
      withdrawnAt: '2026-05-12T11:40:05.000Z',
      measures: [
        {
          record: 'SANCTION',
          kind: 'WARNING',
          state: 'ACTIVE',
          startsAt: '2026-04-28T01:05:00.000Z',
          endsAt: null,
        },
      ],
    },
  ],
};
