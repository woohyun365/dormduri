import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileSummaryIdentity } from '@/profile-summary/components/ProfileSummaryIdentity';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileSummaryIdentity',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'profile-summary/components/ProfileSummaryIdentity.tsx',
    pages: '룸메이트',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Identity: Story = {
  name: '이름과 소속',
  render: () => (
    <div className="max-w-sm p-5">
      <ProfileSummaryIdentity
        nickname="감자두리"
        metadataLabel="새롬관 · 2학년"
        avatarClassName="bg-sky-100 text-sky-700"
      />
    </div>
  ),
};
