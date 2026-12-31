import { describe, expect, it } from 'vitest';
import {
  entrySignalActionSchema,
  PRODUCT_METRIC_COHORT_AXES,
  PRODUCT_METRICS,
  PRODUCT_METRICS_POLICY_ROWS,
  productMetricNameSchema,
  productMetricRate,
  addDays,
  weeksAfter,
  weekStartOf,
} from '@repo/product-metrics-contract';

// The published privacy policy lists what is counted, over which period and split by what. A change here is a change of
// that text: the two are changed together, and a metric whose meaning changes gets a new name.
const FIXED = [
  [
    'visited',
    '로그인하지 않은 브라우저가 들어옴',
    '브라우저마다 한국 시간 하루 한 번',
    'VISIT_DAY',
    'ALL CHANNEL ENTRY LINK',
  ],
  [
    'signup_opened',
    '가입 화면을 엶',
    '브라우저마다 한국 시간 하루 한 번',
    'VISIT_DAY',
    'ALL CHANNEL LINK',
  ],
  [
    'school_email_verified',
    '학교 이메일 인증을 끝냄',
    '브라우저마다 한국 시간 하루 한 번',
    'VISIT_DAY',
    'ALL CHANNEL LINK',
  ],
  ['signed_up', '가입을 끝냄', '계정마다 한 번', 'DATABASE_DAY', 'ALL CHANNEL LINK CAMPUS'],
  ['member_active', '그 주에 접속함', '회원마다 한 주에 한 번', 'WEEK', 'ALL CAMPUS'],
  [
    'member_stayed',
    '같은 주에 가입했거나 같은 시즌에 등록한 회원이 그 주에도 접속함',
    '회원과 묶음마다 한 주에 한 번',
    'WEEK',
    'ALL CHANNEL CAMPUS',
  ],
  ['member_withdrew', '탈퇴함', '계정마다 한 번', 'WEEK', 'ALL'],
  ['report_received', '신고를 받음', '신고마다 한 번', 'WEEK', 'ALL'],
  ['member_blocked', '새로 차단함', '차단마다 한 번. 이어진 차단은 세지 않음', 'WEEK', 'ALL'],
];

describe('지표 정의', () => {
  it('뜻·세는 때·기간·나누는 값이 고정한 표와 같다', () => {
    expect(
      Object.entries(PRODUCT_METRICS).map(([name, { meaning, countedOnce, period, axes }]) => [
        name,
        meaning,
        countedOnce,
        period,
        axes.join(' '),
      ]),
    ).toEqual(FIXED);
    expect(Object.keys(PRODUCT_METRICS)).toEqual(productMetricNameSchema.options);
  });

  it('browser가 보내는 행동과 신호로 세는 지표가 같은 목록이다', () => {
    const signals = Object.entries(PRODUCT_METRICS)
      .filter(([, { countedFrom }]) => countedFrom === 'SIGNAL')
      .map(([name]) => name);
    expect(signals).toEqual(entrySignalActionSchema.options);
  });

  it('묶음을 나누는 축은 잔존 지표의 축 안에 있다', () => {
    for (const axes of Object.values(PRODUCT_METRIC_COHORT_AXES)) {
      for (const axis of axes) expect(PRODUCT_METRICS.member_stayed.axes).toContain(axis);
    }
  });

  it('수집을 켜는 처리방침 행 이름은 게시한 글자 그대로다', () => {
    expect(PRODUCT_METRICS_POLICY_ROWS).toEqual({
      signupSource: '가입 경로',
      totals: '서비스 이용 통계',
    });
  });
});

describe('비율과 주', () => {
  it.each([
    [{ part: 3, base: 9 }, null],
    [{ part: 3, base: 10 }, 0.3],
    [{ part: 10, base: 10 }, 1],
    [{ part: 11, base: 10 }, null],
    [{ part: 0, base: 0 }, null],
  ])('%o의 비율은 %s이다', (counts, rate) => {
    expect(productMetricRate(counts)).toBe(rate);
  });

  it('한 주는 월요일에 시작하고 해가 바뀌어도 이어진다', () => {
    expect(weekStartOf('2027-01-03')).toBe('2026-12-28');
    expect(weekStartOf('2027-01-04')).toBe('2027-01-04');
    expect(weekStartOf('1969-12-31')).toBe('1969-12-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weeksAfter('2027-01-03', '2027-01-04')).toBe(1);
    expect(weeksAfter('2027-01-04', '2027-01-10')).toBe(0);
    expect(weeksAfter('2027-01-04', '2027-01-03')).toBe(-1);
    expect(() => weekStartOf('어제')).toThrow(RangeError);
  });
});
