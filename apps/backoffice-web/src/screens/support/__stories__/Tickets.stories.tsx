import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeSupportOperator,
  manyTickets,
  privacyTickets,
  resolvedTickets,
  TICKET_CURSOR,
  TICKETS_DRAWN_AT,
  waitingTickets,
} from '../../../ui/__stories__/support-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { TicketsScreen } from '../TicketsScreen';

// Member inquiries as a list with the status and category filters inside the console shell.

const meta = {
  title: 'Support/List',
  component: TicketsScreen,
  decorators: [consoleFrame],
  args: {
    tickets: waitingTickets,
    address: {},
    nextCursor: null,
    renderedAt: TICKETS_DRAWN_AT,
  },
  parameters: {
    nextjs: { navigation: { pathname: '/support' } },
    consoleSession: activeSupportOperator,
  },
} satisfies Meta<typeof TicketsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What waits for an operator, the longest wait first. */
export const Waiting: Story = {};

/** Every open privacy request by its deadline: one passed, one while the member is asked. */
export const PrivacyRequests: Story = {
  args: { tickets: privacyTickets, address: { category: 'PRIVACY_REQUEST' } },
};

export const Resolved: Story = {
  args: { tickets: resolvedTickets, address: { status: 'RESOLVED' } },
};

export const Rows: Story = { args: { tickets: manyTickets, nextCursor: TICKET_CURSOR } };

export const Empty: Story = { args: { tickets: [] } };

/** An empty filter result, apart from an empty list, with the way back to what waits. */
export const FilteredEmpty: Story = {
  args: { tickets: [], address: { status: 'CLOSED', category: 'BUG' } },
};

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };

export const NarrowPrivacyRequests: Story = {
  ...PrivacyRequests,
  globals: { viewport: { value: 'mobile390' } },
};

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="문의" />,
  parameters: { consoleSession: activeAuditor },
};
