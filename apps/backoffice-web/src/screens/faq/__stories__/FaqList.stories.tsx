import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  faqArticles,
  inquiryStats,
  longFaqArticles,
  quietInquiryStats,
} from '../../../ui/__stories__/faq-fixtures';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import { activeContentEditor } from '../../../ui/__stories__/notice-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { FaqListScreen } from '../FaqListScreen';

// FAQ articles as a list with their filters, and the inquiry counts under it, inside the console shell.

const meta = {
  title: 'FAQ/List',
  component: FaqListScreen,
  decorators: [consoleFrame],
  args: { articles: faqArticles, canEdit: true, address: {}, stats: inquiryStats },
  parameters: {
    nextjs: { navigation: { pathname: '/faq' } },
    consoleSession: activeContentEditor,
  },
} satisfies Meta<typeof FaqListScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Articles: Story = {};

/** The longest question, without a space: the cell breaks it (design guide ⑦). */
export const LongContent: Story = { args: { articles: longFaqArticles } };

export const QuietPeriod: Story = { args: { address: { days: '7' }, stats: quietInquiryStats } };

export const Empty: Story = { args: { articles: [], stats: quietInquiryStats } };

export const FilteredEmpty: Story = {
  args: { articles: [], address: { published: 'false', surface: 'LANDING' } },
};

/** An operator who only publishes reads the articles, starts none and sees no counts. */
export const PublishOnly: Story = { args: { canEdit: false, stats: null } };

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="FAQ" />,
  parameters: { consoleSession: activeAuditor },
};
