import { everyRecord, type RecordFilter } from '../model/recordFilter';
import type { Restriction } from '../model/restriction';
import type {
  BlockRow,
  MeasureDetail,
  MeasureRow,
  RecordEntry,
  ReportDetail,
  ReportRow,
  SafetyRecords,
} from '../model/safetyRows';

// Story fixtures of the safety pages (Owner OUX-Q25~Q27), as they read in January 2027: what is still going on (one measure
// in force, a report received and one under review), the ended records of three years, one page
// of each record, and three blocks (one with a long reason, one member who can no longer be seen and without a
// reason).
export const openReports: ReportRow[] = [
  {
    id: 'r5',
    targetType: 'CHAT_MESSAGE',
    targetNickname: '푸른고래',
    targetWithdrawn: false,
    reason: 'SPAM_OR_AD',
    receivedAt: '1월 7일',
    stage: 'RECEIVED',
  },
  {
    id: 'r4',
    targetType: 'PROFILE',
    targetNickname: '새벽버스',
    targetWithdrawn: false,
    reason: 'FALSE_PROFILE',
    receivedAt: '1월 3일',
    stage: 'IN_REVIEW',
  },
];

export const activeMeasures: MeasureRow[] = [
  {
    id: 'e3',
    action: 'CONTENT_RESTRICTION',
    reason: 'SPAM_OR_AD',
    start: '1월 4일',
    end: '1월 18일',
    active: true,
    closure: null,
  },
];

const resolvedReport: ReportRow = {
  id: 'r3',
  targetType: 'MATCH_REQUEST',
  targetNickname: '조용한창가',
  targetWithdrawn: false,
  reason: 'HATE_OR_DISCRIMINATION',
  receivedAt: '26년 11월 28일',
  stage: 'RESOLVED',
};

const endedWarning: MeasureRow = {
  id: 'e2',
  action: 'WARNING',
  reason: 'POLICY_VIOLATION',
  start: '26년 11월 2일',
  end: null,
  active: false,
  closure: null,
};

const endedRecords: RecordEntry[] = [
  {
    kind: 'report',
    row: {
      ...resolvedReport,
      id: 'r6',
      targetType: 'PROFILE',
      targetNickname: '맑은언덕',
      reason: 'FALSE_PROFILE',
      receivedAt: '26년 12월 2일',
    },
  },
  { kind: 'report', row: resolvedReport },
  { kind: 'measure', row: endedWarning },
  {
    kind: 'measure',
    row: {
      id: 'e1',
      action: 'SUSPENSION',
      reason: 'SPAM_OR_AD',
      start: '26년 10월 2일',
      end: '10월 9일',
      active: false,
      closure: null,
    },
  },
];
/** Of two years before: the member who was reported has left, and a report about an inquiry. */
const earlierRecords: RecordEntry[] = [
  {
    kind: 'report',
    row: {
      id: 'r2',
      targetType: 'PROFILE',
      targetNickname: null,
      targetWithdrawn: true,
      reason: 'PERSONAL_INFO_EXPOSURE',
      receivedAt: '25년 7월 2일',
      stage: 'RESOLVED',
    },
  },
  {
    kind: 'report',
    row: {
      id: 'r1',
      targetType: 'SUPPORT_TICKET',
      targetNickname: null,
      targetWithdrawn: false,
      reason: 'OTHER',
      receivedAt: '25년 3월 4일',
      stage: 'RESOLVED',
    },
  },
];

const openRecords: RecordEntry[] = [
  ...activeMeasures.map((row) => ({ kind: 'measure', row }) as const),
  ...openReports.map((row) => ({ kind: 'report', row }) as const),
];

export const records: SafetyRecords = {
  filter: everyRecord,
  years: [2027, 2026, 2025],
  open: openRecords,
  ended: { rows: endedRecords, hasMore: false },
};

const yearsOf: Readonly<Record<number, readonly RecordEntry[]>> = {
  2027: openRecords,
  2026: endedRecords,
  2025: earlierRecords,
};

/** What the service gives for a tab and a year, of all the years' records. */
export function recordsOf(filter: RecordFilter): SafetyRecords {
  const picked = (rows: readonly RecordEntry[]) =>
    rows.filter(
      (entry) =>
        (filter.year === null || yearsOf[filter.year]?.includes(entry)) &&
        (filter.kind === 'all' || filter.kind === `${entry.kind}s`),
    );
  return {
    filter,
    years: records.years,
    open: picked(openRecords),
    ended: { rows: picked([...endedRecords, ...earlierRecords]), hasMore: false },
  };
}

// Many ended reports: the first twenty, then four more.
const manyReports = (from: number, count: number): RecordEntry[] =>
  Array.from({ length: count }, (_, index) => {
    const day = 30 - from - index;
    return {
      kind: 'report',
      row: {
        id: `rm${from + index}`,
        targetType: 'MATCH_REQUEST',
        targetNickname: `회원${day}`,
        targetWithdrawn: false,
        reason: index % 3 === 0 ? 'SPAM_OR_AD' : 'OTHER',
        receivedAt: `26년 11월 ${day}일`,
        stage: 'RESOLVED',
      },
    } satisfies RecordEntry;
  });

export const manyFirst = manyReports(0, 20);
export const manyNext = manyReports(20, 4);

export const reportReceived: ReportDetail = {
  ...openReports[0]!,
  season: '2027학년도 1학기',
  detail:
    '대화 첫 메시지부터 다른 앱 홍보 link를 보냈어요. 답하지 않았는데 같은 내용을 세 번 더 보냈어요.',
  block: 'done',
  stages: { RECEIVED: '1월 7일', IN_REVIEW: null, RESOLVED: null },
  result: null,
  appeal: null,
};

export const reportReviewing: ReportDetail = {
  ...openReports[1]!,
  season: '2027학년도 1학기',
  detail: '프로필의 학과와 학번이 같은 이름의 다른 학생 것이에요.',
  block: 'none',
  stages: { RECEIVED: '1월 3일', IN_REVIEW: '1월 5일', RESOLVED: null },
  result: null,
  appeal: null,
};

export const reportActionTaken: ReportDetail = {
  ...resolvedReport,
  receivedAt: '2026년 11월 28일',
  season: null,
  detail: '요청 메시지에 특정 지역 출신을 비하하는 말이 있었어요.',
  block: 'done',
  stages: { RECEIVED: '26년 11월 28일', IN_REVIEW: '26년 11월 29일', RESOLVED: '26년 12월 2일' },
  result: 'ACTION_TAKEN',
  appeal: null,
};

/** The reported member withdrew after the report. */
export const reportWithdrawn: ReportDetail = {
  ...reportActionTaken,
  targetNickname: null,
  targetWithdrawn: true,
};

export const reportNoAction: ReportDetail = { ...reportActionTaken, result: 'NO_ACTION' };

export const reportPassedOver: ReportDetail = {
  ...reportNoAction,
  stages: { ...reportNoAction.stages, IN_REVIEW: null },
};

export const reportAppealed: ReportDetail = {
  ...reportNoAction,
  appeal: { inquiryId: 'q7', status: 'WAITING_OPERATOR', sentAt: '2026년 12월 3일' },
};

export const reportBare: ReportDetail = {
  ...reportReviewing,
  detail: null,
  block: 'failed',
};

export const measureActive: MeasureDetail = {
  ...activeMeasures[0]!,
  scope: 'SEASON_MATCHING',
  season: '2027학년도 1학기',
  basis: 'VIOLATING_CONTENT',
  appeal: null,
};

export const measureAppealed: MeasureDetail = {
  ...measureActive,
  appeal: { inquiryId: 'q8', status: 'WAITING_USER', sentAt: '1월 5일' },
};

export const measureEnded: MeasureDetail = {
  ...endedWarning,
  start: '2026년 11월 2일',
  scope: 'RECORD_ONLY',
  season: null,
  basis: 'SERVICE_RULE_VIOLATION',
  appeal: null,
};

export const measureHidden: MeasureDetail = {
  ...measureActive,
  id: 'e4',
  action: 'CONTENT_HIDDEN',
  reason: 'SAFETY_REVIEW',
  scope: 'SEASON_PROFILE_INTRO',
  start: '1월 6일',
  end: null,
  basis: 'REPORTED_CONTENT_UNDER_REVIEW',
};

const taken = { active: false, appeal: null } as const;
export const measureRevoked: MeasureDetail = {
  ...measureActive,
  ...taken,
  id: 'e5',
  action: 'SUSPENSION',
  reason: 'FALSE_PROFILE',
  scope: 'SERVICE',
  season: null,
  basis: 'SERIOUS_OR_REPEATED_VIOLATION',
  end: '1월 7일',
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
  scope: 'NICKNAME',
  season: '2027학년도 1학기',
  start: '1월 6일',
  end: null,
  basis: 'NICKNAME_RULE_VIOLATION',
};
export const measureNicknameRestored: MeasureDetail = {
  ...measureNickname,
  ...taken,
  id: 'e9',
  end: '1월 8일',
  closure: 'RESTORED',
};
export const recordsWithTakenBack: SafetyRecords = {
  ...records,
  open: [],
  ended: {
    rows: [measureRevoked, measureReplaced, measureRestored, endedWarning].map((row) => ({
      kind: 'measure' as const,
      row,
    })),
    hasMore: false,
  },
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
  scope: 'SERVICE',
  start: '2026년 12월 16일 오후 3:00',
  end: '2027년 1월 15일 오후 3:00',
  basis: 'SERIOUS_OR_REPEATED_VIOLATION',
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
