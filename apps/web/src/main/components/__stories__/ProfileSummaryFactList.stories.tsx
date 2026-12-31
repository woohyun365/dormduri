import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileSummaryFactList } from '@/profile-summary/components/ProfileSummaryFactList';
import { oldPart } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileSummaryFactList',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'profile-summary/components/ProfileSummaryFactList.tsx',
    pages: '룸메이트',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Facts: Story = {
  name: '생활 습관',
  render: () => (
    <div className="p-5">
      <ProfileSummaryFactList
        ownerId="sample"
        facts={[
          { label: '흡연 여부', value: '비흡연' },
          { label: '잠버릇', value: '잠버릇 있음' },
          { label: '관계', value: '비공개' },
        ]}
      />
    </div>
  ),
};
