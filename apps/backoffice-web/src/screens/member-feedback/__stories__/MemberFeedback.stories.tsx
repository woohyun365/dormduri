import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { activeAuditor, activeOwner } from '../../../ui/__stories__/fixtures';
import { consoleFrame } from '../../../ui/__stories__/frames';
import {
  collectingFeedback,
  firstFeedbackPeriod,
  memberFeedback,
  noFeedback,
} from '../../../ui/__stories__/member-feedback-fixtures';
import { Forbidden as ForbiddenPage } from '../../../ui/Forbidden';
import { MemberFeedbackScreen } from '../MemberFeedbackScreen';

// 회원 의견 inside the console shell: counts of ended periods, never one member's answer.

const meta = {
  title: 'Insights/Member feedback',
  component: MemberFeedbackScreen,
  decorators: [consoleFrame],
  args: { feedback: memberFeedback },
  parameters: {
    consoleSession: activeOwner,
    nextjs: { navigation: { pathname: '/insights/feedback' } },
  },
} satisfies Meta<typeof MemberFeedbackScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Periods: Story = {};

/** An older period: a choice is there that the newer one counts in the small ones. */
export const OlderPeriod: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(canvas.getByLabelText('기간'), '2027년 1~2월');
    await canvas.findByRole('columnheader', { name: '2026년 12월' });
  },
};

export const FirstPeriod: Story = { args: { feedback: firstFeedbackPeriod } };
export const Collecting: Story = { args: { feedback: collectingFeedback } };
export const NoAnswers: Story = { args: { feedback: noFeedback } };

export const Forbidden: Story = {
  parameters: { consoleSession: activeAuditor },
  render: () => <ForbiddenPage title="회원 의견" />,
};

const narrow = { globals: { viewport: { value: 'mobile390' } } } as const;
export const NarrowPeriods: Story = { ...Periods, ...narrow };
