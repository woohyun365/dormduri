import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  activeAppealOperator,
  APPEAL_CURSOR,
  APPEALS_DRAWN_AT,
  manyAppeals,
  openAppeals,
} from '../../../ui/__stories__/appeal-fixtures';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { AppealsScreen } from '../AppealsScreen';

// Open appeals as a list inside the console shell.

const meta = {
  title: 'Appeals/List',
  component: AppealsScreen,
  decorators: [consoleFrame],
  args: { appeals: openAppeals, nextCursor: null, renderedAt: APPEALS_DRAWN_AT },
  parameters: {
    nextjs: { navigation: { pathname: '/appeals' } },
    consoleSession: activeAppealOperator,
  },
} satisfies Meta<typeof AppealsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The nearest deadline first, the first one past it. */
export const Open: Story = {};

export const Rows: Story = { args: { appeals: manyAppeals, nextCursor: APPEAL_CURSOR } };

export const Empty: Story = { args: { appeals: [] } };

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="이의" />,
  parameters: { consoleSession: activeAuditor },
};
