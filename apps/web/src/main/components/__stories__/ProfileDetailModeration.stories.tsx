import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileDetailDialogs } from '../profile-detail/ProfileDetailModeration';
import { nothing, oldPart, sampleProfile } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileDetailModeration',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/profile-detail/ProfileDetailModeration.tsx',
    pages: '프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
    over: true,
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Block: Story = {
  name: '차단 묻기',
  render: () => (
    <ProfileDetailDialogs
      profile={sampleProfile}
      showBlockConfirm
      onCloseBlockConfirm={nothing}
      showReportSheet={false}
      onCloseReportSheet={nothing}
      onCloseSheet={nothing}
    />
  ),
};
