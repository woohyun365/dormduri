import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeReportOperator,
  handledReports,
  openReports,
  RENDERED_AT,
} from '../../../ui/__stories__/report-fixtures';
import { ReportsScreen } from '../ReportsScreen';

// The report list inside the console shell.

const meta = {
  title: 'Reports/List',
  component: ReportsScreen,
  decorators: [consoleFrame],
  args: { reports: openReports, address: {}, nextCursor: null, renderedAt: RENDERED_AT },
  parameters: {
    nextjs: { navigation: { pathname: '/reports' } },
    consoleSession: activeReportOperator,
  },
} satisfies Meta<typeof ReportsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = { args: { nextCursor: 'story-cursor' } };
export const Handled: Story = {
  args: { reports: handledReports, address: { status: 'RESOLVED' } },
};
export const Empty: Story = { args: { reports: [] } };
export const NoneOfFilter: Story = { args: { reports: [], address: { riskTier: 'HIGH' } } };
export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };
