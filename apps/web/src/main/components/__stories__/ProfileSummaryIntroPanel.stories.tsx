import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileSummaryIntroPanel } from '@/profile-summary/components/ProfileSummaryIntroPanel';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileSummaryIntroPanel',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'profile-summary/components/ProfileSummaryIntroPanel.tsx',
    pages: '룸메이트',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Intro: Story = {
  name: '자기소개',
  render: () => (
    <div className="max-w-sm p-5">
      <ProfileSummaryIntroPanel intro="조용한 생활을 좋아하고 정리를 자주 해요." />
    </div>
  ),
};
export const Empty: Story = {
  name: '비어 있을 때',
  render: () => (
    <div className="max-w-sm p-5">
      <ProfileSummaryIntroPanel intro="-" />
    </div>
  ),
};
