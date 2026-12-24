import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { answerBff } from '../../../ui/__stories__/bff-stub';
import { activeAuditor } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  dismissedReviews,
  noReviews,
  openReviews,
  recheckAnswer,
} from '../../../ui/__stories__/moderation-fixtures';
import { activeCaseOperator } from '../../../ui/__stories__/user-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { NicknameReviewsScreen } from '../NicknameReviewsScreen';

// 닉네임 검토 inside the console shell: the items by status, without a nickname.

const meta = {
  title: 'Moderation/NicknameReviews',
  component: NicknameReviewsScreen,
  decorators: [consoleFrame],
  args: { list: openReviews, status: 'OPEN' },
  parameters: {
    consoleSession: activeCaseOperator,
    nextjs: { navigation: { pathname: '/moderation/nickname-reviews' } },
  },
} satisfies Meta<typeof NicknameReviewsScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};
export const Dismissed: Story = { args: { list: dismissedReviews, status: 'DISMISSED' } };
/** Before the first check. */
export const Empty: Story = { args: { list: noReviews } };

export const Rechecked: Story = {
  beforeEach: () => answerBff({ '/api/moderation/nickname-reviews/recheck': recheckAnswer }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '다시 검사' }));
    await canvas.findByText(/다시 검사했습니다/u);
  },
};

export const Narrow: Story = { globals: { viewport: { value: 'mobile390' } } };

export const Forbidden: Story = {
  render: () => <ForbiddenPage title="닉네임 검토" />,
  parameters: { consoleSession: activeAuditor },
};
