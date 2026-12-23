import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeCaseOperator,
  authEventList,
  daily30,
  daily90,
  dailyQuiet,
} from '../../../ui/__stories__/user-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { AuthEventCharts, AuthEventChartsUnread, AuthEventChartsWaiting } from '../AuthEventCharts';
import { AuthEventsScreen } from '../AuthEventsScreen';

// 인증 사건 inside the console shell: daily counts as charts and tables, then the events.

const meta = {
  title: 'Users/AuthEvents',
  component: AuthEventsScreen,
  decorators: [consoleFrame],
  args: {
    address: { days: 30 },
    period: '30',
    list: authEventList,
    charts: <AuthEventCharts daily={daily30} />,
  },
  parameters: {
    consoleSession: activeCaseOperator,
    nextjs: { navigation: { pathname: '/users/auth-events' } },
  },
} satisfies Meta<typeof AuthEventsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Month: Story = {};

export const Quarter: Story = {
  args: { address: { days: 90 }, charts: <AuthEventCharts daily={daily90} /> },
};

/** The table of days opened under the charts. */
export const DaysAsTable: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText('날짜별 표 보기'));
    await canvas.findByRole('region', { name: '날짜별 표' });
  },
};

/** The list shows while the counts are still on their way. */
export const Counting: Story = {
  args: { address: { days: 90 }, charts: <AuthEventChartsWaiting /> },
};

export const CountsUnread: Story = { args: { charts: <AuthEventChartsUnread /> } };

export const Quiet: Story = {
  args: {
    address: { days: 7 },
    list: { events: [], nextPage: null },
    charts: <AuthEventCharts daily={dailyQuiet} />,
  },
};

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="인증 사건" />,
  parameters: { consoleSession: activeAuditor },
};
