import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileSummaryScoreBadge } from '@/profile-summary/components/ProfileSummaryScoreBadge';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileSummaryScoreBadge',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'profile-summary/components/ProfileSummaryScoreBadge.tsx',
    pages: '룸메이트',
    instead: '`@/screens/ui/feedback`의 `StatusBadge`(UI/Feedback)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Scores: Story = {
  name: '점수',
  render: () => (
    <div className="flex gap-3 p-5">
      <ProfileSummaryScoreBadge score={92} />
      <ProfileSummaryScoreBadge score={74} />
      <ProfileSummaryScoreBadge score={41} />
    </div>
  ),
};
