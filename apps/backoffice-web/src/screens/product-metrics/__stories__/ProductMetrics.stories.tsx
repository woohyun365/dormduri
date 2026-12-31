import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, waitFor } from 'storybook/test';
import { activeAuditor, activeOwner } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  campusMetrics,
  firstWeekMetrics,
  gapMetrics,
  manyMetrics,
  noMetrics,
} from '../../../ui/__stories__/product-metrics-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { MetricsScreen } from '../MetricsScreen';

// 제품 분석 inside the console shell. The first week and the first day are the screens an operator sees first.

const meta = {
  title: 'Insights/Product metrics',
  component: MetricsScreen,
  decorators: [consoleFrame],
  args: { report: manyMetrics, address: { range: 'TWELVE_WEEKS', cohort: 'WEEK' } },
  parameters: {
    consoleSession: activeOwner,
    nextjs: { navigation: { pathname: '/insights/metrics' } },
  },
} satisfies Meta<typeof MetricsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Many: Story = {};

export const Seasons: Story = {
  args: { address: { range: 'TWELVE_WEEKS', cohort: 'SEASON' } },
};

export const Campus: Story = {
  args: {
    report: campusMetrics,
    address: { range: 'TWELVE_WEEKS', campus: 'DOGYE', cohort: 'WEEK' },
  },
};

/** Weeks over the turn of the year, one of them not counted: it has no column, and a week with none has a thin one. */
export const NotCounted: Story = {
  args: { report: gapMetrics, address: { range: 'FOUR_WEEKS', cohort: 'WEEK' } },
  play: async ({ canvas }) => {
    for (const name of ['탈퇴', '신고', '차단']) {
      const card = canvas.getByRole('region', { name });
      await waitFor(() =>
        expect(card.querySelectorAll('.recharts-bar-rectangle path')).toHaveLength(3),
      );
    }
  },
};

export const FirstWeek: Story = {
  args: { report: firstWeekMetrics, address: { range: 'FOUR_WEEKS', cohort: 'WEEK' } },
};

export const FirstDay: Story = {
  args: { report: noMetrics, address: { range: 'FOUR_WEEKS', cohort: 'WEEK' } },
};

export const HowCounted: Story = {
  args: FirstDay.args,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText('숫자마다 뜻 보기'));
  },
};

export const Forbidden: Story = {
  parameters: { consoleSession: activeAuditor },
  render: () => <ForbiddenPage title="제품 분석" />,
};

const narrow = { globals: { viewport: { value: 'mobile390' } } } as const;
export const NarrowMany: Story = { ...Many, ...narrow };
export const NarrowSeasons: Story = { ...Seasons, ...narrow };
export const NarrowFirstWeek: Story = { ...FirstWeek, ...narrow };
export const NarrowFirstDay: Story = { ...FirstDay, ...narrow };
