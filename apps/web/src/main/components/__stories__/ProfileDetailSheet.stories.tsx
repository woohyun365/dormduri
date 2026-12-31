import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileDetailSheet } from '../profile-detail/ProfileDetailSheet';
import { nothing, oldPart, sampleProfile } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileDetailSheet',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/profile-detail/ProfileDetailSheet.tsx',
    pages: '프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
    over: true,
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Open: Story = {
  name: '열림',
  render: () => (
    <ProfileDetailSheet
      profile={sampleProfile}
      isOpen
      onClose={nothing}
      onRequestMatch={nothing}
      onBlock={nothing}
      onReport={nothing}
      onToggleBookmark={nothing}
      userLifestyle={sampleProfile.lifestyle}
    />
  ),
};
