import { z } from 'zod';

/** The nine numbers of the product report. Each name says what a person did, not which button or screen it was. */
export const productMetricNameSchema = z.enum([
  'visited',
  'signup_opened',
  'school_email_verified',
  'signed_up',
  'member_active',
  'member_stayed',
  'member_withdrew',
  'report_received',
  'member_blocked',
]);
export type ProductMetricName = z.infer<typeof productMetricNameSchema>;

/** One row of a total is split by one axis only. Two axes together would make groups small enough to guess a member. */
export const productMetricAxisSchema = z.enum(['ALL', 'CHANNEL', 'ENTRY', 'LINK', 'CAMPUS']);
export type ProductMetricAxis = z.infer<typeof productMetricAxisSchema>;
/** The value of a row whose axis is ALL. */
export const PRODUCT_METRIC_ALL_VALUE = 'ALL';

export const productMetricCohortKindSchema = z.enum(['SIGNUP_WEEK', 'SEASON']);
export type ProductMetricCohortKind = z.infer<typeof productMetricCohortKindSchema>;

/**
 * What a period row says was counted. Without the row the period is not counted yet, which is not the same as zero. Visit
 * days are apart because a missed visit cannot be counted later.
 */
export const productMetricPeriodKindSchema = z.enum(['VISIT_DAY', 'DATABASE_DAY', 'WEEK']);
export type ProductMetricPeriodKind = z.infer<typeof productMetricPeriodKindSchema>;

export type ProductMetricDefinition = Readonly<{
  /** What the number means, and when one is added. A changed meaning is a new metric with a new name. */
  meaning: string;
  countedOnce: string;
  period: ProductMetricPeriodKind;
  /** SIGNAL is added when a browser reports it. DATABASE is counted from the service's own rows after the period ends. */
  countedFrom: 'SIGNAL' | 'DATABASE';
  axes: readonly ProductMetricAxis[];
  /** The last Korean day it was counted on. Null while it is counted. */
  endedOn: string | null;
}>;

export const PRODUCT_METRICS = {
  visited: {
    meaning: '로그인하지 않은 브라우저가 들어옴',
    countedOnce: '브라우저마다 한국 시간 하루 한 번',
    period: 'VISIT_DAY',
    countedFrom: 'SIGNAL',
    axes: ['ALL', 'CHANNEL', 'ENTRY', 'LINK'],
    endedOn: null,
  },
  signup_opened: {
    meaning: '가입 화면을 엶',
    countedOnce: '브라우저마다 한국 시간 하루 한 번',
    period: 'VISIT_DAY',
    countedFrom: 'SIGNAL',
    axes: ['ALL', 'CHANNEL', 'LINK'],
    endedOn: null,
  },
  school_email_verified: {
    meaning: '학교 이메일 인증을 끝냄',
    countedOnce: '브라우저마다 한국 시간 하루 한 번',
    period: 'VISIT_DAY',
    countedFrom: 'SIGNAL',
    axes: ['ALL', 'CHANNEL', 'LINK'],
    endedOn: null,
  },
  signed_up: {
    meaning: '가입을 끝냄',
    countedOnce: '계정마다 한 번',
    period: 'DATABASE_DAY',
    countedFrom: 'DATABASE',
    axes: ['ALL', 'CHANNEL', 'LINK', 'CAMPUS'],
    endedOn: null,
  },
  member_active: {
    meaning: '그 주에 접속함',
    countedOnce: '회원마다 한 주에 한 번',
    period: 'WEEK',
    countedFrom: 'DATABASE',
    axes: ['ALL', 'CAMPUS'],
    endedOn: null,
  },
  member_stayed: {
    meaning: '같은 주에 가입했거나 같은 시즌에 등록한 회원이 그 주에도 접속함',
    countedOnce: '회원과 묶음마다 한 주에 한 번',
    period: 'WEEK',
    countedFrom: 'DATABASE',
    axes: ['ALL', 'CHANNEL', 'CAMPUS'],
    endedOn: null,
  },
  member_withdrew: {
    meaning: '탈퇴함',
    countedOnce: '계정마다 한 번',
    period: 'WEEK',
    countedFrom: 'DATABASE',
    axes: ['ALL'],
    endedOn: null,
  },
  report_received: {
    meaning: '신고를 받음',
    countedOnce: '신고마다 한 번',
    period: 'WEEK',
    countedFrom: 'DATABASE',
    axes: ['ALL'],
    endedOn: null,
  },
  member_blocked: {
    meaning: '새로 차단함',
    countedOnce: '차단마다 한 번. 이어진 차단은 세지 않음',
    period: 'WEEK',
    countedFrom: 'DATABASE',
    axes: ['ALL'],
    endedOn: null,
  },
} as const satisfies Record<ProductMetricName, ProductMetricDefinition>;

/** The axes a cohort of each kind is split by. A season already belongs to one campus. */
export const PRODUCT_METRIC_COHORT_AXES = {
  SIGNUP_WEEK: ['ALL', 'CHANNEL', 'CAMPUS'],
  SEASON: ['ALL'],
} as const satisfies Record<ProductMetricCohortKind, readonly ProductMetricAxis[]>;

/** A signup week is followed this many weeks: longer than a semester, shorter than the year a signup source is kept. */
export const SIGNUP_COHORT_LAST_WEEK = 26;

/** The retention table of the privacy policy, by its caption. */
export const PRODUCT_METRICS_POLICY_TABLE = '주요 보유기간과 파기 기준';

/**
 * The rows of that table that let the service count. Both must be in the version in force
 * (docs/policies/operational-observability.md). They are the exact text of the published version.
 */
export const PRODUCT_METRICS_POLICY_ROWS = {
  signupSource: '가입 경로',
  totals: '서비스 이용 통계',
} as const;

/**
 * The metrics the service counts from its own rows today, all or those of one period. A read keyed by this type cannot miss
 * one or keep an ended one.
 */
export type DatabaseProductMetricName<
  Period extends ProductMetricPeriodKind = ProductMetricPeriodKind,
> = {
  [Name in ProductMetricName]: (typeof PRODUCT_METRICS)[Name] extends {
    countedFrom: 'DATABASE';
    period: Period;
    endedOn: null;
  }
    ? Name
    : never;
}[ProductMetricName];
