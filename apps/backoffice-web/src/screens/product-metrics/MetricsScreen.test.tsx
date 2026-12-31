import {
  productMetricNameSchema,
  type ProductMetricsResponse,
} from '@repo/product-metrics-contract';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  campusMetrics,
  firstWeekMetrics,
  gapMetrics,
  manyMetrics,
  noMetrics,
} from '@/ui/__stories__/product-metrics-fixtures';
import { METRIC_TEXT } from './metric-text';
import type { MetricsAddress } from './metrics-address';
import { MetricsScreen } from './MetricsScreen';

// 제품 분석: a share only when it means something, and a week that was not counted never reads as zero. The charts draw in a
// real browser only; every one has the same values in a table, which these tests read.

const show = (report: ProductMetricsResponse, address: Partial<MetricsAddress> = {}) =>
  render(
    <MetricsScreen report={report} address={{ range: report.range, cohort: 'WEEK', ...address }} />,
  );
const card = (name: string) => screen.getByRole('region', { name });
/** The rows of a table as their words. */
const rowsOf = (name: string) =>
  within(card(name))
    .getAllByRole('row', { hidden: true })
    .map((row) => [...row.children].map((cell) => cell.textContent));

describe('제품 분석', () => {
  it('has the values of the member chart in a table, beside the season before', () => {
    show(manyMetrics);
    const rows = rowsOf('주간 활성 회원 수');
    expect(rows[0]).toEqual(['주 시작', '이번 시즌', '지난 시즌 같은 주']);
    expect(rows.at(-1)).toEqual(['5월 17일', '186명', '104명']);
    expect(rows).toHaveLength(13);
  });

  it('shows each step with its share of the step before', () => {
    show(manyMetrics);
    const steps = within(card('방문에서 가입까지')).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual([
      '방문2,418번',
      '가입 화면 열기802번 · 앞 단계의 33%',
      '학교 이메일 인증371번 · 앞 단계의 46%',
      '가입 완료312명 · 앞 단계의 84%',
    ]);
  });

  it('gives no share below ten or above the whole', () => {
    show({
      ...firstWeekMetrics,
      steps: { visited: 10, signupOpened: 9, schoolEmailVerified: 3, signedUp: 4 },
      channels: [
        { channel: 'SEARCH', visited: 10, signedUp: 1, stayedAfterFourWeeks: null },
        { channel: 'PRINT', visited: 9, signedUp: 1, stayedAfterFourWeeks: null },
        {
          channel: 'AD',
          visited: 2,
          signedUp: 3,
          stayedAfterFourWeeks: { initial: 10, stayed: 4 },
        },
        {
          channel: 'OTHER',
          visited: 1,
          signedUp: 0,
          stayedAfterFourWeeks: { initial: 9, stayed: 4 },
        },
      ],
    });
    const steps = within(card('방문에서 가입까지')).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual([
      '방문10번',
      '가입 화면 열기9번 · 앞 단계의 90%',
      '학교 이메일 인증3번 · 수가 적음',
      '가입 완료4명',
    ]);
    expect(rowsOf('경로별 방문과 가입').slice(1)).toEqual([
      ['검색', '', '10번', '', '1명', '10%', '아직 없음'],
      ['포스터·전단', '', '9번', '', '1명', '수가 적음', '아직 없음'],
      ['광고', '', '2번', '', '3명', '없음', '10명 중 4명 (40%)'],
      ['기타', '', '1번', '', '0명', '수가 적음', '9명 중 4명'],
    ]);
  });

  it('puts the channel with the most visits first and the unnamed ones last', () => {
    show(manyMetrics);
    expect(
      rowsOf('경로별 방문과 가입')
        .slice(1)
        .map(([name]) => name),
    ).toEqual(['커뮤니티', 'SNS', '메신저', '포스터·전단', '검색', '기타', '알 수 없음']);
  });

  it('shows the members who came back by signup week, counts alone below ten', () => {
    show(manyMetrics);
    const rows = rowsOf('가입한 주별 남은 회원');
    expect(rows[0]).toEqual(
      ['가입한 주', '가입'].concat(Array.from({ length: 8 }, (_, index) => `${index + 1}주 뒤`)),
    );
    expect(rows[1]!.slice(0, 4)).toEqual(['3월 1일', '18명', '78%14명', '61%11명']);
    expect(rows[11]).toEqual(['5월 10일', '9명', '7명', '', '', '', '', '', '', '']);
  });

  it('follows a season from its first week to its end, one campus a row', () => {
    show(manyMetrics, { cohort: 'SEASON' });
    const rows = rowsOf('시즌별 남은 회원');
    expect(rows[0]!.slice(0, 4)).toEqual(['시즌', '등록', '시작 주', '1주 뒤']);
    // Members join while the season runs: the row has the last number, and each week is a share of its own.
    expect(rows[1]!.slice(0, 4)).toEqual([
      '2027학년도 1학기 · 춘천',
      '164명',
      '81%150명 중 121명',
      '87%158명 중 138명',
    ]);
    expect(rows[3]!.slice(1, 4)).toEqual(['8명', '6명 중 6명', '8명 중 7명']);
    expect(rows[4]![4]).toBe('–세지 않음');
  });

  it('tells a week that was not counted from a week with nobody', () => {
    show(gapMetrics);
    expect(rowsOf('주간 활성 회원 수').slice(1)).toEqual([
      ['12월 14일', '22명'],
      ['12월 21일', '19명'],
      ['12월 28일', '세지 않음'],
      ['1월 4일', '0명'],
    ]);
    expect(rowsOf('함께 살필 수 값').slice(3)).toEqual([
      ['12월 28일', '세지 않음', '세지 않음', '세지 않음'],
      ['1월 4일', '1명', '0건', '0건'],
    ]);
    // Signed up four, then three, then not counted, then nobody.
    expect(rowsOf('가입한 주별 남은 회원')[1]!.slice(0, 5)).toEqual([
      '12월 14일',
      '4명',
      '3명',
      '–세지 않음',
      '0명',
    ]);
  });

  it('has the values of the small lines in a table once there are two weeks', () => {
    const { unmount } = show(gapMetrics);
    const table = screen.getByRole('region', { name: '주마다의 값', hidden: true });
    const rows = within(table)
      .getAllByRole('row', { hidden: true })
      .map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['주 시작', '방문', '가입', '주간 활성 회원', '4주 뒤 남은 회원'],
      ['12월 14일', '30번', '4명', '22명', '없음'],
      ['12월 21일', '세지 않음', '3명', '19명', '없음'],
      ['12월 28일', '28번', '2명', '세지 않음', '세지 않음'],
      ['1월 4일', '24번', '3명', '0명', '19명 중 9명 (47%)'],
    ]);
    unmount();
    show(firstWeekMetrics);
    expect(screen.queryByRole('region', { name: '주마다의 값', hidden: true })).toBeNull();
  });

  it('says what a week without a column is, only when there is one', () => {
    const { unmount } = show(gapMetrics);
    expect(card('함께 살필 수')).toHaveTextContent('막대가 없는 주는 세지 않았습니다.');
    unmount();
    show(manyMetrics);
    expect(card('함께 살필 수')).not.toHaveTextContent('막대가 없는 주');
  });

  it('draws no zero for a range none of whose days was counted', () => {
    show({
      ...firstWeekMetrics,
      days: { ...firstWeekMetrics.days!, daysNotCounted: 7 },
      steps: noMetrics.steps,
      channels: [],
    });
    for (const name of ['방문에서 가입까지', '들어온 경로']) {
      expect(card(name)).toHaveTextContent('센 날이 없습니다.');
    }
  });

  it('shows the first week as numbers and says what comes next', () => {
    show(firstWeekMetrics);
    expect(card('주간 활성 회원')).toHaveTextContent(
      '4명1월 18일 주. 다음 주가 끝나면 그래프로 보입니다.',
    );
    expect(card('가입한 뒤 계속 쓰는 회원')).toHaveTextContent(
      '1주 뒤 수는 다음 주가 끝나면 보입니다.',
    );
    expect(card('탈퇴')).toHaveTextContent('0명앞주 없음');
  });

  it('says on the first day when each card fills', () => {
    show(noMetrics);
    expect(card('주간 활성 회원')).toHaveTextContent('첫 주가 끝나면 보입니다.');
    expect(card('방문에서 가입까지')).toHaveTextContent('아직 방문이 없습니다.');
    expect(card('들어온 경로')).toHaveTextContent('아직 방문이 없습니다.');
    expect(card('가입한 뒤 계속 쓰는 회원')).toHaveTextContent('가입한 회원이 생기면 보입니다.');
    expect(card('신고')).toHaveTextContent('아직 없음첫 주를 세는 중');
  });

  it('keeps the campus and the range while the other changes, and says what a campus leaves alone', () => {
    show(campusMetrics, { campus: 'DOGYE' });
    expect(screen.getByRole('link', { name: '이번 시즌' })).toHaveAttribute(
      'href',
      '/insights/metrics?range=SEASON&campus=DOGYE',
    );
    expect(screen.getByRole('link', { name: '전체' })).toHaveAttribute(
      'href',
      '/insights/metrics?range=TWELVE_WEEKS',
    );
    expect(screen.getByRole('link', { name: '도계' })).toHaveAttribute('aria-current', 'page');
    for (const name of ['방문에서 가입까지', '들어온 경로', '함께 살필 수']) {
      expect(card(name)).toHaveTextContent('전체 캠퍼스');
    }
    expect(card('주간 활성 회원')).not.toHaveTextContent('전체 캠퍼스');
    const table = screen.getByRole('region', { name: '주마다의 값', hidden: true });
    expect(
      within(table)
        .getAllByRole('columnheader', { hidden: true })
        .map((cell) => cell.textContent),
    ).toEqual([
      '주 시작',
      '방문 · 전체 캠퍼스',
      '가입 · 전체 캠퍼스',
      '주간 활성 회원',
      '4주 뒤 남은 회원',
    ]);
  });

  it('gives every metric a name and a meaning', () => {
    show(noMetrics);
    const how = within(card('세는 방법'));
    for (const metric of productMetricNameSchema.options) {
      const { name, meaning } = METRIC_TEXT[metric];
      expect(how.getByText(name, { selector: 'dt' }).nextElementSibling).toHaveTextContent(meaning);
    }
    expect(how.getByText(/^통계에서 뺀 회원이 탈퇴하고 다시 가입하면/u)).toHaveTextContent(
      'infra/database/README.md',
    );
  });
});
