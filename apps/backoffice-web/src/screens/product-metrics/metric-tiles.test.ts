import type { ProductMetricsResponse } from '@repo/product-metrics-contract';
import { describe, expect, it } from 'vitest';
import {
  campusMetrics,
  firstWeekMetrics,
  gapMetrics,
  manyMetrics,
  noMetrics,
} from '@/ui/__stories__/product-metrics-fixtures';
import { coverageText, tilesOf } from './metric-tiles';

const words = (report: ProductMetricsResponse) =>
  tilesOf(report).map(({ label, value, note }) => [label, value, note]);

describe('the four numbers', () => {
  it('compares each with the time before it', () => {
    expect(words(manyMetrics)).toEqual([
      ['방문', '2,418번', '앞 12주보다 +614번'],
      ['가입', '312명', '앞 12주보다 +88명'],
      ['지난주 활성 회원', '186명', '그 앞주보다 -6명'],
      ['4주 뒤 남은 회원', '58%', '254명 중 147명'],
    ]);
  });

  it('says in the first week that there is nothing to compare with, and when the fourth number comes', () => {
    expect(words(firstWeekMetrics)).toEqual([
      ['방문', '14번', '앞 기간 없음'],
      ['가입', '3명', '앞 기간 없음'],
      ['지난주 활성 회원', '4명', '앞주 없음'],
      ['4주 뒤 남은 회원', '아직 없음', '2월 22일부터'],
    ]);
    // Counting that begins on a Wednesday has its first whole week from the next Monday.
    const days = { ...firstWeekMetrics.days!, startsOn: '2027-01-13' };
    const midweek = { ...firstWeekMetrics, countingSince: '2027-01-13', days };
    expect(words(midweek)[3]![2]).toBe('2월 22일부터');
  });

  it('waits on the first day', () => {
    expect(words(noMetrics)).toEqual([
      ['방문', '0번', '첫 주를 세는 중'],
      ['가입', '0명', '첫 주를 세는 중'],
      ['지난주 활성 회원', '아직 없음', '첫 주를 세는 중'],
      ['4주 뒤 남은 회원', '아직 없음', '첫 주를 세는 중'],
    ]);
  });

  it('does not compare a sum with a day left out, and tells a week that was not counted from none', () => {
    const [visited, signedUp, active] = words(gapMetrics);
    expect(visited).toEqual(['방문', '96번', '세지 않은 2일을 뺀 합']);
    expect(signedUp).toEqual(['가입', '11명', '세지 않은 2일을 뺀 합']);
    expect(active).toEqual(['지난주 활성 회원', '0명', '그 앞주는 세지 않음']);
    const lastWeekLost = { ...gapMetrics, weeks: gapMetrics.weeks.slice(0, 3) };
    expect(words(lastWeekLost)[2]).toEqual(['지난주 활성 회원', '세지 않음', '그 앞주 19명']);
  });

  it('shows no zero for a range none of whose days was counted', () => {
    const lost = {
      ...firstWeekMetrics,
      days: { ...firstWeekMetrics.days!, daysNotCounted: 7 },
      steps: noMetrics.steps,
    };
    expect(words(lost).slice(0, 2)).toEqual([
      ['방문', '세지 않음', '센 날 없음'],
      ['가입', '세지 않음', '센 날 없음'],
    ]);
    const oneCounted = { ...lost, days: { ...lost.days, daysNotCounted: 6 } };
    expect(words(oneCounted)[0]).toEqual(['방문', '0번', '세지 않은 6일을 뺀 합']);
  });

  it('shows the counts alone below ten members, and a share from ten', () => {
    const last = firstWeekMetrics.weeks[0]!;
    const withShare = (initial: number, stayed: number) =>
      words({
        ...firstWeekMetrics,
        weeks: [{ ...last, stayedAfterFourWeeks: { initial, stayed } }],
      })[3]!.slice(1);
    expect(withShare(9, 7)).toEqual(['7명', '가입한 9명 중']);
    expect(withShare(10, 7)).toEqual(['70%', '10명 중 7명']);
    // A member can move to the chosen campus after the signup.
    expect(withShare(10, 11)).toEqual(['11명', '가입 때 10명']);
  });

  it('says which numbers a campus does not change', () => {
    expect(words(campusMetrics).map(([label]) => label)).toEqual([
      '방문 · 전체 캠퍼스',
      '가입 · 전체 캠퍼스',
      '지난주 활성 회원',
      '4주 뒤 남은 회원',
    ]);
  });

  it('names the last week of a season, which can be long ago', () => {
    expect(words({ ...manyMetrics, range: 'SEASON' })[2]![0]).toBe('마지막 주 활성 회원');
  });
});

describe('what the page covers', () => {
  it('names the days, with both years when they differ', () => {
    expect(coverageText(manyMetrics)).toBe('2027년 3월 1일 ~ 5월 23일');
    expect(coverageText(gapMetrics)).toBe(
      '2026년 12월 14일 ~ 2027년 1월 10일. 세지 않은 2일은 합계에서 뺐습니다.',
    );
  });

  it('says since when it counts, or that nothing of the season or nothing at all was counted', () => {
    expect(coverageText(noMetrics)).toBe('2027년 1월 18일부터 셉니다.');
    // No season has started, or the last one had ended before the counting began: the report does not say which.
    expect(coverageText({ ...noMetrics, range: 'SEASON' })).toBe(
      '이번 시즌은 아직 센 날이 없습니다.',
    );
    expect(coverageText({ ...noMetrics, countingSince: null })).toBe('아직 센 날이 없습니다.');
  });
});
