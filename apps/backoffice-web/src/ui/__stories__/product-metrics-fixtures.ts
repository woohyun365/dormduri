import {
  addDays,
  type ProductMetricsResponse,
  type PromotionLink,
  type PromotionLinkListResponse,
} from '@repo/product-metrics-contract';

// 제품 분석 and 홍보 링크 answers with made-up counts. The sums, the weeks and the cohorts of one report agree.

type Share = { initial: number; stayed: number };
type Week = ProductMetricsResponse['weeks'][number];

const share = (initial: number, stayed: number): Share => ({ initial, stayed });
const mondays = (first: string, count: number) =>
  Array.from({ length: count }, (_, index) => addDays(first, index * 7));

const NOTHING: Omit<Week, 'startsOn'> = {
  visited: 0,
  signedUp: 0,
  active: 0,
  stayedAfterFourWeeks: null,
  previousSeasonActive: null,
  withdrew: 0,
  reportsReceived: 0,
  blocked: 0,
};

const MARCH = '2027-03-01';
const SIGNED_UP = [18, 26, 41, 52, 44, 31, 24, 18, 16, 14, 9, 19];
const STAYED = [
  [14, 11, 9, 8, 8, 7, 7, 6, 6, 5, 5],
  [21, 17, 15, 13, 12, 12, 11, 10, 10, 9],
  [34, 29, 25, 23, 21, 20, 19, 17, 16],
  [45, 38, 34, 31, 29, 27, 25, 24],
  [38, 32, 29, 27, 25, 23, 21],
  [26, 22, 19, 18, 16, 15],
  [20, 17, 15, 14, 12],
  [15, 13, 12, 13],
  [13, 11, 9],
  [11, 9],
  [7],
  [],
];
const VISITED = [120, 160, 240, 310, 280, 220, 190, 170, 180, 176, 184, 188];
const ACTIVE = [18, 40, 74, 118, 149, 168, 181, 190, 196, 195, 192, 186];
const LAST_SEASON = [12, 29, 51, 80, 101, 117, 124, 128, 126, 121, 113, 104];
const WITHDREW = [0, 1, 1, 2, 3, 2, 4, 3, 2, 5, 3, 4];
const REPORTS = [0, 0, 1, 1, 2, 1, 3, 1, 2, 0, 2, 1];
const BLOCKED = [0, 1, 2, 4, 5, 4, 7, 6, 5, 6, 5, 6];

/** Twelve weeks of a season with many members. */
export const manyMetrics: ProductMetricsResponse = {
  range: 'TWELVE_WEEKS',
  campus: null,
  countingSince: '2026-08-31',
  days: {
    startsOn: MARCH,
    endsOn: '2027-05-23',
    daysNotCounted: 0,
  },
  steps: { visited: 2418, signupOpened: 802, schoolEmailVerified: 371, signedUp: 312 },
  previousSteps: { visited: 1804, signedUp: 224 },
  channels: [
    { channel: 'SEARCH', visited: 141, signedUp: 17, stayedAfterFourWeeks: share(14, 6) },
    { channel: 'SOCIAL', visited: 544, signedUp: 42, stayedAfterFourWeeks: share(33, 15) },
    { channel: 'COMMUNITY', visited: 902, signedUp: 131, stayedAfterFourWeeks: share(110, 68) },
    { channel: 'MESSENGER', visited: 318, signedUp: 66, stayedAfterFourWeeks: share(52, 37) },
    { channel: 'PRINT', visited: 214, signedUp: 37, stayedAfterFourWeeks: share(32, 18) },
    { channel: 'OTHER', visited: 36, signedUp: 3, stayedAfterFourWeeks: share(2, 0) },
    { channel: 'UNKNOWN', visited: 263, signedUp: 16, stayedAfterFourWeeks: share(11, 3) },
  ],
  weeks: mondays(MARCH, 12).map((startsOn, index) => ({
    startsOn,
    visited: VISITED[index]!,
    signedUp: SIGNED_UP[index]!,
    active: ACTIVE[index]!,
    stayedAfterFourWeeks: index < 4 ? null : share(SIGNED_UP[index - 4]!, STAYED[index - 4]![3]!),
    previousSeasonActive: LAST_SEASON[index]!,
    withdrew: WITHDREW[index]!,
    reportsReceived: REPORTS[index]!,
    blocked: BLOCKED[index]!,
  })),
  signupCohorts: mondays(MARCH, 12).map((weekStartsOn, index) => ({
    weekStartsOn,
    weeks: [SIGNED_UP[index]!, ...STAYED[index]!].map((stayed, weeksLater) => ({
      weeksLater,
      share: share(SIGNED_UP[index]!, stayed),
    })),
  })),
  seasonCohorts: [
    seasonOf(
      's-2027-1-c',
      '2027학년도 1학기',
      'CHUNCHEON',
      [150, 158, 161, 163, 164],
      [121, 138, 142, 139, 131, 126, 118, 113, 109, 104, 101, 97],
    ),
    seasonOf(
      's-2027-1-s',
      '2027학년도 1학기',
      'SAMCHEOK',
      [31, 35, 37, 38],
      [25, 29, 28, 26, 24, 22, 21, 19, 18, 17, 16, 15],
    ),
    seasonOf(
      's-2027-1-d',
      '2027학년도 1학기',
      'DOGYE',
      [6, 8],
      [6, 7, 6, 6, 5, 5, 4, 4, 4, 3, 3, 3],
    ),
    seasonOf(
      's-2026-2-c',
      '2026학년도 2학기',
      'CHUNCHEON',
      [98, 106, 109, 112],
      [
        70,
        81,
        // One week that was not counted.
        null,
        78,
        71,
        66,
        60,
        57,
        51,
        46,
        41,
        36,
        31,
        22,
        16,
      ],
    ),
  ],
};

/** `registered` grows week by week, and its last number holds for the weeks after it. */
function seasonOf(
  seasonId: string,
  seasonName: string,
  campus: ProductMetricsResponse['seasonCohorts'][number]['campus'],
  registered: readonly number[],
  stayed: readonly (number | null)[],
): ProductMetricsResponse['seasonCohorts'][number] {
  return {
    seasonId,
    seasonName,
    campus,
    weeks: stayed.map((value, weeksLater) => ({
      weeksLater,
      share: value === null ? null : share(registered[weeksLater] ?? registered.at(-1)!, value),
    })),
  };
}

/** The same weeks of one campus: the members change and the sums of all campuses stay. */
export const campusMetrics: ProductMetricsResponse = {
  ...manyMetrics,
  campus: 'DOGYE',
  weeks: manyMetrics.weeks.map((week, index) => ({
    ...week,
    active: [1, 2, 4, 6, 7, 8, 9, 9, 10, 9, 9, 8][index]!,
    previousSeasonActive: [0, 1, 2, 4, 5, 5, 6, 6, 6, 5, 5, 4][index]!,
    stayedAfterFourWeeks: index === 4 ? share(3, 2) : index === 5 ? share(4, 2) : null,
  })),
  signupCohorts: [
    { weekStartsOn: MARCH, weeks: [3, 3, 2, 2, 2, 1, 1, 1, 1].map(smallWeek(3)) },
    { weekStartsOn: '2027-03-08', weeks: [4, 3, 3, 2, 2, 2, 2, 1].map(smallWeek(4)) },
  ],
  seasonCohorts: manyMetrics.seasonCohorts.filter(({ campus }) => campus === 'DOGYE'),
};

function smallWeek(initial: number) {
  return (stayed: number, weeksLater: number) => ({ weeksLater, share: share(initial, stayed) });
}

/** Four weeks over the turn of the year, with one week and the visits of two days not counted. A signup of those days is in its week and in no sum. */
export const gapMetrics: ProductMetricsResponse = {
  range: 'FOUR_WEEKS',
  campus: null,
  countingSince: '2026-11-02',
  days: {
    startsOn: '2026-12-14',
    endsOn: '2027-01-10',
    daysNotCounted: 2,
  },
  steps: { visited: 96, signupOpened: 31, schoolEmailVerified: 9, signedUp: 11 },
  previousSteps: { visited: 80, signedUp: 12 },
  channels: [
    { channel: 'COMMUNITY', visited: 71, signedUp: 6, stayedAfterFourWeeks: share(9, 4) },
    { channel: 'UNKNOWN', visited: 25, signedUp: 5, stayedAfterFourWeeks: share(10, 5) },
  ],
  weeks: [
    { ...NOTHING, startsOn: '2026-12-14', visited: 30, signedUp: 4, active: 22 },
    { ...NOTHING, startsOn: '2026-12-21', visited: null, signedUp: 3, active: 19 },
    {
      ...NOTHING,
      startsOn: '2026-12-28',
      visited: 28,
      signedUp: 2,
      active: null,
      withdrew: null,
      reportsReceived: null,
      blocked: null,
    },
    {
      ...NOTHING,
      startsOn: '2027-01-04',
      visited: 24,
      signedUp: 3,
      stayedAfterFourWeeks: share(19, 9),
      withdrew: 1,
    },
  ],
  signupCohorts: [
    {
      weekStartsOn: '2026-12-14',
      weeks: [
        { weeksLater: 0, share: share(4, 4) },
        { weeksLater: 1, share: share(4, 3) },
        { weeksLater: 2, share: null },
        { weeksLater: 3, share: share(4, 0) },
      ],
    },
    { weekStartsOn: '2027-01-04', weeks: [{ weeksLater: 0, share: share(3, 3) }] },
  ],
  seasonCohorts: [],
};

/** The first whole week after counting began. */
export const firstWeekMetrics: ProductMetricsResponse = {
  range: 'FOUR_WEEKS',
  campus: null,
  countingSince: '2027-01-18',
  days: {
    startsOn: '2027-01-18',
    endsOn: '2027-01-24',
    daysNotCounted: 0,
  },
  steps: { visited: 14, signupOpened: 6, schoolEmailVerified: 3, signedUp: 3 },
  previousSteps: { visited: null, signedUp: null },
  channels: [
    { channel: 'SEARCH', visited: 1, signedUp: 0, stayedAfterFourWeeks: null },
    { channel: 'MESSENGER', visited: 8, signedUp: 2, stayedAfterFourWeeks: null },
    { channel: 'UNKNOWN', visited: 5, signedUp: 1, stayedAfterFourWeeks: null },
  ],
  weeks: [{ ...NOTHING, startsOn: '2027-01-18', visited: 14, signedUp: 3, active: 4 }],
  signupCohorts: [{ weekStartsOn: '2027-01-18', weeks: [{ weeksLater: 0, share: share(3, 3) }] }],
  seasonCohorts: [],
};

/** The first day: counting began and no day has ended. */
export const noMetrics: ProductMetricsResponse = {
  range: 'FOUR_WEEKS',
  campus: null,
  countingSince: '2027-01-18',
  days: null,
  steps: { visited: 0, signupOpened: 0, schoolEmailVerified: 0, signedUp: 0 },
  previousSteps: { visited: null, signedUp: null },
  channels: [],
  weeks: [],
  signupCohorts: [],
  seasonCohorts: [],
};

const LINK_ID = '5eb072d4-0000-4000-8000-00000000000';

export const communityLink: PromotionLink = {
  id: `${LINK_ID}1`,
  name: '3월 커뮤니티 글',
  channel: 'COMMUNITY',
  page: 'LANDING',
  tags: { source: 'community', medium: 'post', campaign: 'march' },
  createdAt: '2027-03-01T10:00:00+09:00',
  endedAt: null,
};
export const posterLink: PromotionLink = {
  id: `${LINK_ID}2`,
  name: '기숙사 포스터',
  channel: 'PRINT',
  page: 'SIGNUP',
  tags: { source: 'poster', medium: 'print', campaign: 'dorm' },
  createdAt: '2027-02-22T10:00:00+09:00',
  endedAt: null,
};
export const endedLink: PromotionLink = {
  id: `${LINK_ID}3`,
  name: '입학식 전단',
  channel: 'PRINT',
  page: 'LANDING',
  tags: { source: 'poster', medium: 'print', campaign: 'entrance' },
  createdAt: '2027-02-15T10:00:00+09:00',
  endedAt: '2027-03-05T10:00:00+09:00',
};

export const promotionLinks: PromotionLinkListResponse = {
  daysNotCounted: 0,
  links: [
    { link: communityLink, visited: 611, signedUp: 94 },
    { link: posterLink, visited: 214, signedUp: 37 },
    { link: endedLink, visited: 8, signedUp: 1 },
  ],
};
export const noPromotionLinks: PromotionLinkListResponse = { daysNotCounted: 0, links: [] };
