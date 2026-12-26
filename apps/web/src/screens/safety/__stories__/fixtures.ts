import type { Restriction } from '../model/restriction';
import type {
  BlockRow,
  EndedRecord,
  MeasureDetail,
  MeasureRow,
  ReportDetail,
  ReportRow,
  SafetyRecords,
  SeasonRecords,
} from '../model/safetyRows';

// Story fixtures of the safety pages (Owner OUX-Q25~Q27): what is still going on (one measure in force, a
// report received and one under review), the ended records of three seasons (the season now with a resolved report
// and an ended warning, the season before with two records, a report about an inquiry outside any season), one page
// of each record, and three blocks (one with a long reason, one member who can no longer be seen and without a
// reason).
export const openReports: ReportRow[] = [
  {
    id: 'r5',
    targetType: 'CHAT_MESSAGE',
    targetLabel: '푸른고래님',
    reason: 'SPAM_OR_AD',
    receivedAt: '12월 13일',
    stage: 'RECEIVED',
  },
  {
    id: 'r4',
    targetType: 'PROFILE',
    targetLabel: '새벽버스님',
    reason: 'FALSE_PROFILE',
    receivedAt: '12월 9일',
    stage: 'IN_REVIEW',
  },
];

export const activeMeasures: MeasureRow[] = [
  {
    id: 'e3',
    action: 'CONTENT_RESTRICTION',
    reason: 'SPAM_OR_AD',
    scopeLabel: '2027학년도 1학기 시즌 매칭',
    start: '12월 10일',
    end: '12월 24일',
    active: true,
    closure: null,
  },
];

const resolvedReport: ReportRow = {
  id: 'r3',
  targetType: 'MATCH_REQUEST',
  targetLabel: '조용한창가님',
  reason: 'HATE_OR_DISCRIMINATION',
  receivedAt: '11월 28일',
  stage: 'RESOLVED',
};

const endedWarning: MeasureRow = {
  id: 'e2',
  action: 'WARNING',
  reason: 'POLICY_VIOLATION',
  scopeLabel: '대화',
  start: '11월 2일',
  end: null,
  active: false,
  closure: null,
};

export const currentEnded: EndedRecord[] = [
  { kind: 'report', row: resolvedReport },
  { kind: 'measure', row: endedWarning },
];

export const pastEnded: EndedRecord[] = [
  {
    kind: 'report',
    row: {
      id: 'r2',
      targetType: 'PROFILE',
      targetLabel: '탈퇴한 사용자',
      reason: 'PERSONAL_INFO_EXPOSURE',
      receivedAt: '7월 2일',
      stage: 'RESOLVED',
    },
  },
  {
    kind: 'measure',
    row: {
      id: 'e1',
      action: 'SUSPENSION',
      reason: 'THREAT',
      scopeLabel: '2026학년도 2학기 시즌 대화',
      start: '6월 20일',
      end: '6월 27일',
      active: false,
      closure: null,
    },
  },
];

export const noSeasonEnded: EndedRecord[] = [
  {
    kind: 'report',
    row: {
      id: 'r1',
      targetType: 'SUPPORT_TICKET',
      targetLabel: '문의 대상',
      reason: 'OTHER',
      receivedAt: '2025년 3월 4일',
      stage: 'RESOLVED',
    },
  },
];

export const currentSeason: SeasonRecords = {
  key: 's-2027-1',
  label: '2027학년도 1학기 시즌',
  startsOpen: true,
  reportCount: 1,
  measureCount: 1,
  records: { status: 'ready', value: { rows: currentEnded, hasMore: false, more: 'idle' } },
};

export const pastSeason: SeasonRecords = {
  key: 's-2026-2',
  label: '2026학년도 2학기 시즌',
  startsOpen: false,
  reportCount: 1,
  measureCount: 1,
  records: null,
};

export const noSeason: SeasonRecords = {
  key: 'none',
  label: null,
  startsOpen: false,
  reportCount: 1,
  measureCount: 0,
  records: null,
};

export const records: SafetyRecords = {
  activeMeasures,
  openReports,
  seasons: [currentSeason, pastSeason, noSeason],
};

// A season of many ended reports: its first twenty, then four more.
const manyReports = (from: number, count: number): EndedRecord[] =>
  Array.from({ length: count }, (_, index) => {
    const day = 30 - from - index;
    return {
      kind: 'report',
      row: {
        id: `rm${from + index}`,
        targetType: 'MATCH_REQUEST',
        targetLabel: `회원${day}님`,
        reason: index % 3 === 0 ? 'SPAM_OR_AD' : 'OTHER',
        receivedAt: `11월 ${day}일`,
        stage: 'RESOLVED',
      },
    } satisfies EndedRecord;
  });

export const manyFirst = manyReports(0, 20);
export const manyNext = manyReports(20, 4);

export const reportReceived: ReportDetail = {
  ...openReports[0]!,
  seasonLabel: '2027학년도 1학기 시즌',
  detail:
    '대화 첫 메시지부터 다른 앱 홍보 link를 보냈어요. 답하지 않았는데 같은 내용을 세 번 더 보냈어요.',
  block: 'done',
  stages: { RECEIVED: '12월 13일', IN_REVIEW: null, RESOLVED: null },
  result: null,
  appeal: null,
};

export const reportReviewing: ReportDetail = {
  ...openReports[1]!,
  seasonLabel: '2027학년도 1학기 시즌',
  detail: '프로필의 학과와 학번이 같은 이름의 다른 학생 것이에요.',
  block: 'none',
  stages: { RECEIVED: '12월 9일', IN_REVIEW: '12월 10일', RESOLVED: null },
  result: null,
  appeal: null,
};

export const reportActionTaken: ReportDetail = {
  ...resolvedReport,
  seasonLabel: '2027학년도 1학기 시즌',
  detail: '요청 메시지에 특정 지역 출신을 비하하는 말이 있었어요.',
  block: 'done',
  stages: { RECEIVED: '11월 28일', IN_REVIEW: '11월 29일', RESOLVED: '12월 2일' },
  result: 'ACTION_TAKEN',
  appeal: null,
};

/** The reported member withdrew after the report. */
export const reportWithdrawn: ReportDetail = {
  ...reportActionTaken,
  targetLabel: '탈퇴한 사용자',
};

export const reportNoAction: ReportDetail = { ...reportActionTaken, result: 'NO_ACTION' };

export const reportPassedOver: ReportDetail = {
  ...reportNoAction,
  stages: { ...reportNoAction.stages, IN_REVIEW: null },
};

export const reportAppealed: ReportDetail = {
  ...reportNoAction,
  appeal: { inquiryId: 'q7', status: 'WAITING_OPERATOR', sentAt: '12월 3일' },
};

export const reportBare: ReportDetail = {
  ...reportReviewing,
  detail: null,
  block: 'failed',
};

const basis =
  '같은 내용의 광고성 매칭 요청을 반복해서 보내면 그 시즌 매칭을 2주 동안 제한해요(서비스 이용 정책 · 스팸·광고).';

export const measureActive: MeasureDetail = {
  ...activeMeasures[0]!,
  seasonLabel: '2027학년도 1학기 시즌',
  basis,
  appeal: null,
};

export const measureAppealed: MeasureDetail = {
  ...measureActive,
  appeal: { inquiryId: 'q8', status: 'WAITING_USER', sentAt: '12월 11일' },
};

export const measureEnded: MeasureDetail = {
  ...endedWarning,
  seasonLabel: '2027학년도 1학기 시즌',
  basis: '대화에서 상대를 깎아내리는 말을 처음 한 경우 경고해요(서비스 이용 정책 · 대화 예절).',
  appeal: null,
};

export const measureHidden: MeasureDetail = {
  ...measureActive,
  id: 'e4',
  action: 'CONTENT_HIDDEN',
  reason: 'SAFETY_REVIEW',
  scopeLabel: '시즌 자기소개 글',
  start: '12월 12일',
  end: null,
  basis:
    '신고된 글은 검토하는 동안 다른 회원에게 보이지 않게 가려요(서비스 이용 정책 · 콘텐츠 검토).',
};

const taken = { active: false, appeal: null } as const;
export const measureRevoked: MeasureDetail = {
  ...measureActive,
  ...taken,
  id: 'e5',
  action: 'SUSPENSION',
  reason: 'FALSE_PROFILE',
  scopeLabel: '계정 이용',
  basis:
    '사실과 다른 프로필을 고치지 않으면 7일 동안 이용을 멈춰요(서비스 이용 정책 · 허위 프로필).',
  end: '12월 13일',
  closure: 'REVOKED',
};
export const measureReplaced: MeasureDetail = { ...measureRevoked, id: 'e6', closure: 'REPLACED' };
export const measureRestored: MeasureDetail = {
  ...measureHidden,
  ...taken,
  id: 'e7',
  closure: 'RESTORED',
};
export const measureNickname: MeasureDetail = {
  ...measureActive,
  id: 'e8',
  action: 'NICKNAME_REPLACED',
  reason: 'HATE_OR_DISCRIMINATION',
  scopeLabel: '닉네임',
  start: '12월 12일',
  end: null,
  seasonLabel: null,
  basis: '이용 기준을 어긴 닉네임은 임시 닉네임으로 바꿀 수 있어요.',
};
export const measureNicknameRestored: MeasureDetail = {
  ...measureNickname,
  ...taken,
  id: 'e9',
  end: '12월 14일',
  closure: 'RESTORED',
};
export const recordsWithTakenBack: SafetyRecords = {
  ...records,
  activeMeasures: [],
  seasons: [
    {
      ...currentSeason,
      reportCount: 0,
      measureCount: 4,
      records: {
        status: 'ready',
        value: {
          rows: [measureRevoked, measureReplaced, measureRestored, endedWarning].map((row) => ({
            kind: 'measure' as const,
            row,
          })),
          hasMore: false,
          more: 'idle',
        },
      },
    },
  ],
};

export const blocks: BlockRow[] = [
  {
    id: 'b3',
    displayName: '조용한 룸메',
    blockedAt: '2026년 12월 13일',
    note: '대화에서 생활 습관을 비꼬는 말을 반복해서 했어요. 매칭 요청도 다시 오지 않았으면 해요.',
  },
  { id: 'b2', displayName: '새벽 산책러', blockedAt: '2026년 12월 12일', note: '요청을 계속 보냄' },
  { id: 'b1', displayName: null, blockedAt: '2025년 11월 20일', note: null },
];

// A suspended or banned member's own page: a suspension with an end, one without, a ban, and the measures in force
// beside it.
export const restrictedSuspended: Restriction = {
  id: 'e7',
  kind: 'SUSPENSION',
  reason: 'SEXUAL_HARASSMENT',
  start: '2026년 12월 16일 오후 3:00',
  end: '2027년 1월 15일 오후 3:00',
  basis: '성적 불쾌감을 주는 말을 반복하면 30일 동안 이용을 정지해요.',
  appeal: null,
  others: [],
};
export const restrictedOpenEnded: Restriction = { ...restrictedSuspended, end: null };
export const restrictedBanned: Restriction = {
  ...restrictedSuspended,
  kind: 'PERMANENT_BAN',
  end: null,
};
export const restrictedOthers: readonly MeasureRow[] = activeMeasures;
