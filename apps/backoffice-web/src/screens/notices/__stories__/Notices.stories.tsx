import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  activeContentEditor,
  longNotices,
  manyNotices,
  NOTICE_CURSOR,
  notices,
  NOTICES_DRAWN_AT,
} from '../../../ui/__stories__/notice-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { NoticesScreen } from '../NoticesScreen';

// Notices as a list with the status and importance filters inside the console shell.

const meta = {
  title: 'Notices/List',
  component: NoticesScreen,
  decorators: [consoleFrame],
  args: {
    notices,
    canEdit: true,
    status: null,
    severity: null,
    nextCursor: NOTICE_CURSOR,
    renderedAt: NOTICES_DRAWN_AT,
  },
  parameters: { nextjs: { navigation: { pathname: '/notices' } } },
} satisfies Meta<typeof NoticesScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** One notice of every stage: draft, scheduled, live, ended, withdrawn. */
export const Notices: Story = {};

/** The menu and the list a content editor sees. */
export const ContentEditor: Story = { parameters: { consoleSession: activeContentEditor } };

/** The longest title and operator name, without a space: the cells break them (design guide ⑦). */
export const LongContent: Story = { args: { notices: longNotices, nextCursor: null } };

export const Rows: Story = { args: { notices: manyNotices } };

export const Empty: Story = { args: { notices: [], nextCursor: null } };

/** An empty filter result, apart from an empty list, with the way back to every notice. */
export const FilteredEmpty: Story = {
  args: { notices: [], status: 'WITHDRAWN', severity: 'CRITICAL', nextCursor: null },
};

/** An operator who only publishes reads the notices and starts no draft. */
export const PublishOnly: Story = { args: { canEdit: false } };

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="공지" />,
  parameters: { consoleSession: activeAuditor },
};
