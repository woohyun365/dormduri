import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileDetailBody } from '../profile-detail/ProfileDetailBody';
import { oldPart, sampleProfile } from './oldPart';

const meta = {
  title: 'Old/Parts/ProfileDetailBody',
  tags: ['autodocs'],
  parameters: oldPart({
    file: 'main/components/profile-detail/ProfileDetailBody.tsx',
    pages: '프로필',
    instead: '없음(메인 화면을 새로 만들 때 정함)',
  }),
} satisfies Meta;
export default meta;

type Story = StoryObj<typeof meta>;

export const Full: Story = {
  name: '모두 보일 때',
  render: () => (
    <div className="max-w-lg bg-white">
      <ProfileDetailBody profile={sampleProfile} userLifestyle={sampleProfile.lifestyle} />
    </div>
  ),
};
export const Gated: Story = {
  name: '잠겼을 때',
  render: () => (
    <div className="max-w-lg bg-white">
      <ProfileDetailBody
        profile={sampleProfile}
        scoreType="gated"
        userLifestyle={sampleProfile.lifestyle}
      />
    </div>
  ),
};
