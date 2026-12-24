import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { daily30, dailyQuiet } from '@/ui/__stories__/user-fixtures';
import { AuthEventCharts } from './AuthEventCharts';

// The counts as four charts and as tables. jsdom lays nothing out, so the charts get a size here.

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(480);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(176);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const chart = (name: string) => screen.getByRole('heading', { name }).closest('figure')!;
const fills = (name: string) =>
  new Set(
    [...chart(name).querySelectorAll('.recharts-bar-rectangle path')].map((bar) =>
      bar.getAttribute('fill'),
    ),
  );
const MEMBER = 'var(--color-chart-member)';
const SYNTHETIC = 'var(--color-chart-synthetic)';
const NONE = 'var(--color-chart-none)';

describe('AuthEventCharts', () => {
  it('keeps the color of an account kind in every chart, also where another kind has no events', () => {
    render(<AuthEventCharts daily={daily30} />);
    expect(fills('로그인 실패')).toEqual(new Set([MEMBER, SYNTHETIC, NONE]));
    expect(fills('메일 보내기 실패')).toEqual(new Set([MEMBER, SYNTHETIC, NONE]));
    // Lockouts are of members alone.
    expect(fills('로그인 잠금')).toEqual(new Set([MEMBER]));
  });

  it('has the same counts in the tables as in the answer', () => {
    render(<AuthEventCharts daily={daily30} />);
    const sum = (type: string) =>
      daily30.counts.filter((row) => row.type === type).reduce((all, row) => all + row.count, 0);
    const totals = screen.getByRole('region', { name: '종류마다의 합계' });
    expect(within(totals).getByRole('row', { name: /^로그인 실패/u })).toHaveTextContent(
      new RegExp(`${sum('LOGIN_FAILURE').toLocaleString('ko-KR')}$`, 'u'),
    );
    expect(chart('로그인 실패')).toHaveTextContent(
      `${sum('LOGIN_FAILURE').toLocaleString('ko-KR')}건`,
    );
  });

  it('says what counts as no account, and offers no daily table for a quiet period', () => {
    render(<AuthEventCharts daily={dailyQuiet} />);
    expect(screen.getByText(/가입 전에 요청한 code/u)).toHaveTextContent('‘계정 없음’으로 셉니다.');
    expect(screen.queryByText('날짜별 표 보기')).toBeNull();
    expect(chart('로그인 실패')).toHaveTextContent('0건');
  });
});
